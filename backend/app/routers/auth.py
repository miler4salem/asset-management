import math
import threading
import time
from collections import deque

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.auth import (
    DUMMY_PASSWORD_HASH,
    CurrentUser,
    create_access_token,
    fetch_auth_user,
    get_current_user,
    verify_password,
)
from app.db import get_db
from app.schemas import AuthUserOut, LoginRequest, LoginResponse

router = APIRouter(prefix="/api/auth", tags=["Auth"])

_LOGIN_RATE_LIMIT = 20
_LOGIN_WINDOW_SECONDS = 60.0
_MAX_TRACKED_IPS = 1000
_login_attempts_lock = threading.Lock()
_login_attempts_by_ip: dict[str, deque[float]] = {}


def _get_client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("x-forwarded-for", "").strip()
    if forwarded_for:
        first_ip = forwarded_for.split(",")[0].strip()
        if first_ip:
            return first_ip
    return request.client.host if request.client else "unknown"


def _enforce_login_rate_limit(request: Request) -> None:
    client_ip = _get_client_ip(request)
    now = time.monotonic()
    cutoff = now - _LOGIN_WINDOW_SECONDS

    with _login_attempts_lock:
        bucket = _login_attempts_by_ip.get(client_ip)
        if bucket is None:
            if len(_login_attempts_by_ip) >= _MAX_TRACKED_IPS:
                stale_ips = [
                    ip
                    for ip, attempts in _login_attempts_by_ip.items()
                    if not attempts or attempts[-1] <= cutoff
                ]
                for ip in stale_ips:
                    del _login_attempts_by_ip[ip]
                if len(_login_attempts_by_ip) >= _MAX_TRACKED_IPS:
                    oldest_ip = next(iter(_login_attempts_by_ip))
                    del _login_attempts_by_ip[oldest_ip]
            bucket = deque()
            _login_attempts_by_ip[client_ip] = bucket

        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= _LOGIN_RATE_LIMIT:
            retry_after = max(1, math.ceil(_LOGIN_WINDOW_SECONDS - (now - bucket[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many login attempts. Please wait a minute and try again.",
                headers={"Retry-After": str(retry_after)},
            )

        bucket.append(now)


@router.post("/login", response_model=LoginResponse)
def login(
    request: Request,
    payload: LoginRequest,
    conn: psycopg.Connection = Depends(get_db),
) -> LoginResponse:
    """Authenticate an active user from `public.users` and issue a Bearer JWT."""
    _enforce_login_rate_limit(request)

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

    if row is None:
        verify_password(payload.password, DUMMY_PASSWORD_HASH)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not verify_password(payload.password, row["password_hash"]):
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
