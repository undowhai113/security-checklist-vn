from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
import threading
import time
import unicodedata
from collections import defaultdict, deque
from urllib.parse import urlparse

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

SESSION_COOKIE_NAME = "psc_session"
CSRF_COOKIE_NAME = "psc_csrf"
CSRF_HEADER_NAME = "x-csrf-token"

_SCRYPT_N = 16384
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32

_EMAIL_RE = re.compile(r"^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$")

bearer_scheme = HTTPBearer(auto_error=False)


def normalize_nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text).strip()


def normalize_email(email: str) -> str:
    cleaned = normalize_nfc(email).lower()
    if len(cleaned) > 180 or not _EMAIL_RE.match(cleaned):
        raise ValueError("Địa chỉ email không hợp lệ.")
    return cleaned


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, n_s, r_s, p_s, salt_hex, dk_hex = stored_hash.split("$")
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(dk_hex)
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n_s),
            r=int(r_s),
            p=int(p_s),
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


# Used on unknown-email login attempts to equalize password verification timing.
DUMMY_PASSWORD_HASH = hash_password("dummy-timing-guard-password-never-used")


def generate_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def sanitize_csv_cell(value: object) -> str:
    text = "" if value is None else str(value)
    text = text.replace("\r\n", " ").replace("\n", " ").replace("\r", " ")
    if text and text[0] in ("=", "+", "-", "@", "\t"):
        return "'" + text
    return text


def get_client_ip(
    request: Request,
    trust_proxy: bool = False,
    trusted_proxy_ips: tuple[str, ...] = ("127.0.0.1", "::1"),
) -> str:
    peer = request.client.host if request.client and request.client.host else "unknown"
    if trust_proxy and peer in trusted_proxy_ips:
        xff = request.headers.get("x-forwarded-for", "")
        if xff:
            parts = [p.strip() for p in xff.split(",") if p.strip()]
            # Walk from right to left to find the rightmost IP not in trusted_proxy_ips
            for candidate in reversed(parts):
                if candidate not in trusted_proxy_ips:
                    return candidate
            if parts:
                return parts[-1]
    return peer


class SlidingWindowRateLimiter:
    def __init__(self, max_buckets: int = 5000) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._max_buckets = max_buckets

    def check(self, bucket_key: str, *, max_requests: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if bucket_key not in self._hits and len(self._hits) >= self._max_buckets:
                stale = [k for k, q in self._hits.items() if not q or q[-1] < cutoff]
                for k in stale:
                    self._hits.pop(k, None)
                if len(self._hits) >= self._max_buckets:
                    oldest_key = next(iter(self._hits))
                    self._hits.pop(oldest_key, None)

            dq = self._hits[bucket_key]
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
                )
            dq.append(now)


def verify_csrf(request: Request) -> None:
    """Enforce double-submit CSRF cookie + same-origin check on state-changing requests."""
    origin = request.headers.get("origin")
    if origin is not None:
        if origin.strip().lower() == "null":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Yêu cầu không hợp lệ (nguồn truy cập không được chấp nhận).",
            )
        parsed_origin = urlparse(origin)
        parsed_req = urlparse(f"//{request.headers.get('host', '')}")
        origin_host = (parsed_origin.hostname or "").lower()
        req_host = (parsed_req.hostname or "").lower()
        if not origin_host or (req_host and origin_host != req_host):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Yêu cầu không hợp lệ (nguồn truy cập không khớp).",
            )
        if parsed_origin.port and parsed_req.port and parsed_origin.port != parsed_req.port:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Yêu cầu không hợp lệ (cổng truy cập không khớp).",
            )

    cookie_token = request.cookies.get(CSRF_COOKIE_NAME, "")
    header_token = request.headers.get(CSRF_HEADER_NAME, "")
    if (
        not cookie_token
        or not header_token
        or not hmac.compare_digest(cookie_token.encode("utf-8"), header_token.encode("utf-8"))
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Phiên bảo mật (CSRF) không hợp lệ. Vui lòng tải lại trang và thử lại.",
        )


def create_admin_token(secret_key: str, ttl_seconds: int = 43200) -> str:
    payload = {
        "role": "admin",
        "iat": int(time.time()),
        "exp": int(time.time()) + ttl_seconds,
        "jti": secrets.token_hex(8),
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
    sig = hmac.new(secret_key.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def verify_admin_token(token: str, secret_key: str) -> dict:
    if not token or "." not in token:
        raise ValueError("Invalid token format")
    b64, _, sig = token.partition(".")
    try:
        expected_sig = hmac.new(
            secret_key.encode("utf-8"), b64.encode("ascii"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig.encode("utf-8"), expected_sig.encode("utf-8")):
            raise ValueError("Invalid token signature")
        pad = "=" * (-len(b64) % 4)
        data = json.loads(base64.urlsafe_b64decode((b64 + pad).encode("ascii")).decode("utf-8"))
    except (ValueError, TypeError, UnicodeEncodeError, UnicodeDecodeError) as exc:
        raise ValueError("Invalid token") from exc
    if not isinstance(data, dict) or data.get("role") != "admin":
        raise ValueError("Invalid token role")
    if int(data.get("exp", 0)) < int(time.time()):
        raise ValueError("Token expired")
    return data


def make_admin_dependency(secret_key: str):
    async def require_admin(
        creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    ) -> dict:
        if not creds or creds.scheme.lower() != "bearer":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Yêu cầu đăng nhập quản trị.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        try:
            return verify_admin_token(creds.credentials, secret_key)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Phiên quản trị không hợp lệ hoặc đã hết hạn.",
                headers={"WWW-Authenticate": "Bearer"},
            ) from None

    return require_admin


class MaxBodySizeMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, max_bytes: int = 262_144) -> None:
        super().__init__(app)
        self.max_bytes = max_bytes

    async def dispatch(self, request: Request, call_next) -> Response:
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                parsed_len = int(content_length)
                if parsed_len < 0:
                    raise ValueError("negative")
                if parsed_len > self.max_bytes:
                    return Response(
                        content='{"detail":"Dữ liệu gửi lên vượt quá giới hạn cho phép."}',
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        media_type="application/json",
                    )
            except ValueError:
                return Response(
                    content='{"detail":"Header Content-Length không hợp lệ."}',
                    status_code=status.HTTP_400_BAD_REQUEST,
                    media_type="application/json",
                )
        elif request.method in ("POST", "PUT", "PATCH"):
            body = await request.body()
            if len(body) > self.max_bytes:
                return Response(
                    content='{"detail":"Dữ liệu gửi lên vượt quá giới hạn cho phép."}',
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    media_type="application/json",
                )
        return await call_next(request)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, extra_img_origin: str = "") -> None:
        super().__init__(app)
        img_src = f"'self' {extra_img_origin} data: blob:" if extra_img_origin else "'self' data: blob:"
        self._csp = (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; "
            "font-src 'self' data:; "
            f"img-src {img_src}; "
            "connect-src 'self'; "
            "frame-ancestors 'none'; "
            "base-uri 'self'; "
            "form-action 'self'"
        )

    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        response.headers.setdefault("Content-Security-Policy", self._csp)
        return response
