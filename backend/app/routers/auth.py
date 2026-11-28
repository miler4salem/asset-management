import psycopg
from fastapi import APIRouter, Depends, HTTPException, status

from app.auth import (
    CurrentUser,
    create_access_token,
    fetch_auth_user,
    get_current_user,
    verify_password,
)
from app.db import get_db
from app.schemas import AuthUserOut, LoginRequest, LoginResponse

router = APIRouter(prefix="/api/auth", tags=["Auth"])


@router.post("/login", response_model=LoginResponse)
def login(
    payload: LoginRequest,
    conn: psycopg.Connection = Depends(get_db),
) -> LoginResponse:
    """Authenticate an active user from `public.users` and issue a Bearer JWT."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, email, is_active, password_hash
            FROM public.users
            WHERE LOWER(email) = LOWER(%s);
            """,
            (payload.email,),
        )
        row = cur.fetchone()

    if row is None or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not row["is_active"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive",
        )

    auth_user = fetch_auth_user(conn, row["id"])
    if auth_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token, expires_in = create_access_token(auth_user.id, auth_user.email)
    return LoginResponse(
        access_token=token,
        expires_in=expires_in,
        user=AuthUserOut.model_validate(auth_user.model_dump()),
    )


@router.get("/me", response_model=AuthUserOut)
def get_me(
    current_user: CurrentUser = Depends(get_current_user),
) -> AuthUserOut:
    """Return the authenticated user's profile, roles, and effective permissions."""
    return AuthUserOut.model_validate(current_user.model_dump())
