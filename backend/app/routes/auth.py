
import os

from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Request,
    Response,
    status,
)
from sqlalchemy.orm import Session

from app.core.csrf import (
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    create_csrf_token,
)
from app.core.dependencies import get_current_customer, get_current_user
from app.database import get_db
from app.models import User
from app.schemas import (
    CustomerProfileUpdate,
    UserLogin,
    UserRegister,
    UserResponse,
)
from app.core.security import (
    ACCESS_TOKEN_COOKIE_NAME,
    ACCESS_TOKEN_EXPIRE_MINUTES,
    hash_password,
    verify_password,
    create_access_token,
)


router = APIRouter(
    prefix="/auth",
    tags=["Authentication"]
)


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED
)
def register_user(
    user_data: UserRegister,
    db: Session = Depends(get_db)
):
    # Normalize email before checking for duplicates
    email = user_data.email.lower().strip()

    # Check whether the email is already registered
    existing_user = db.query(User).filter(
        User.email == email
    ).first()

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email is already registered"
        )

    # Hash the password before saving it
    hashed_password = hash_password(user_data.password)

    # Vendors require admin approval
    vendor_status = (
        "pending" if user_data.role == "vendor" else None
    )

    new_user = User(
        full_name=user_data.full_name.strip(),
        email=email,
        hashed_password=hashed_password,
        role=user_data.role,
        is_active=True,
        vendor_status=vendor_status
    )

    try:
        db.add(new_user)
        db.commit()
        db.refresh(new_user)
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to register user"
        )

    return new_user


def _secure_cookie(request: Request) -> bool:
    environment = os.getenv("APP_ENV", "development").strip().lower()
    return (
        request.url.scheme == "https"
        or environment not in {"dev", "development", "local", "test"}
    )


def _set_csrf_cookie(response: Response, request: Request) -> None:
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=create_csrf_token(),
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        httponly=False,
        secure=_secure_cookie(request),
        samesite="lax",
        path="/",
    )

@router.post(
    "/login",
    response_model=UserResponse,
    status_code=status.HTTP_200_OK,
    description=(
        "Before calling this endpoint, request GET /auth/csrf. Send the "
        "resulting sarvify_csrf cookie and copy its value into the "
        "X-CSRF-Token header. Swagger users can copy the cookie value from "
        "their browser storage after executing GET /auth/csrf."
    ),
)
def login_user(
    user_data: UserLogin,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
    _csrf_token: str = Header(
        ...,
        alias=CSRF_HEADER_NAME,
        description=(
            "Must match the signed sarvify_csrf cookie issued by GET /auth/csrf."
        ),
    ),
):
    # Find user by email
    email = user_data.email.lower().strip()

    user = db.query(User).filter(
        User.email == email
    ).first()

    # Verify email and password
    if not user or not verify_password(
        user_data.password,
        user.hashed_password
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    # Check whether account is active
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account is inactive"
        )

    # Generate a short-lived JWT that is only delivered in an HttpOnly cookie.
    access_token = create_access_token(
        data={
            "sub": str(user.id),
            "role": user.role
        }
    )

    response.set_cookie(
        key=ACCESS_TOKEN_COOKIE_NAME,
        value=access_token,
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        httponly=True,
        secure=_secure_cookie(request),
        samesite="lax",
        path="/",
    )
    _set_csrf_cookie(response, request)
    response.headers["Cache-Control"] = "no-store"
    return user


@router.get(
    "/csrf",
    description=(
        "Issues the signed sarvify_csrf cookie. For POST, PUT, PATCH, and "
        "DELETE requests, send the same cookie value in the X-CSRF-Token header."
    ),
)
def issue_csrf_cookie(response: Response, request: Request):
    _set_csrf_cookie(response, request)
    response.headers["Cache-Control"] = "no-store"
    return {"status": "ok"}


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout_user(response: Response, request: Request):
    secure = _secure_cookie(request)
    for cookie_name, httponly in (
        (ACCESS_TOKEN_COOKIE_NAME, True),
        (CSRF_COOKIE_NAME, False),
    ):
        response.set_cookie(
            key=cookie_name,
            value="",
            max_age=0,
            expires=0,
            httponly=httponly,
            secure=secure,
            samesite="lax",
            path="/",
        )
    response.headers["Cache-Control"] = "no-store"
    response.status_code = status.HTTP_204_NO_CONTENT
    return response
    
@router.get(
    "/me",
    response_model=UserResponse
)
def get_my_profile(
    current_user: User = Depends(get_current_user)
):
    return current_user


@router.patch("/me", response_model=UserResponse)
def update_my_profile(
    profile_data: CustomerProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_customer),
):
    current_user.full_name = profile_data.full_name
    db.commit()
    db.refresh(current_user)
    return current_user
