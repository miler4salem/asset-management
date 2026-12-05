import base64
import hashlib
import hmac
import json
import secrets
import time
from collections.abc import Callable
from typing import Any
from uuid import UUID

import psycopg
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import get_jwt_expire_minutes, get_jwt_secret
from app.db import get_db
from app.schemas import AuthUserOut, booleans_to_permissions

PBKDF2_ALGORITHM = "pbkdf2_sha256"
PBKDF2_ITERATIONS = 200_000
PBKDF2_DKLEN = 32
DUMMY_PASSWORD_HASH = (
    f"{PBKDF2_ALGORITHM}${PBKDF2_ITERATIONS}${'0' * 32}${'0' * (PBKDF2_DKLEN * 2)}"
)

bearer_scheme = HTTPBearer(auto_error=False)

CurrentUser = AuthUserOut


def hash_password(password: str) -> str:
    """Hash a plaintext password using salted PBKDF2-HMAC-SHA256."""
    salt_hex = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        bytes.fromhex(salt_hex),
        PBKDF2_ITERATIONS,
        dklen=PBKDF2_DKLEN,
    )
    return f"{PBKDF2_ALGORITHM}${PBKDF2_ITERATIONS}${salt_hex}${dk.hex()}"


def verify_password(password: str, stored_hash: str | None) -> bool:
    """Verify a plaintext password against a stored PBKDF2-HMAC-SHA256 string."""
    if not stored_hash or not password:
        return False

    parts = stored_hash.split("$")
    if len(parts) != 4:
        return False

    alg, iter_str, salt_hex, expected_hex = parts
    if alg != PBKDF2_ALGORITHM:
        return False

    try:
        iterations = int(iter_str)
        if not (10_000 <= iterations <= 1_000_000):
            return False
        salt_bytes = bytes.fromhex(salt_hex)
        expected_bytes = bytes.fromhex(expected_hex)
    except ValueError:
        return False

    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt_bytes,
        iterations,
        dklen=len(expected_bytes) or PBKDF2_DKLEN,
    )
    return hmac.compare_digest(derived, expected_bytes)


def _require_jwt_secret() -> bytes:
    secret = get_jwt_secret()
    if not secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is not configured (JWT_SECRET is missing)",
        )
    return secret.encode("utf-8")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def create_access_token(user_id: UUID, email: str) -> tuple[str, int]:
    """Create a signed HS256 JWT access token and return `(token, ttl_seconds)`."""
    secret = _require_jwt_secret()
    ttl_seconds = get_jwt_expire_minutes() * 60
    now = int(time.time())

    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": str(user_id),
        "email": email,
        "iat": now,
        "exp": now + ttl_seconds,
    }
    header_b64 = _b64url_encode(
        json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    payload_b64 = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    signature = hmac.new(secret, signing_input, hashlib.sha256).digest()
    token = f"{header_b64}.{payload_b64}.{_b64url_encode(signature)}"
    return token, ttl_seconds


def _unauthorized(detail: str = "Invalid or expired authentication token") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def decode_access_token(token: str) -> dict[str, Any]:
    """Verify an HS256 JWT signature, header, and expiration, returning its payload."""
    secret = _require_jwt_secret()
    parts = token.split(".")
    if len(parts) != 3:
        raise _unauthorized()

    header_b64, payload_b64, sig_b64 = parts
    try:
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
        if not isinstance(header, dict) or header.get("alg") != "HS256":
            raise _unauthorized()

        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(secret, signing_input, hashlib.sha256).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(provided_sig, expected_sig):
            raise _unauthorized()

        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if not isinstance(payload, dict):
            raise _unauthorized()

        exp = payload.get("exp")
        if not isinstance(exp, (int, float)) or int(exp) <= int(time.time()):
            raise _unauthorized("Authentication token has expired")

        sub = payload.get("sub")
        if not isinstance(sub, str):
            raise _unauthorized()
        UUID(sub)
    except HTTPException:
        raise
    except Exception as exc:
        raise _unauthorized() from exc

    return payload


def fetch_auth_user(conn: psycopg.Connection, user_id: UUID) -> CurrentUser | None:
    """Load an active or inactive user with aggregated roles and effective permissions."""
    query = """
        SELECT
            u.id,
            u.email,
            u.full_name,
            u.is_active,
            COALESCE(
                ARRAY_AGG(r.id ORDER BY r.name ASC) FILTER (WHERE r.id IS NOT NULL),
                ARRAY[]::uuid[]
            ) AS role_ids,
            COALESCE(
                JSON_AGG(
                    JSON_BUILD_OBJECT(
                        'id', r.id,
                        'code', r.code,
                        'name', r.name
                    )
                    ORDER BY r.name ASC
                ) FILTER (WHERE r.id IS NOT NULL),
                '[]'::json
            ) AS roles,
            COALESCE(BOOL_OR(r.can_manage_users), false) AS can_manage_users,
            COALESCE(BOOL_OR(r.can_manage_roles), false) AS can_manage_roles,
            COALESCE(BOOL_OR(r.can_manage_asset_types), false) AS can_manage_asset_types,
            COALESCE(BOOL_OR(r.can_write_assets), false) AS can_write_assets,
            COALESCE(BOOL_OR(r.can_create_inspections), false) AS can_create_inspections,
            COALESCE(BOOL_OR(r.can_manage_work_orders), false) AS can_manage_work_orders,
            COALESCE(BOOL_OR(r.can_export_data), false) AS can_export_data,
            COALESCE(BOOL_OR(r.can_manage_permits), false) AS can_manage_permits,
            COALESCE(BOOL_OR(r.can_review_permits), false) AS can_review_permits,
            COALESCE(BOOL_OR(r.can_manage_permit_config), false) AS can_manage_permit_config,
            COALESCE(BOOL_OR(r.can_process_payments), false) AS can_process_payments,
            COALESCE(BOOL_OR(r.can_view_audit_logs), false) AS can_view_audit_logs
        FROM public.users AS u
        LEFT JOIN public.user_roles AS ur
            ON ur.user_id = u.id
        LEFT JOIN public.roles AS r
            ON r.id = ur.role_id
        WHERE u.id = %s
        GROUP BY u.id;
    """
    with conn.cursor() as cur:
        cur.execute(query, (user_id,))
        row = cur.fetchone()

    if row is None:
        return None

    return CurrentUser(
        id=row["id"],
        email=row["email"],
        full_name=row["full_name"],
        is_active=row["is_active"],
        role_ids=row["role_ids"],
        roles=row["roles"],
        permissions=booleans_to_permissions(row),
    )


def set_audit_actor(conn: psycopg.Connection, user_id: UUID) -> None:
    """Bind `app.current_user_id` transaction-locally for Neon pooler safety."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT set_config('app.current_user_id', %s, true);",
            (str(user_id),),
        )


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    conn: psycopg.Connection = Depends(get_db),
) -> CurrentUser:
    """Require a valid Bearer JWT and return the active user's live RBAC profile."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _unauthorized("Authentication required")

    payload = decode_access_token(credentials.credentials)
    user_id = UUID(str(payload["sub"]))
    user = fetch_auth_user(conn, user_id)
    if user is None or not user.is_active:
        raise _unauthorized("User account is inactive or no longer exists")
    set_audit_actor(conn, user.id)
    return user


def require_permission(permission: str) -> Callable[..., CurrentUser]:
    """Dependency enforcing a single RBAC permission key."""

    def _dependency(current_user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if permission not in current_user.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {permission}",
            )
        return current_user

    return _dependency


def require_any_permission(*permissions: str) -> Callable[..., CurrentUser]:
    """Dependency enforcing that the user holds at least one of the listed permissions."""

    def _dependency(current_user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if not any(perm in current_user.permissions for perm in permissions):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission (one of: {', '.join(permissions)})",
            )
        return current_user

    return _dependency


def require_admin_role(
    current_user: CurrentUser = Depends(get_current_user),
) -> CurrentUser:
    """Dependency restricting access exclusively to users holding the ADMIN role."""
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="System Administrator role required",
        )
    return current_user
