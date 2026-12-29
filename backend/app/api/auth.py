"""
Authentication API endpoints.

Supports:
- Normal JSON login used by the React application.
- OAuth2-compatible login used by Swagger UI.
- Normal user registration.
- Admin-assisted password reset requests.

Both login methods return the same JWT access token.
"""

import logging
import secrets
from hashlib import sha256
from datetime import datetime, timedelta, timezone
from sqlalchemy import delete, select
from app.models.refresh_session import RefreshSession

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import create_access_token
from app.db.session import get_db
from app.models.user import User
from app.schemas.user import (
    LoginRequest,
    PasswordResetRequestCreate,
    TokenResponse,
    UserCreate,
    UserRead,
)
from app.services.password_reset_service import complete_password_reset, request_password_reset
from app.services.user_service import (
    authenticate_user,
    create_user,
)


router = APIRouter(
    prefix="/api/auth",
    tags=["Authentication"],
)

logger = logging.getLogger(__name__)


def _authenticate_or_unavailable(
    db: Session,
    *,
    name: str,
    password: str,
) -> User | None:
    """Authenticate without returning database diagnostics to the caller."""
    try:
        return authenticate_user(db, name=name, password=password)
    except SQLAlchemyError as exc:
        try:
            db.rollback()
        except SQLAlchemyError as rollback_exc:
            logger.error(
                "Authentication database rollback failed (%s)",
                type(rollback_exc).__name__,
            )
        # Exception text can contain query details or connection metadata.
        logger.error(
            "Authentication database operation failed (%s)",
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is temporarily unavailable",
            headers={"Retry-After": "30"},
        ) from None


# ============================================================================
# REGISTRATION
# ============================================================================


@router.post(
    "/register",
    response_model=UserRead,
    status_code=status.HTTP_201_CREATED,
)
def register(
    user_data: UserCreate,
    db: Session = Depends(get_db),
):
    """
    Register a new normal USER account.

    New accounts are always created with the USER role.
    """

    try:
        user = create_user(
            db,
            name=user_data.name,
            password=user_data.password,
        )

        db.commit()
        db.refresh(user)

        return user

    except ValueError as exc:
        db.rollback()

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


# ============================================================================
# NORMAL APPLICATION LOGIN
# ============================================================================


@router.post(
    "/login",
    response_model=TokenResponse,
)
def login(
    login_data: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    """
    Authenticate a user using JSON.

    This endpoint is used by the React application.
    """

    user = _authenticate_or_unavailable(
        db,
        name=login_data.name,
        password=login_data.password,
    )

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect name or password",
            headers={
                "WWW-Authenticate": "Bearer",
            },
        )

    access_token = create_access_token(user_id=user.id, role=user.role.value)
    expiry = datetime.now(timezone.utc) + timedelta(days=30)
    db.execute(delete(RefreshSession).where(RefreshSession.expires_at <= datetime.now(timezone.utc)))
    _set_refresh(response, _new_refresh(db, user.id, expiry), expiry)
    db.commit()
    return TokenResponse(access_token=access_token, token_type="bearer")


_REFRESH_COOKIE = "kotrack_refresh"
_REFRESH_PATH = "/api/auth"

def _digest(raw: str) -> str:
    return sha256(raw.encode()).hexdigest()

def _new_refresh(db: Session, user_id: int, expiry: datetime) -> str:
    raw = secrets.token_urlsafe(32)
    db.add(RefreshSession(token_hash=_digest(raw), user_id=user_id, expires_at=expiry))
    return raw

def _set_refresh(response: Response, raw: str, expiry: datetime):
    response.set_cookie(_REFRESH_COOKIE, raw, expires=expiry, httponly=True,
                        secure=True, samesite="strict", path=_REFRESH_PATH)

def _clear_refresh(response: Response):
    response.delete_cookie(_REFRESH_COOKIE, path=_REFRESH_PATH, secure=True,
                           httponly=True, samesite="strict")

def _check_refresh_origin(request: Request):
    origin = request.headers.get("origin")
    allowed = {f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (5173, 4173, 4174)} | {str(request.base_url).rstrip("/")}
    if origin and origin not in allowed:
        raise HTTPException(status_code=403, detail="Invalid origin")

@router.post("/refresh", response_model=TokenResponse)
def refresh_session(request: Request, response: Response, db: Session = Depends(get_db)):
    _check_refresh_origin(request)
    raw = request.cookies.get(_REFRESH_COOKIE)
    if not raw:
        _clear_refresh(response)
        raise HTTPException(status_code=401, detail="Refresh session expired")
    row = db.execute(select(RefreshSession).where(RefreshSession.token_hash == _digest(raw)).with_for_update()).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    expiry = row.expires_at if row else None
    if expiry and expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=timezone.utc)
    user = db.get(User, row.user_id) if row and expiry > now else None
    if not user or not user.is_active:
        if row:
            db.delete(row)
            db.commit()
        _clear_refresh(response)
        raise HTTPException(status_code=401, detail="Refresh session expired")
    db.delete(row)
    _set_refresh(response, _new_refresh(db, user.id, expiry), expiry)
    db.commit()
    return TokenResponse(access_token=create_access_token(user_id=user.id, role=user.role.value), token_type="bearer")

@router.post("/logout", status_code=204)
def logout_session(request: Request, response: Response, db: Session = Depends(get_db)):
    _check_refresh_origin(request)
    raw = request.cookies.get(_REFRESH_COOKIE)
    if raw:
        db.execute(delete(RefreshSession).where(RefreshSession.token_hash == _digest(raw)))
        db.commit()
    _clear_refresh(response)
    response.status_code = 204
    return response


# ============================================================================
# SWAGGER / OAUTH2 LOGIN
# ============================================================================


@router.post(
    "/token",
    response_model=TokenResponse,
)
def login_for_swagger(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    """
    OAuth2-compatible login used by Swagger UI.

    Swagger sends:
        username
        password

    as form data rather than JSON.

    The username is mapped to the application's User.name field.
    """

    user = _authenticate_or_unavailable(
        db,
        name=form_data.username,
        password=form_data.password,
    )

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect name or password",
            headers={
                "WWW-Authenticate": "Bearer",
            },
        )

    access_token = create_access_token(
        user_id=user.id,
        role=user.role.value,
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
    )


# ============================================================================
# PASSWORD RESET REQUEST
# ============================================================================


@router.post("/password-reset/request", status_code=status.HTTP_202_ACCEPTED)
def password_reset_request(
    reset_data: PasswordResetRequestCreate,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Submit a non-enumerating recovery request and set a private browser cookie."""
    try:
        _, session_value = request_password_reset(
            db, name=reset_data.name,
            existing_session=request.cookies.get("kotrack_reset_session"),
        )
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(status_code=503, detail="Recovery is temporarily unavailable") from None
    response.set_cookie(
        "kotrack_reset_session", session_value, max_age=7200, httponly=True,
        secure=True, samesite="strict",
        path="/api/auth/password-reset",
    )
    return {"message": "If the account is eligible, the request has been recorded for review."}


@router.get("/password-reset/status")
def password_reset_status(
    kotrack_reset_session: str | None = Cookie(default=None),
    db: Session = Depends(get_db),
):
    from datetime import datetime, timezone
    from hashlib import sha256
    from sqlalchemy import select
    from app.models.password_reset import PasswordResetRequest
    if not kotrack_reset_session:
        return {"status": "UNAVAILABLE"}
    digest = sha256(kotrack_reset_session.encode()).hexdigest()
    row = db.execute(select(PasswordResetRequest.status, PasswordResetRequest.session_expires_at).where(
        PasswordResetRequest.reset_session_hash == digest,
    )).first()
    if row is None or row.session_expires_at is None:
        return {"status": "UNAVAILABLE"}
    expiry = row.session_expires_at
    if expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=timezone.utc)
    return {"status": row.status if expiry > datetime.now(timezone.utc) else "EXPIRED"}


from pydantic import BaseModel, Field


class PasswordResetComplete(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)


@router.post("/password-reset/complete")
def password_reset_complete(
    reset_data: PasswordResetComplete,
    response: Response,
    kotrack_reset_session: str | None = Cookie(default=None),
    db: Session = Depends(get_db),
):
    if not kotrack_reset_session:
        raise HTTPException(status_code=400, detail="No valid reset session")
    try:
        complete_password_reset(db, raw_session=kotrack_reset_session, new_password=reset_data.new_password)
        db.commit()
        response.delete_cookie("kotrack_reset_session", path="/api/auth/password-reset", httponly=True, samesite="strict")
        return {"message": "Password reset completed"}
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
