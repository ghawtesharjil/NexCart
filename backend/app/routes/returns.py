from fastapi import APIRouter, Depends, Path, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_admin, get_current_customer
from app.core.return_service import (
    create_customer_return_request,
    decide_return_request,
    list_admin_return_requests,
    list_customer_return_requests,
    refresh_return_refund,
)
from app.database import get_db
from app.models import User
from app.schemas import ReturnRequestCreate, ReturnRequestDecision, ReturnRequestResponse

router = APIRouter(prefix="/returns", tags=["Returns"])


@router.post(
    "",
    response_model=ReturnRequestResponse,
    status_code=status.HTTP_201_CREATED,
)
@router.post(
    "/",
    response_model=ReturnRequestResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def create_return_request(
    payload: ReturnRequestCreate,
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    return create_customer_return_request(
        db,
        customer_id=customer.id,
        order_id=payload.order_id,
        reason=payload.reason,
        details=payload.details,
    )


@router.get(
    "/my",
    response_model=list[ReturnRequestResponse],
)
def get_my_return_requests(
    db: Session = Depends(get_db),
    customer: User = Depends(get_current_customer),
):
    return list_customer_return_requests(db, customer.id)


@router.get(
    "/admin/all",
    response_model=list[ReturnRequestResponse],
)
def get_all_return_requests(
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    return list_admin_return_requests(db)


@router.patch(
    "/admin/{request_id}",
    response_model=ReturnRequestResponse,
)
def decide_return(
    payload: ReturnRequestDecision,
    request_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    return decide_return_request(
        db,
        request_id=request_id,
        admin_id=admin.id,
        decision=payload.decision,
        rejection_reason=payload.rejection_reason,
    )


@router.post(
    "/admin/{request_id}/refund/refresh",
    response_model=ReturnRequestResponse,
)
def refresh_return_refund_status(
    request_id: int = Path(gt=0),
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    return refresh_return_refund(
        db,
        request_id=request_id,
        admin_id=admin.id,
    )
