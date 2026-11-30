from __future__ import annotations

import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

from .checklist_loader import ChecklistCatalog


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.replace(microsecond=0).isoformat()


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class Database:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        conn.execute("PRAGMA busy_timeout=5000;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    full_name TEXT NOT NULL,
                    organization TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    last_login_at TEXT
                );

                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    user_agent TEXT NOT NULL DEFAULT ''
                );
                CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
                CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);

                CREATE TABLE IF NOT EXISTS user_progress (
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    item_id TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('done', 'skipped')),
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, item_id)
                );
                CREATE INDEX IF NOT EXISTS idx_progress_user ON user_progress(user_id);
                """
            )

    @staticmethod
    def _public_user(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "email": row["email"],
            "full_name": row["full_name"],
            "organization": row["organization"],
            "created_at": row["created_at"],
            "last_login_at": row["last_login_at"],
        }

    def create_user(
        self,
        *,
        email: str,
        password_hash: str,
        full_name: str,
        organization: str,
    ) -> dict[str, Any]:
        now = _iso(_utc_now())
        user_id = uuid.uuid4().hex
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO users (id, email, password_hash, full_name, organization, created_at, updated_at, last_login_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, email, password_hash, full_name, organization, now, now, now),
            )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return self._public_user(row)

    def get_user_auth_by_email(self, email: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row:
            return None
        return dict(row)

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            return None
        return self._public_user(row)

    def get_user_auth_by_id(self, user_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return dict(row) if row else None

    def touch_last_login(self, user_id: str) -> None:
        now = _iso(_utc_now())
        with self.connect() as conn:
            conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now, user_id))

    def update_user_profile(self, user_id: str, *, full_name: str, organization: str) -> dict[str, Any]:
        now = _iso(_utc_now())
        with self.connect() as conn:
            conn.execute(
                "UPDATE users SET full_name = ?, organization = ?, updated_at = ? WHERE id = ?",
                (full_name, organization, now, user_id),
            )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return self._public_user(row)

    def update_user_password(
        self,
        user_id: str,
        *,
        new_password_hash: str,
        keep_token_hash: str | None = None,
    ) -> None:
        now = _iso(_utc_now())
        with self.connect() as conn:
            conn.execute(
                "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
                (new_password_hash, now, user_id),
            )
            if keep_token_hash:
                conn.execute(
                    "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
                    (user_id, keep_token_hash),
                )
            else:
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))

    def create_session(
        self,
        *,
        token_hash: str,
        user_id: str,
        ttl_seconds: int,
        user_agent: str = "",
    ) -> None:
        now = _utc_now()
        expires = now + timedelta(seconds=ttl_seconds)
        with self.connect() as conn:
            conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (_iso(now),))
            conn.execute(
                """
                INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent)
                VALUES (?, ?, ?, ?, ?)
                """,
                (token_hash, user_id, _iso(now), _iso(expires), user_agent[:240]),
            )

    def get_session_user(self, token_hash: str) -> dict[str, Any] | None:
        now_iso = _iso(_utc_now())
        with self.connect() as conn:
            row = conn.execute(
                """
                SELECT u.id, u.email, u.full_name, u.organization, u.created_at, u.last_login_at
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ? AND s.expires_at > ?
                """,
                (token_hash, now_iso),
            ).fetchone()
        return self._public_user(row) if row else None

    def delete_session(self, token_hash: str) -> None:
        with self.connect() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))

    def get_user_progress(self, user_id: str, valid_item_ids: frozenset[str]) -> dict[str, str]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT item_id, status FROM user_progress WHERE user_id = ?",
                (user_id,),
            ).fetchall()
        return {r["item_id"]: r["status"] for r in rows if r["item_id"] in valid_item_ids}

    def set_item_progress(self, user_id: str, item_id: str, status_val: str) -> None:
        now = _iso(_utc_now())
        with self.connect() as conn:
            if status_val == "todo":
                conn.execute(
                    "DELETE FROM user_progress WHERE user_id = ? AND item_id = ?",
                    (user_id, item_id),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO user_progress (user_id, item_id, status, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(user_id, item_id) DO UPDATE SET
                        status = excluded.status,
                        updated_at = excluded.updated_at
                    """,
                    (user_id, item_id, status_val, now),
                )

    def bulk_set_progress(self, user_id: str, updates: dict[str, str]) -> None:
        if not updates:
            return
        now = _iso(_utc_now())
        with self.connect() as conn:
            for item_id, status_val in updates.items():
                if status_val == "todo":
                    conn.execute(
                        "DELETE FROM user_progress WHERE user_id = ? AND item_id = ?",
                        (user_id, item_id),
                    )
                else:
                    conn.execute(
                        """
                        INSERT INTO user_progress (user_id, item_id, status, updated_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(user_id, item_id) DO UPDATE SET
                            status = excluded.status,
                            updated_at = excluded.updated_at
                        """,
                        (user_id, item_id, status_val, now),
                    )

    def reset_user_progress(self, user_id: str, item_ids: list[str] | None = None) -> None:
        with self.connect() as conn:
            if item_ids is None:
                conn.execute("DELETE FROM user_progress WHERE user_id = ?", (user_id,))
            elif item_ids:
                placeholders = ",".join("?" for _ in item_ids)
                conn.execute(
                    f"DELETE FROM user_progress WHERE user_id = ? AND item_id IN ({placeholders})",
                    [user_id, *item_ids],
                )

    def delete_user(self, user_id: str) -> bool:
        with self.connect() as conn:
            cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
            return cur.rowcount > 0

    def get_admin_overview(
        self,
        catalog: ChecklistCatalog,
        *,
        search: str = "",
        limit: int = 100,
        offset: int = 0,
    ) -> dict[str, Any]:
        with self.connect() as conn:
            all_users = conn.execute(
                """
                SELECT id, email, full_name, organization, created_at, last_login_at
                FROM users
                ORDER BY created_at DESC
                """
            ).fetchall()
            all_progress = conn.execute(
                "SELECT user_id, item_id, status, updated_at FROM user_progress"
            ).fetchall()

        prog_by_user: dict[str, dict[str, str]] = {}
        last_activity_by_user: dict[str, str] = {}
        for row in all_progress:
            uid = row["user_id"]
            iid = row["item_id"]
            if iid not in catalog.valid_item_ids:
                continue
            prog_by_user.setdefault(uid, {})[iid] = row["status"]
            prev = last_activity_by_user.get(uid, "")
            if row["updated_at"] > prev:
                last_activity_by_user[uid] = row["updated_at"]

        total_users = len(all_users)
        active_users = 0
        sum_percent = 0
        sum_essential_percent = 0
        cat_percent_sums: dict[str, int] = {c["slug"]: 0 for c in catalog.categories}

        enriched_users: list[dict[str, Any]] = []
        search_clean = search.strip().lower()

        for u in all_users:
            uid = u["id"]
            u_prog = prog_by_user.get(uid, {})
            stats = catalog.compute_stats(u_prog)
            if stats["done"] > 0 or stats["skipped"] > 0:
                active_users += 1
            sum_percent += stats["percent"]
            sum_essential_percent += stats["essential_percent"]
            for slug, cstat in stats["by_category"].items():
                cat_percent_sums[slug] += cstat["percent"]

            record = {
                "id": uid,
                "full_name": u["full_name"],
                "email": u["email"],
                "organization": u["organization"],
                "created_at": u["created_at"],
                "last_login_at": u["last_login_at"],
                "last_activity_at": last_activity_by_user.get(uid) or u["last_login_at"] or u["created_at"],
                "done": stats["done"],
                "skipped": stats["skipped"],
                "total": stats["total"],
                "percent": stats["percent"],
                "essential_done": stats["essential_done"],
                "essential_total": stats["essential_total"],
                "essential_percent": stats["essential_percent"],
            }

            if search_clean:
                haystack = f"{u['full_name']} {u['email']} {u['organization']}".lower()
                if search_clean not in haystack:
                    continue
            enriched_users.append(record)

        avg_percent = round(sum_percent / total_users) if total_users > 0 else 0
        avg_essential_percent = round(sum_essential_percent / total_users) if total_users > 0 else 0
        category_averages = [
            {
                "slug": c["slug"],
                "title": c["title"],
                "item_count": len(c["checklist"]),
                "avg_percent": round(cat_percent_sums[c["slug"]] / total_users) if total_users > 0 else 0,
            }
            for c in catalog.categories
        ]

        filtered_total = len(enriched_users)
        paged = enriched_users[offset : offset + limit]

        return {
            "summary": {
                "total_users": total_users,
                "active_users": active_users,
                "avg_percent": avg_percent,
                "avg_essential_percent": avg_essential_percent,
                "total_items": catalog.summary["total_items"],
                "essential_count": catalog.summary["essential_count"],
            },
            "category_averages": category_averages,
            "users": paged,
            "filtered_total": filtered_total,
            "all_filtered_users": enriched_users,
        }
