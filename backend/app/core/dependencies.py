
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from jwt.exceptions import InvalidTokenError

from app.database import get_db
from app.models import User
from app.core.security import decode_access_token
from app.core.security import ACCESS_TOKEN_COOKIE_NAME


def get_current_user(
    request: Request,
    db: Session = Depends(get_db)
):
    token = request.cookies.get(ACCESS_TOKEN_COOKIE_NAME)
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )

    # Step 2: Verify and decode the JWT token
    try:
        payload = decode_access_token(token)

        # Retrieve user ID from JWT payload
        user_id = int(payload.get("sub"))

    except (InvalidTokenError, ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Step 3: Find the user in PostgreSQL
    user = db.query(User).filter(
        User.id == user_id
    ).first()

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Step 4: Check whether the account is active
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account is inactive"
        )

    # Step 5: Return the authenticated user
    return user


# Role-Based Authorization

def require_roles(*allowed_roles: str):
    """
    Allow access only to users having one of the specified roles.
    """

    def role_checker(
        current_user: User = Depends(get_current_user)
    ):
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this resource"
            )

        return current_user

    return role_checker


# Customer-only access
def get_current_customer(
    current_user: User = Depends(require_roles("customer"))
):
    return current_user


# Vendor-only access
def get_current_vendor(
    current_user: User = Depends(require_roles("vendor"))
):
    return current_user


# Admin-only access
def get_current_admin(  
    current_user: User = Depends(require_roles("admin"))
):
    return current_user


# Approved vendor-only access
def get_approved_vendor(
    current_user: User = Depends(get_current_vendor)
):
    if current_user.vendor_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your vendor account is not approved yet"
        )

    return current_user

# Allow approved vendors and admins to manage products
def get_product_manager(
    current_user: User = Depends(get_current_user)
):
    # Admin can manage products
    if current_user.role == "admin":
        return current_user

    # Only approved vendors can manage products
    if current_user.role == "vendor":
        if current_user.vendor_status == "approved":
            return current_user

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your vendor account is not approved yet"
        )

    # Customers cannot manage products
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Only approved vendors or admins can manage products"
    )

