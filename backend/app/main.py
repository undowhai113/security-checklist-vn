from __future__ import annotations

import csv
import hashlib
import hmac
import io
import sqlite3
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .checklist_loader import ChecklistCatalog, load_catalog
from .config import Settings, load_settings
from .database import Database
from .schemas import (
    AdminLoginRequest,
    BulkProgressRequest,
    ItemProgressRequest,
    LoginRequest,
    PasswordChangeRequest,
    PendingItem,
    ProfileUpdateRequest,
    RegisterRequest,
    ResetProgressRequest,
)
from .security import (
    CSRF_COOKIE_NAME,
    DUMMY_PASSWORD_HASH,
    SESSION_COOKIE_NAME,
    MaxBodySizeMiddleware,
    SecurityHeadersMiddleware,
    SlidingWindowRateLimiter,
    create_admin_token,
    generate_token,
    get_client_ip,
    hash_password,
    hash_token,
    make_admin_dependency,
    sanitize_csv_cell,
    verify_csrf,
    verify_password,
)


def _set_csrf_cookie(response: Response, settings: Settings, token: str) -> None:
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=token,
        httponly=False,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
        max_age=settings.session_ttl_seconds,
    )


def _set_session_cookie(response: Response, settings: Settings, raw_token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
        max_age=settings.session_ttl_seconds,
    )


def _clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        samesite="lax",
        secure=settings.cookie_secure,
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or load_settings()
    db = Database(cfg.db_path)
    catalog: ChecklistCatalog = load_catalog(cfg.assets_dir)
    rate_limiter = SlidingWindowRateLimiter()
    require_admin = make_admin_dependency(cfg.secret_key)

    app = FastAPI(
        title=cfg.site_title,
        debug=False,
        docs_url=None if cfg.is_production else "/docs",
        redoc_url=None if cfg.is_production else "/redoc",
        openapi_url=None if cfg.is_production else "/openapi.json",
    )

    extra_img_origin = ""
    if cfg.site_logo_url.startswith(("https://", "http://")):
        parsed_logo = urlparse(cfg.site_logo_url)
        if parsed_logo.scheme and parsed_logo.netloc:
            extra_img_origin = f"{parsed_logo.scheme}://{parsed_logo.netloc}"

    app.add_middleware(SecurityHeadersMiddleware, extra_img_origin=extra_img_origin)
    app.add_middleware(MaxBodySizeMiddleware, max_bytes=262_144)
    if "*" not in cfg.allowed_hosts:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=cfg.allowed_hosts)

    app.state.settings = cfg
    app.state.db = db
    app.state.catalog = catalog

    def get_optional_user(request: Request) -> dict[str, Any] | None:
        raw = request.cookies.get(SESSION_COOKIE_NAME)
        if not raw:
            return None
        return db.get_session_user(hash_token(raw))

    def require_user(request: Request) -> dict[str, Any]:
        user = get_optional_user(request)
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Vui lòng đăng nhập để lưu và đồng bộ tiến độ checklist.",
            )
        return user

    def _apply_pending_item(user_id: str, pending_item: PendingItem | None) -> None:
        if not pending_item:
            return
        if pending_item.item_id in catalog.valid_item_ids:
            db.set_item_progress(user_id, pending_item.item_id, pending_item.status)

    def _brand_payload() -> dict[str, str]:
        return {
            "site_title": cfg.site_title,
            "site_subtitle": cfg.site_subtitle,
            "site_org_name": cfg.site_org_name,
            "site_logo_url": cfg.site_logo_url,
            "site_footer_note": cfg.site_footer_note,
        }

    # ------------------------------------------------------------------
    # Health & Bootstrap
    # ------------------------------------------------------------------
    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "categories": catalog.summary["total_categories"],
            "items": catalog.summary["total_items"],
        }

    @app.get("/api/bootstrap")
    def bootstrap(request: Request, response: Response) -> dict[str, Any]:
        csrf_token = request.cookies.get(CSRF_COOKIE_NAME) or generate_token()
        _set_csrf_cookie(response, cfg, csrf_token)

        user = get_optional_user(request)
        progress = db.get_user_progress(user["id"], catalog.valid_item_ids) if user else {}
        stats = catalog.compute_stats(progress)

        return {
            "brand": _brand_payload(),
            "csrf_token": csrf_token,
            "user": user,
            "progress": progress,
            "stats": stats,
            "summary": catalog.summary,
            "categories": catalog.categories,
        }

    # ------------------------------------------------------------------
    # User Authentication & Account
    # ------------------------------------------------------------------
    @app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
    def register(
        payload: RegisterRequest,
        request: Request,
        response: Response,
        _: None = Depends(verify_csrf),
    ) -> dict[str, Any]:
        ip = get_client_ip(request, cfg.trust_proxy, cfg.trusted_proxy_ips)
        rate_limiter.check(f"reg:{ip}", max_requests=12, window_seconds=300)

        existing = db.get_user_auth_by_email(payload.email)
        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email này đã được đăng ký. Vui lòng chuyển sang Đăng nhập.",
            )

        pw_hash = hash_password(payload.password)
        try:
            user = db.create_user(
                email=payload.email,
                password_hash=pw_hash,
                full_name=payload.full_name,
                organization=payload.organization,
            )
        except sqlite3.IntegrityError:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email này đã được đăng ký. Vui lòng chuyển sang Đăng nhập.",
            ) from None

        _apply_pending_item(user["id"], payload.pending_item)

        raw_session = generate_token()
        db.create_session(
            token_hash=hash_token(raw_session),
            user_id=user["id"],
            ttl_seconds=cfg.session_ttl_seconds,
            user_agent=request.headers.get("user-agent", ""),
        )
        _set_session_cookie(response, cfg, raw_session)
        new_csrf = generate_token()
        _set_csrf_cookie(response, cfg, new_csrf)

        progress = db.get_user_progress(user["id"], catalog.valid_item_ids)
        return {
            "user": user,
            "csrf_token": new_csrf,
            "progress": progress,
            "stats": catalog.compute_stats(progress),
        }

    @app.post("/api/auth/login")
    def login(
        payload: LoginRequest,
        request: Request,
        response: Response,
        _: None = Depends(verify_csrf),
    ) -> dict[str, Any]:
        ip = get_client_ip(request, cfg.trust_proxy, cfg.trusted_proxy_ips)
        rate_limiter.check(f"login-ip:{ip}", max_requests=25, window_seconds=300)
        rate_limiter.check(f"login-em:{payload.email}", max_requests=10, window_seconds=300)

        user_row = db.get_user_auth_by_email(payload.email)
        if not user_row:
            verify_password(payload.password, DUMMY_PASSWORD_HASH)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Email hoặc mật khẩu chưa chính xác.",
            )

        if not verify_password(payload.password, user_row["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Email hoặc mật khẩu chưa chính xác.",
            )

        db.touch_last_login(user_row["id"])
        _apply_pending_item(user_row["id"], payload.pending_item)

        raw_session = generate_token()
        db.create_session(
            token_hash=hash_token(raw_session),
            user_id=user_row["id"],
            ttl_seconds=cfg.session_ttl_seconds,
            user_agent=request.headers.get("user-agent", ""),
        )
        _set_session_cookie(response, cfg, raw_session)
        new_csrf = generate_token()
        _set_csrf_cookie(response, cfg, new_csrf)

        user = db.get_user_by_id(user_row["id"])
        progress = db.get_user_progress(user_row["id"], catalog.valid_item_ids)
        return {
            "user": user,
            "csrf_token": new_csrf,
            "progress": progress,
            "stats": catalog.compute_stats(progress),
        }

    @app.post("/api/auth/logout")
    def logout(
        request: Request,
        response: Response,
        _: None = Depends(verify_csrf),
    ) -> dict[str, Any]:
        raw = request.cookies.get(SESSION_COOKIE_NAME)
        if raw:
            db.delete_session(hash_token(raw))
        _clear_session_cookie(response, cfg)
        new_csrf = generate_token()
        _set_csrf_cookie(response, cfg, new_csrf)
        return {"ok": True, "csrf_token": new_csrf}

    @app.get("/api/auth/me")
    def auth_me(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
        progress = db.get_user_progress(user["id"], catalog.valid_item_ids)
        return {
            "user": user,
            "progress": progress,
            "stats": catalog.compute_stats(progress),
        }

    @app.patch("/api/auth/profile")
    def update_profile(
        payload: ProfileUpdateRequest,
        user: dict[str, Any] = Depends(require_user),
        _: None = Depends(verify_csrf),
    ) -> dict[str, Any]:
        updated = db.update_user_profile(
            user["id"],
            full_name=payload.full_name,
            organization=payload.organization,
        )
        return {"user": updated}

    @app.post("/api/auth/password")
    def change_password(
        payload: PasswordChangeRequest,
        request: Request,
        response: Response,
        user: dict[str, Any] = Depends(require_user),
        _: None = Depends(verify_csrf),
    ) -> dict[str, Any]:
        ip = get_client_ip(request, cfg.trust_proxy, cfg.trusted_proxy_ips)
        rate_limiter.check(f"pw:{ip}:{user['id']}", max_requests=8, window_seconds=300)

        auth_row = db.get_user_auth_by_id(user["id"])
        if not auth_row or not verify_password(payload.current_password, auth_row["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mật khẩu hiện tại không đúng.",
            )

        new_session = generate_token()
        new_token_hash = hash_token(new_session)
        db.update_user_password(
            user["id"],
            new_password_hash=hash_password(payload.new_password),
            keep_token_hash=None,
        )
        db.create_session(
            token_hash=new_token_hash,
            user_id=user["id"],
            ttl_seconds=cfg.session_ttl_seconds,
            user_agent=request.headers.get("user-agent", ""),
        )
        _set_session_cookie(response, cfg, new_session)
        return {"ok": True}

    # ------------------------------------------------------------------
    # Checklist Progress Persistence
    # ------------------------------------------------------------------
    @app.put("/api/progress/item")
    def update_item_progress(
        payload: ItemProgressRequest,
        user: dict[str, Any] = Depends(require_user),
        _: None = Depends(verify_csrf),
    ) -> dict[str, Any]:
        rate_limiter.check(f"prog:{user['id']}", max_requests=180, window_seconds=60)
        if payload.item_id not in catalog.valid_item_ids:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Mục checklist không tồn tại.",
            )
        db.set_item_progress(user["id"], payload.item_id, payload.status)
        progress = db.get_user_progress(user["id"], catalog.valid_item_ids)
        return {
            "item_id": payload.item_id,
            "status": payload.status,
            "progress": progress,
            "stats": catalog.compute_stats(progress),
        }

    @app.put("/api/progress/bulk")
    def bulk_update_progress(
        payload: BulkProgressRequest,
        user: dict[str, Any] = Depends(require_user),
        _: None = Depends(verify_csrf),
    ) -> dict[str, Any]:
        rate_limiter.check(f"prog-bulk:{user['id']}", max_requests=30, window_seconds=60)
        invalid = [iid for iid in payload.updates if iid not in catalog.valid_item_ids]
        if invalid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Danh sách có mục checklist không hợp lệ.",
            )
        db.bulk_set_progress(user["id"], payload.updates)
        progress = db.get_user_progress(user["id"], catalog.valid_item_ids)
        return {
            "progress": progress,
            "stats": catalog.compute_stats(progress),
        }

    @app.post("/api/progress/reset")
    def reset_progress(
        payload: ResetProgressRequest,
        user: dict[str, Any] = Depends(require_user),
        _: None = Depends(verify_csrf),
    ) -> dict[str, Any]:
        if payload.category_slug:
            item_ids = catalog.category_item_ids.get(payload.category_slug)
            if item_ids is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Nhóm checklist không tồn tại.",
                )
            db.reset_user_progress(user["id"], item_ids)
        else:
            db.reset_user_progress(user["id"], None)

        progress = db.get_user_progress(user["id"], catalog.valid_item_ids)
        return {
            "progress": progress,
            "stats": catalog.compute_stats(progress),
        }

    # ------------------------------------------------------------------
    # Admin Analytics & CSV Export
    # ------------------------------------------------------------------
    @app.post("/api/admin/login")
    def admin_login(payload: AdminLoginRequest, request: Request) -> dict[str, Any]:
        ip = get_client_ip(request, cfg.trust_proxy, cfg.trusted_proxy_ips)
        rate_limiter.check(f"admin-login:{ip}", max_requests=10, window_seconds=300)
        rate_limiter.check("admin-login:global", max_requests=30, window_seconds=300)

        submitted_digest = hashlib.sha256(payload.password.encode("utf-8")).digest()
        expected_digest = hashlib.sha256(cfg.admin_password.encode("utf-8")).digest()
        if not hmac.compare_digest(submitted_digest, expected_digest):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Mật khẩu quản trị không đúng.",
            )
        token = create_admin_token(cfg.secret_key)
        return {"token": token, "expires_in": 43200}

    @app.get("/api/admin/overview")
    def admin_overview(
        search: str = Query(default="", max_length=120),
        limit: int = Query(default=100, ge=1, le=100),
        offset: int = Query(default=0, ge=0, le=50000),
        _: dict = Depends(require_admin),
    ) -> dict[str, Any]:
        data = db.get_admin_overview(catalog, search=search, limit=limit, offset=offset)
        return {
            "summary": data["summary"],
            "category_averages": data["category_averages"],
            "users": data["users"],
            "filtered_total": data["filtered_total"],
        }

    @app.get("/api/admin/export.csv")
    def admin_export_csv(
        request: Request,
        search: str = Query(default="", max_length=120),
        _: dict = Depends(require_admin),
    ) -> Response:
        ip = get_client_ip(request, cfg.trust_proxy, cfg.trusted_proxy_ips)
        rate_limiter.check(f"admin-csv:{ip}", max_requests=15, window_seconds=60)
        data = db.get_admin_overview(catalog, search=search, limit=5000, offset=0)
        buf = io.StringIO()
        buf.write("\ufeff")  # UTF-8 BOM for Microsoft Excel Vietnamese compatibility
        writer = csv.writer(buf)
        writer.writerow(
            [
                "Họ và tên",
                "Email",
                "Đơn vị / Phòng ban",
                "Đã hoàn thành",
                "Bỏ qua",
                "Tổng số mục",
                "Tỷ lệ hoàn thành (%)",
                "Mục Thiết yếu đã xong",
                "Tổng mục Thiết yếu",
                "Tỷ lệ Thiết yếu (%)",
                "Ngày đăng ký",
                "Hoạt động gần nhất",
            ]
        )
        for u in data["all_filtered_users"]:
            writer.writerow(
                [
                    sanitize_csv_cell(u["full_name"]),
                    sanitize_csv_cell(u["email"]),
                    sanitize_csv_cell(u["organization"]),
                    u["done"],
                    u["skipped"],
                    u["total"],
                    u["percent"],
                    u["essential_done"],
                    u["essential_total"],
                    u["essential_percent"],
                    sanitize_csv_cell(u["created_at"]),
                    sanitize_csv_cell(u["last_activity_at"]),
                ]
            )
        return PlainTextResponse(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": 'attachment; filename="tien-do-checklist-attt.csv"',
                "Cache-Control": "no-store",
            },
        )

    @app.delete("/api/admin/users/{user_id}")
    def admin_delete_user(
        user_id: str,
        _: dict = Depends(require_admin),
    ) -> dict[str, Any]:
        if len(user_id) != 32 or not all(c in "0123456789abcdef" for c in user_id):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="ID không hợp lệ.")
        deleted = db.delete_user(user_id)
        if not deleted:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Không tìm thấy tài khoản.")
        return {"ok": True}

    # ------------------------------------------------------------------
    # Static Frontend Serving (Production / Single-Container)
    # ------------------------------------------------------------------
    dist_dir = cfg.frontend_dist_dir
    if dist_dir.is_dir():
        assets_sub = dist_dir / "assets"
        if assets_sub.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_sub)), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> Response:
            if full_path.startswith("api/") or full_path == "api":
                return JSONResponse(status_code=404, content={"detail": "Không tìm thấy endpoint."})
            if "\x00" in full_path:
                return JSONResponse(status_code=400, content={"detail": "Đường dẫn không hợp lệ."})
            if full_path:
                try:
                    candidate = (dist_dir / full_path).resolve()
                    if candidate.is_relative_to(dist_dir) and candidate.is_file():
                        return FileResponse(candidate)
                except (ValueError, OSError):
                    return JSONResponse(status_code=400, content={"detail": "Đường dẫn không hợp lệ."})
            index_file = dist_dir / "index.html"
            if index_file.is_file():
                return FileResponse(index_file)
            return JSONResponse(status_code=404, content={"detail": "Frontend chưa được build."})

    return app


app = create_app()
