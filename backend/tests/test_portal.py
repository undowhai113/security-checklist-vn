from __future__ import annotations

import unicodedata
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    backend_root = Path(__file__).resolve().parent.parent
    settings = Settings(
        app_env="test",
        data_dir=tmp_path,
        assets_dir=backend_root / "assets",
        frontend_dist_dir=tmp_path / "nonexistent_dist",
        db_path=tmp_path / "test.db",
        secret_key="a" * 64,
        admin_password="TestAdminPassword!2026",
        cookie_secure=False,
        trust_proxy=False,
        trusted_proxy_ips=("127.0.0.1", "::1"),
        allowed_hosts=["*"],
        session_ttl_seconds=86400,
        site_title="Checklist Test",
        site_subtitle="Test subtitle",
        site_org_name="Test Org",
        site_logo_url="",
        site_footer_note="MIT Attribution",
    )
    app = create_app(settings)
    return TestClient(app)


def _csrf_headers(client: TestClient) -> dict[str, str]:
    res = client.get("/api/bootstrap")
    assert res.status_code == 200
    token = res.json()["csrf_token"]
    return {"X-CSRF-Token": token}


def test_catalog_integrity_excludes_smart_home_and_has_244_items(client: TestClient):
    res = client.get("/api/bootstrap")
    assert res.status_code == 200
    body = res.json()

    assert body["summary"]["total_categories"] == 11
    assert body["summary"]["total_items"] == 244
    assert body["summary"]["essential_count"] == 87
    assert body["summary"]["optional_count"] == 98
    assert body["summary"]["advanced_count"] == 59

    slugs = [c["slug"] for c in body["categories"]]
    assert "smart-home" not in slugs
    assert slugs[0] == "authentication"
    assert slugs[-1] == "physical-security"

    seen_ids: set[str] = set()
    for cat in body["categories"]:
        assert cat["title"] == unicodedata.normalize("NFC", cat["title"])
        for item in cat["checklist"]:
            assert item["id"] not in seen_ids
            seen_ids.add(item["id"])
            assert item["priority"] in {"essential", "optional", "advanced"}
            assert item["point"] == unicodedata.normalize("NFC", item["point"])
            assert len(item["point"]) > 3
    assert len(seen_ids) == 244


def test_csrf_required_on_mutating_auth_and_progress_routes(client: TestClient):
    # Missing CSRF token -> 403
    res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Nguyễn Văn A",
            "email": "csrf@example.vn",
            "password": "StrongPassword123!",
        },
    )
    assert res.status_code == 403


def test_register_login_progress_and_password_change_flow(client: TestClient):
    headers = _csrf_headers(client)
    boot = client.get("/api/bootstrap").json()
    first_item_id = boot["categories"][0]["checklist"][0]["id"]
    second_item_id = boot["categories"][0]["checklist"][1]["id"]

    # Register with NFD Vietnamese name and pending item -> normalized to NFC & saved immediately
    nfd_name = unicodedata.normalize("NFD", "Nguyễn Thị Ánh")
    reg = client.post(
        "/api/auth/register",
        headers=headers,
        json={
            "full_name": nfd_name,
            "email": "  Anh.Nguyen@Example.VN ",
            "password": "MatKhauAnToan!2026",
            "organization": "Phòng Kỹ thuật",
            "pending_item": {"item_id": first_item_id, "status": "done"},
        },
    )
    assert reg.status_code == 201
    reg_body = reg.json()
    assert reg_body["user"]["full_name"] == unicodedata.normalize("NFC", "Nguyễn Thị Ánh")
    assert reg_body["user"]["email"] == "anh.nguyen@example.vn"
    assert len(reg_body["user"]["id"]) == 32  # UUID4 hex, not sequential int
    assert reg_body["progress"][first_item_id] == "done"
    assert reg_body["stats"]["done"] == 1

    # Refresh CSRF token returned by register
    headers = {"X-CSRF-Token": reg_body["csrf_token"]}

    # Duplicate email returns 409
    dup = client.post(
        "/api/auth/register",
        headers=headers,
        json={
            "full_name": "Another User",
            "email": "anh.nguyen@example.vn",
            "password": "AnotherStrongPassword!2026",
        },
    )
    assert dup.status_code == 409

    # Mark second item skipped
    upd = client.put(
        "/api/progress/item",
        headers=headers,
        json={"item_id": second_item_id, "status": "skipped"},
    )
    assert upd.status_code == 200
    assert upd.json()["stats"]["done"] == 1
    assert upd.json()["stats"]["skipped"] == 1

    # Invalid item returns 404
    bad_item = client.put(
        "/api/progress/item",
        headers=headers,
        json={"item_id": "smart-home:fake", "status": "done"},
    )
    assert bad_item.status_code == 404

    # Update profile
    prof = client.patch(
        "/api/auth/profile",
        headers=headers,
        json={"full_name": "Nguyễn Thị Ánh Ngọc", "organization": "Trung tâm ATTT"},
    )
    assert prof.status_code == 200
    assert prof.json()["user"]["organization"] == "Trung tâm ATTT"

    # Change password revokes old session cookie and rotates to new session
    old_session = client.cookies.get("psc_session")
    pw = client.post(
        "/api/auth/password",
        headers=headers,
        json={
            "current_password": "MatKhauAnToan!2026",
            "new_password": "MatKhauMoiRatManh!2026",
        },
    )
    assert pw.status_code == 200
    assert client.cookies.get("psc_session") != old_session

    # Reset category clears both items
    rst = client.post(
        "/api/progress/reset",
        headers=headers,
        json={"category_slug": "authentication"},
    )
    assert rst.status_code == 200
    assert rst.json()["stats"]["done"] == 0
    assert rst.json()["stats"]["skipped"] == 0

    # Logout clears session
    out = client.post("/api/auth/logout", headers=headers)
    assert out.status_code == 200
    assert client.get("/api/auth/me").status_code == 401

    # Login with old password fails, new password succeeds
    headers = {"X-CSRF-Token": out.json()["csrf_token"]}
    bad_login = client.post(
        "/api/auth/login",
        headers=headers,
        json={"email": "anh.nguyen@example.vn", "password": "MatKhauAnToan!2026"},
    )
    assert bad_login.status_code == 401

    ok_login = client.post(
        "/api/auth/login",
        headers=headers,
        json={"email": "anh.nguyen@example.vn", "password": "MatKhauMoiRatManh!2026"},
    )
    assert ok_login.status_code == 200
    assert ok_login.json()["user"]["full_name"] == "Nguyễn Thị Ánh Ngọc"


def test_admin_overview_csv_formula_sanitization_and_delete(client: TestClient):
    headers = _csrf_headers(client)
    boot = client.get("/api/bootstrap").json()
    item_id = boot["categories"][0]["checklist"][0]["id"]

    # Register a user with formula-like organization name to verify CSV injection defense
    reg = client.post(
        "/api/auth/register",
        headers=headers,
        json={
            "full_name": "Trần Văn Bình",
            "email": "binh@example.vn",
            "password": "SafePassword!2026",
            "organization": "=CMD|' /C calc'!A0",
            "pending_item": {"item_id": item_id, "status": "done"},
        },
    )
    assert reg.status_code == 201
    user_id = reg.json()["user"]["id"]

    # Unauthenticated admin overview -> 401
    assert client.get("/api/admin/overview").status_code == 401

    # Wrong admin password (including non-ASCII Vietnamese chars) -> 401, never 500
    assert client.post("/api/admin/login", json={"password": "wrong"}).status_code == 401
    assert client.post("/api/admin/login", json={"password": "mật-khẩu-tiếng-việt"}).status_code == 401

    # Correct admin login
    adm = client.post("/api/admin/login", json={"password": "TestAdminPassword!2026"})
    assert adm.status_code == 200
    assert adm.headers.get("cache-control") == "no-store"
    adm_headers = {"Authorization": f"Bearer {adm.json()['token']}"}

    ov = client.get("/api/admin/overview", headers=adm_headers)
    assert ov.status_code == 200
    ov_data = ov.json()
    assert ov_data["summary"]["total_users"] == 1
    assert ov_data["summary"]["active_users"] == 1
    assert len(ov_data["category_averages"]) == 11
    assert ov_data["users"][0]["done"] == 1

    # Export CSV has UTF-8 BOM and neutralizes formula injection
    csv_res = client.get("/api/admin/export.csv", headers=adm_headers)
    assert csv_res.status_code == 200
    assert csv_res.text.startswith("\ufeff")
    assert "'=CMD|" in csv_res.text

    # Delete user
    del_res = client.delete(f"/api/admin/users/{user_id}", headers=adm_headers)
    assert del_res.status_code == 200

    ov2 = client.get("/api/admin/overview", headers=adm_headers).json()
    assert ov2["summary"]["total_users"] == 0


def test_spa_null_byte_and_malformed_admin_token_do_not_500(tmp_path: Path):
    backend_root = Path(__file__).resolve().parent.parent
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html><body>ok</body></html>", encoding="utf-8")
    settings = Settings(
        app_env="test",
        data_dir=tmp_path,
        assets_dir=backend_root / "assets",
        frontend_dist_dir=dist,
        db_path=tmp_path / "edge.db",
        secret_key="b" * 64,
        admin_password="TestAdminPassword!2026",
        cookie_secure=False,
        trust_proxy=False,
        trusted_proxy_ips=("127.0.0.1", "::1"),
        allowed_hosts=["*"],
        session_ttl_seconds=3600,
        site_title="Test",
        site_subtitle="Sub",
        site_org_name="Org",
        site_logo_url="",
        site_footer_note="Note",
    )
    edge_client = TestClient(create_app(settings), raise_server_exceptions=False)
    assert edge_client.get("/foo%00bar").status_code == 400
    assert edge_client.get("/../../etc/passwd").status_code == 200
    assert (
        edge_client.get(
            "/api/admin/overview",
            headers={"Authorization": "Bearer not-valid-base64.sig"},
        ).status_code
        == 401
    )

    # Origin: null must be rejected even with matching CSRF token
    boot = edge_client.get("/api/bootstrap")
    csrf = boot.json()["csrf_token"]
    null_origin_res = edge_client.post(
        "/api/auth/logout",
        headers={"X-CSRF-Token": csrf, "Origin": "null"},
    )
    assert null_origin_res.status_code == 403


def test_trusted_proxy_ip_extraction_and_logo_csp(tmp_path: Path):
    from types import SimpleNamespace
    from app.security import get_client_ip

    untrusted_req = SimpleNamespace(
        client=SimpleNamespace(host="203.0.113.55"),
        headers={"x-forwarded-for": "1.2.3.4"},
    )
    assert get_client_ip(untrusted_req, trust_proxy=True, trusted_proxy_ips=("127.0.0.1",)) == "203.0.113.55"

    trusted_req = SimpleNamespace(
        client=SimpleNamespace(host="127.0.0.1"),
        headers={"x-forwarded-for": "9.9.9.9, 198.51.100.77, 127.0.0.1"},
    )
    assert get_client_ip(trusted_req, trust_proxy=True, trusted_proxy_ips=("127.0.0.1",)) == "198.51.100.77"

    backend_root = Path(__file__).resolve().parent.parent
    settings = Settings(
        app_env="test",
        data_dir=tmp_path,
        assets_dir=backend_root / "assets",
        frontend_dist_dir=tmp_path / "none",
        db_path=tmp_path / "logo.db",
        secret_key="c" * 64,
        admin_password="TestAdminPassword!2026",
        cookie_secure=False,
        trust_proxy=False,
        trusted_proxy_ips=("127.0.0.1",),
        allowed_hosts=["*"],
        session_ttl_seconds=3600,
        site_title="Test",
        site_subtitle="Sub",
        site_org_name="Org",
        site_logo_url="https://cdn.example.vn/logo.png",
        site_footer_note="Note",
    )
    c = TestClient(create_app(settings))
    res = c.get("/api/health")
    assert "https://cdn.example.vn" in res.headers.get("content-security-policy", "")


