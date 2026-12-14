from datetime import datetime, timedelta, timezone
import logging
from math import ceil
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import case
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.chat_agent import (
    generate_assistant_reply,
    retrieve_chat_context,
)
from app.core.chat_service import (
    ChatServiceError,
    contains_sensitive_credentials,
)
from app.core.dependencies import get_current_user
from app.core.product_embeddings import (
    ProductEmbeddingConfigurationError,
)
from app.core.semantic_product_search import SemanticProductSearchError
from app.database import get_db
from app.models import ChatMessage, ChatRateLimit, ChatSession, User
from app.services.chat_service import (
    generate_grounded_response,
    is_small_talk,
    resolve_confirmation_response,
    search_product_knowledge,
)
from app.schemas import (
    ChatHistoryResponse,
    ChatMessageResponse,
    ChatRequest,
    ChatResponse,
    GroundedChatRequest,
    GroundedChatResponse,
)


router = APIRouter(prefix="/api/chat", tags=["Chat"])
logger = logging.getLogger(__name__)
RATE_LIMIT_REQUESTS = 10
RATE_LIMIT_WINDOW = timedelta(minutes=1)
HISTORY_CONTEXT_MESSAGES = 20
HISTORY_RESPONSE_MESSAGES = 100


def _consume_rate_limit(db: Session, user_id: int) -> None:
    now = datetime.now(timezone.utc)
    window_expired = ChatRateLimit.window_started_at <= (
        now - RATE_LIMIT_WINDOW
    )
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        insert = postgresql_insert
    elif dialect == "sqlite":
        insert = sqlite_insert
    else:
        raise RuntimeError("Chat rate limiting does not support this database.")

    statement = insert(ChatRateLimit).values(
        user_id=user_id,
        window_started_at=now,
        request_count=1,
    )
    statement = statement.on_conflict_do_update(
        index_elements=[ChatRateLimit.user_id],
        set_={
            "window_started_at": case(
                (window_expired, now),
                else_=ChatRateLimit.window_started_at,
            ),
            "request_count": case(
                (window_expired, 1),
                else_=ChatRateLimit.request_count + 1,
            ),
        },
    ).returning(ChatRateLimit.request_count)

    try:
        request_count = db.execute(statement).scalar_one()
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Chat rate limiting is temporarily unavailable.",
        ) from None

    if request_count > RATE_LIMIT_REQUESTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="You have reached the chat limit. Please try again shortly.",
            headers={"Retry-After": str(ceil(RATE_LIMIT_WINDOW.total_seconds()))},
        )


@router.post("", response_model=ChatResponse | GroundedChatResponse)
async def send_chat_message(
    payload: ChatRequest | GroundedChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if isinstance(payload, GroundedChatRequest):
        if contains_sensitive_credentials(payload.message) or any(
            contains_sensitive_credentials(entry.content)
            for entry in payload.history
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Remove passwords, access tokens, API keys, and payment "
                    "details before sending."
                ),
            )

        _consume_rate_limit(db, current_user.id)
        try:
            confirmation = await run_in_threadpool(
                resolve_confirmation_response,
                db,
                payload.message,
                payload.history,
            )
            if confirmation is not None:
                db.rollback()
                reply, sources_used = confirmation
                return GroundedChatResponse(
                    reply=reply,
                    sources_used=sources_used,
                )

            if is_small_talk(payload.message):
                reply, sources_used = generate_grounded_response(
                    payload.message,
                    [],
                )
                return GroundedChatResponse(
                    reply=reply,
                    sources_used=sources_used,
                )

            previous_user_messages = [
                entry.content
                for entry in payload.history
                if entry.role == "user"
            ][-3:]
            search_query = " ".join(
                [*previous_user_messages, payload.message]
            )
            matches = await run_in_threadpool(
                search_product_knowledge,
                db,
                search_query,
            )
        except SQLAlchemyError as error:
            db.rollback()
            logger.warning(
                "Grounded knowledge retrieval failed error_type=%s",
                type(error).__name__,
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Product and policy search is temporarily unavailable.",
            ) from None

        db.rollback()
        reply, sources_used = generate_grounded_response(
            payload.message,
            matches,
        )
        return GroundedChatResponse(
            reply=reply,
            sources_used=sources_used,
        )

    if contains_sensitive_credentials(payload.message):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Remove passwords, access tokens, API keys, and payment details "
                "before sending."
            ),
        )

    _consume_rate_limit(db, current_user.id)

    is_new_session = payload.session_id is None
    if is_new_session:
        session_id = str(uuid4())
        history = []
    else:
        session_id = str(payload.session_id)
        session = (
            db.query(ChatSession)
            .filter(ChatSession.session_id == session_id)
            .first()
        )
        if session is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Chat session not found.",
            )
        if session.user_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You cannot access this chat session.",
            )

        recent_messages = (
            db.query(ChatMessage)
            .filter(
                ChatMessage.user_id == current_user.id,
                ChatMessage.session_id == session_id,
            )
            .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
            .limit(HISTORY_CONTEXT_MESSAGES)
            .all()
        )
        recent_messages.reverse()
        history = [
            {"role": message.role, "content": message.content}
            for message in recent_messages
        ]

    history.append({"role": "user", "content": payload.message})

    try:
        agent_context = await run_in_threadpool(
            retrieve_chat_context,
            db,
            current_user,
            payload.message,
            history[:-1],
        )
    except (
        ProductEmbeddingConfigurationError,
        SemanticProductSearchError,
    ) as error:
        db.rollback()
        logger.warning(
            "Semantic product retrieval failed error_type=%s",
            type(error).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Product search is temporarily unavailable.",
        ) from None
    except SQLAlchemyError as error:
        db.rollback()
        logger.warning(
            "Chat context retrieval failed error_type=%s",
            type(error).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Customer context is temporarily unavailable.",
        ) from None

    db.rollback()
    try:
        reply = await generate_assistant_reply(
            history,
            product_context=agent_context.product_context,
            business_context=agent_context.business_context,
            customer_context=agent_context.customer_context,
        )
    except ChatServiceError as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=error.detail,
            headers=error.headers or None,
        ) from None

    now = datetime.now(timezone.utc)
    try:
        if is_new_session:
            db.add(
                ChatSession(
                    session_id=session_id,
                    user_id=current_user.id,
                )
            )
        else:
            db.query(ChatSession).filter(
                ChatSession.session_id == session_id,
                ChatSession.user_id == current_user.id,
            ).update(
                {"updated_at": now},
                synchronize_session=False,
            )

        db.add_all(
            [
                ChatMessage(
                    user_id=current_user.id,
                    session_id=session_id,
                    role="user",
                    content=payload.message,
                    created_at=now,
                ),
                ChatMessage(
                    user_id=current_user.id,
                    session_id=session_id,
                    role="assistant",
                    content=reply,
                    created_at=now,
                ),
            ]
        )
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The chat response could not be saved.",
        ) from None

    return ChatResponse(
        reply=reply,
        session_id=UUID(session_id),
        products=agent_context.products,
    )


@router.get(
    "/history/{session_id}",
    response_model=ChatHistoryResponse,
)
def get_chat_history(
    session_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session_key = str(session_id)
    session = (
        db.query(ChatSession)
        .filter(ChatSession.session_id == session_key)
        .first()
    )
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chat session not found.",
        )
    if session.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot access this chat session.",
        )

    messages = (
        db.query(ChatMessage)
        .filter(
            ChatMessage.user_id == current_user.id,
            ChatMessage.session_id == session_key,
        )
        .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
        .limit(HISTORY_RESPONSE_MESSAGES)
        .all()
    )
    messages.reverse()
    return ChatHistoryResponse(
        session_id=session_id,
        messages=[
            ChatMessageResponse.model_validate(message)
            for message in messages
        ],
    )
