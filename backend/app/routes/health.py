import logging

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.database import DATABASE_CONNECTION_TIMEOUT_SECONDS, engine


logger = logging.getLogger(__name__)

router = APIRouter(tags=["Health"])


@router.get("/health")
def health_check():
    return {"status": "Healthy"}


@router.get(
    "/ready",
    responses={503: {"description": "Database unavailable"}},
)
def readiness_check():
    try:
        with engine.connect() as connection:
            if connection.dialect.name == "postgresql":
                with connection.begin():
                    connection.execute(
                        text(
                            "SET LOCAL statement_timeout = "
                            f"'{DATABASE_CONNECTION_TIMEOUT_SECONDS * 1000}ms'"
                        )
                    )
                    connection.execute(text("SELECT 1"))
            else:
                connection.execute(text("SELECT 1"))
    except SQLAlchemyError as error:
        logger.warning(
            "Readiness check failed for database (error_type=%s)",
            type(error).__name__,
        )
        return JSONResponse(
            status_code=503,
            content={
                "status": "Not Ready",
                "dependency": "database",
            },
        )

    return {
        "status": "Ready",
        "dependency": "database",
    }
