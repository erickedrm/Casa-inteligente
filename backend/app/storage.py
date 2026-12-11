from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import dict_row


class DatabaseStorage:
    """Unified persistence layer supporting local SQLite (WAL) and Neon/PostgreSQL via DATABASE_URL."""

    def __init__(self, data_dir: Path, database_url: str | None = None) -> None:
        self.data_dir = data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)

        if database_url is None:
            raw_url = (os.environ.get("DATABASE_URL") or "").strip()
        else:
            raw_url = database_url.strip()

        if raw_url.startswith("postgres://"):
            raw_url = "postgresql://" + raw_url[len("postgres://") :]

        self.database_url = raw_url
        self.is_postgres = self.database_url.startswith("postgresql://")
        self.sqlite_path = self.data_dir / "casa3d.db"

        self._pg_lock = threading.RLock()
        self._pg_conn: psycopg.Connection[dict[str, Any]] | None = None
        self._schema_ready = False

    def _connect_sqlite(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.sqlite_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        return conn

    def _get_pg_conn(self) -> psycopg.Connection[dict[str, Any]]:
        if self._pg_conn is None or self._pg_conn.closed:
            self._pg_conn = psycopg.connect(
                self.database_url,
                row_factory=dict_row,
                autocommit=True,
                connect_timeout=10,
            )
        return self._pg_conn

    def _reset_pg_conn(self) -> None:
        if self._pg_conn is not None:
            try:
                self._pg_conn.close()
            except Exception:
                pass
            self._pg_conn = None

    def close(self) -> None:
        with self._pg_lock:
            self._reset_pg_conn()

    def _adapt_sql(self, sql: str) -> str:
        return sql.replace("?", "%s") if self.is_postgres else sql

    def _execute(self, sql: str, params: tuple[Any, ...] = (), *, _skip_schema: bool = False) -> int:
        if not _skip_schema and not self._schema_ready:
            self._ensure_schema()
        adapted = self._adapt_sql(sql)
        if self.is_postgres:
            with self._pg_lock:
                for attempt in range(2):
                    try:
                        conn = self._get_pg_conn()
                        cur = conn.execute(adapted, params)
                        return cur.rowcount or 0
                    except (psycopg.OperationalError, psycopg.InterfaceError):
                        self._reset_pg_conn()
                        if attempt == 1:
                            raise
            return 0

        with self._connect_sqlite() as conn:
            cur = conn.execute(adapted, params)
            conn.commit()
            return cur.rowcount or 0

    def _fetchone(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        if not self._schema_ready:
            self._ensure_schema()
        adapted = self._adapt_sql(sql)
        if self.is_postgres:
            with self._pg_lock:
                for attempt in range(2):
                    try:
                        conn = self._get_pg_conn()
                        row = conn.execute(adapted, params).fetchone()
                        return dict(row) if row else None
                    except (psycopg.OperationalError, psycopg.InterfaceError):
                        self._reset_pg_conn()
                        if attempt == 1:
                            raise
            return None

        with self._connect_sqlite() as conn:
            row = conn.execute(adapted, params).fetchone()
            return dict(row) if row else None

    def _fetchall(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        if not self._schema_ready:
            self._ensure_schema()
        adapted = self._adapt_sql(sql)
        if self.is_postgres:
            with self._pg_lock:
                for attempt in range(2):
                    try:
                        conn = self._get_pg_conn()
                        rows = conn.execute(adapted, params).fetchall()
                        return [dict(r) for r in rows]
                    except (psycopg.OperationalError, psycopg.InterfaceError):
                        self._reset_pg_conn()
                        if attempt == 1:
                            raise
            return []

        with self._connect_sqlite() as conn:
            rows = conn.execute(adapted, params).fetchall()
            return [dict(r) for r in rows]

    def _ensure_schema(self) -> None:
        with self._pg_lock:
            if self._schema_ready:
                return
            stmts = [
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    username TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at DOUBLE PRECISION NOT NULL
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS houses (
                    user_id TEXT PRIMARY KEY,
                    layout_json TEXT NOT NULL,
                    updated_at DOUBLE PRECISION NOT NULL
                )
                """,
                """
                CREATE TABLE IF NOT EXISTS devices (
                    user_id TEXT NOT NULL,
                    id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    brand TEXT NOT NULL,
                    secrets_json TEXT NOT NULL,
                    PRIMARY KEY (user_id, id)
                )
                """,
                """
                CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices (user_id)
                """,
            ]
            for sql in stmts:
                self._execute(sql, _skip_schema=True)
            self._schema_ready = True

    def count_users(self) -> int:
        row = self._fetchone("SELECT COUNT(*) AS cnt FROM users")
        return int(row["cnt"]) if row else 0

    def get_user_by_username(self, username: str) -> dict[str, Any] | None:
        clean = username.strip().lower()
        return self._fetchone(
            "SELECT id, username, password_hash, created_at FROM users WHERE LOWER(username) = ?",
            (clean,),
        )

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        return self._fetchone(
            "SELECT id, username, created_at FROM users WHERE id = ?",
            (user_id,),
        )

    def create_user(self, user_id: str, username: str, password_hash: str) -> dict[str, Any]:
        clean = username.strip().lower()
        now = time.time()
        self._execute(
            "INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)",
            (user_id, clean, password_hash, now),
        )
        return {"id": user_id, "username": clean, "created_at": now}

    def get_house_json(self, user_id: str) -> dict[str, Any] | None:
        row = self._fetchone(
            "SELECT layout_json FROM houses WHERE user_id = ?",
            (user_id,),
        )
        return json.loads(row["layout_json"]) if row else None

    def save_house_json(self, user_id: str, layout_dict: dict[str, Any]) -> None:
        raw = json.dumps(layout_dict, ensure_ascii=False)
        now = time.time()
        self._execute(
            """
            INSERT INTO houses (user_id, layout_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT (user_id) DO UPDATE
            SET layout_json = EXCLUDED.layout_json, updated_at = EXCLUDED.updated_at
            """,
            (user_id, raw, now),
        )

    def list_devices(self, user_id: str) -> list[dict[str, Any]]:
        rows = self._fetchall(
            "SELECT id, name, kind, brand, secrets_json FROM devices WHERE user_id = ?",
            (user_id,),
        )
        return [
            {
                "device_id": r["id"],
                "name": r["name"],
                "kind": r["kind"],
                "brand": r["brand"],
                "secrets": json.loads(r["secrets_json"] or "{}"),
            }
            for r in rows
        ]

    def upsert_device(
        self,
        user_id: str,
        device_id: str,
        name: str,
        kind: str,
        brand: str,
        secrets: dict[str, Any] | None = None,
    ) -> None:
        raw_sec = json.dumps(secrets or {}, ensure_ascii=False)
        self._execute(
            """
            INSERT INTO devices (user_id, id, name, kind, brand, secrets_json)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (user_id, id) DO UPDATE
            SET name = EXCLUDED.name, kind = EXCLUDED.kind, brand = EXCLUDED.brand, secrets_json = EXCLUDED.secrets_json
            """,
            (user_id, device_id, name, kind, brand, raw_sec),
        )

    def update_device_secrets(
        self, user_id: str, device_id: str, secrets: dict[str, Any]
    ) -> None:
        raw_sec = json.dumps(secrets, ensure_ascii=False)
        self._execute(
            "UPDATE devices SET secrets_json = ? WHERE user_id = ? AND id = ?",
            (raw_sec, user_id, device_id),
        )

    def rename_device(self, user_id: str, device_id: str, name: str) -> bool:
        updated = self._execute(
            "UPDATE devices SET name = ? WHERE user_id = ? AND id = ?",
            (name.strip(), user_id, device_id),
        )
        return updated > 0

    def delete_device(self, user_id: str, device_id: str) -> bool:
        deleted = self._execute(
            "DELETE FROM devices WHERE user_id = ? AND id = ?",
            (user_id, device_id),
        )
        return deleted > 0
