from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from pathlib import Path


def _parse_bool(raw: str | None, default: bool = False) -> bool:
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _parse_hosts(raw: str | None) -> list[str]:
    if not raw or not raw.strip():
        return ["localhost", "127.0.0.1", "testserver"]
    hosts = [h.strip() for h in raw.split(",") if h.strip()]
    if "*" in hosts:
        return ["*"]
    # Keep loopback allowed so local Docker HEALTHCHECK never fails with 400
    for loopback in ("127.0.0.1", "localhost"):
        if loopback not in hosts:
            hosts.append(loopback)
    return hosts


def _parse_trusted_proxies(raw: str | None) -> tuple[str, ...]:
    if not raw or not raw.strip():
        return ("127.0.0.1", "::1")
    return tuple(h.strip() for h in raw.split(",") if h.strip()) or ("127.0.0.1", "::1")


def _load_or_create_secret_key(data_dir: Path, env_secret: str) -> str:
    if env_secret and len(env_secret.strip()) >= 32:
        return env_secret.strip()
    data_dir.mkdir(parents=True, exist_ok=True)
    secret_path = data_dir / ".secret_key"
    if secret_path.exists():
        stored = secret_path.read_text(encoding="utf-8").strip()
        if len(stored) >= 32:
            return stored
    generated = secrets.token_hex(32)
    secret_path.write_text(generated, encoding="utf-8")
    try:
        os.chmod(secret_path, 0o600)
    except OSError:
        pass
    return generated


@dataclass(frozen=True)
class Settings:
    app_env: str
    data_dir: Path
    assets_dir: Path
    frontend_dist_dir: Path
    db_path: Path
    secret_key: str
    admin_password: str
    cookie_secure: bool
    trust_proxy: bool
    trusted_proxy_ips: tuple[str, ...]
    allowed_hosts: list[str]
    session_ttl_seconds: int
    site_title: str
    site_subtitle: str
    site_org_name: str
    site_logo_url: str
    site_footer_note: str

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


def load_settings() -> Settings:
    backend_root = Path(__file__).resolve().parent.parent
    project_root = backend_root.parent

    app_env = os.getenv("APP_ENV", "development").strip().lower() or "development"
    data_dir = Path(os.getenv("DATA_DIR", str(backend_root / "data"))).resolve()
    assets_dir = Path(os.getenv("ASSETS_DIR", str(backend_root / "assets"))).resolve()
    frontend_dist_dir = Path(
        os.getenv("FRONTEND_DIST_DIR", str(project_root / "frontend" / "dist"))
    ).resolve()

    data_dir.mkdir(parents=True, exist_ok=True)
    db_path = data_dir / "checklist.db"
    secret_key = _load_or_create_secret_key(data_dir, os.getenv("APP_SECRET_KEY", ""))

    admin_password = os.getenv("ADMIN_PASSWORD", "").strip()
    if app_env == "production" and len(admin_password) < 12:
        raise RuntimeError(
            "ADMIN_PASSWORD (tối thiểu 12 ký tự) phải được cấu hình khi chạy APP_ENV=production."
        )
    if not admin_password:
        admin_password = "Checklist@2026!Admin"

    raw_logo_url = os.getenv("SITE_LOGO_URL", "").strip()
    if raw_logo_url and not (
        raw_logo_url.startswith("/")
        or raw_logo_url.startswith("https://")
        or raw_logo_url.startswith("http://")
    ):
        raw_logo_url = ""

    session_days = int(os.getenv("SESSION_TTL_DAYS", "30"))
    session_ttl_seconds = max(3600, min(session_days, 90) * 86400)

    return Settings(
        app_env=app_env,
        data_dir=data_dir,
        assets_dir=assets_dir,
        frontend_dist_dir=frontend_dist_dir,
        db_path=db_path,
        secret_key=secret_key,
        admin_password=admin_password,
        cookie_secure=_parse_bool(os.getenv("COOKIE_SECURE"), default=(app_env == "production")),
        trust_proxy=_parse_bool(os.getenv("TRUST_PROXY"), default=False),
        trusted_proxy_ips=_parse_trusted_proxies(os.getenv("TRUSTED_PROXY_IPS")),
        allowed_hosts=_parse_hosts(os.getenv("ALLOWED_HOSTS")),
        session_ttl_seconds=session_ttl_seconds,
        site_title=os.getenv("SITE_TITLE", "Cẩm nang & Checklist An toàn Số Cá nhân").strip(),
        site_subtitle=os.getenv(
            "SITE_SUBTITLE",
            "Từng bước rà soát mật khẩu, thiết bị, tài khoản và dữ liệu cá nhân — lưu tiến độ riêng theo tài khoản của bạn.",
        ).strip(),
        site_org_name=os.getenv("SITE_ORG_NAME", "An toàn Số Cá nhân").strip(),
        site_logo_url=raw_logo_url,
        site_footer_note=os.getenv(
            "SITE_FOOTER_NOTE",
            "Nội dung Việt hoá & chọn lọc từ dự án mã nguồn mở Personal Security Checklist (MIT License).",
        ).strip(),
    )
