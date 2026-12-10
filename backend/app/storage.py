from __future__ import annotations

import json
import os
import sqlite3
import time
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import dict_row


class DatabaseStorage:
    """Unified persistence layer supporting local SQLite and Neon/PostgreSQL via DATABASE_URL."""

    def __init__(self, data_dir: Path, database_url: str | None = None) -> None:
        self.data_dir = data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)

        raw_url = (database_url or os.environ.get("DATABASE_URL") or "").strip()
        if raw_url.startswith("postgres://"):
            raw_url = "postgresql://" + raw_url[len("postgres://") :]

        self.database_url = raw_url
        self.is_postgres = self.database_url.startswith("postgresql://")
        self.sqlite_path = self.data_dir / "casa3d.db"
        self._init_schema()

    def _connect_sqlite(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.sqlite_path))
        conn.row_factory = sqlite3.Row
        return conn

    def _connect_pg(self) -> psycopg.Connection:
        return psycopg.connect(self.database_url, row_factory=dict_row)

    def _init_schema(self) -> None:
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
        ]
        if self.is_postgres:
            with self._connect_pg() as conn:
                with conn.cursor() as cur:
                    for sql in stmts:
                        cur.execute(sql)
                conn.commit()
        else:
            with self._connect_sqlite() as conn:
                for sql in stmts:
                    conn.execute(sql)
                conn.commit()

    def count_users(self) -> int:
        if self.is_postgres:
            with self._connect_pg() as conn:
                row = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
                return int(row["cnt"]) if row else 0
        with self._connect_sqlite() as conn:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
            return int(row["cnt"]) if row else 0

    def get_user_by_username(self, username: str) -> dict[str, Any] | None:
        clean = username.strip().lower()
        if self.is_postgres:
            with self._connect_pg() as conn:
                row = conn.execute(
                    "SELECT id, username, password_hash, created_at FROM users WHERE LOWER(username) = %s",
                    (clean,),
                ).fetchone()
                return dict(row) if row else None
        with self._connect_sqlite() as conn:
            row = conn.execute(
                "SELECT id, username, password_hash, created_at FROM users WHERE LOWER(username) = ?",
                (clean,),
            ).fetchone()
            return dict(row) if row else None

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        if self.is_postgres:
            with self._connect_pg() as conn:
                row = conn.execute(
                    "SELECT id, username, created_at FROM users WHERE id = %s",
                    (user_id,),
                ).fetchone()
                return dict(row) if row else None
        with self._connect_sqlite() as conn:
            row = conn.execute(
                "SELECT id, username, created_at FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()
            return dict(row) if row else None

    def create_user(self, user_id: str, username: str, password_hash: str) -> dict[str, Any]:
        clean = username.strip().lower()
        now = time.time()
        if self.is_postgres:
            with self._connect_pg() as conn:
                conn.execute(
                    "INSERT INTO users (id, username, password_hash, created_at) VALUES (%s, %s, %s, %s)",
                    (user_id, clean, password_hash, now),
                )
                conn.commit()
        else:
            with self._connect_sqlite() as conn:
                conn.execute(
                    "INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)",
                    (user_id, clean, password_hash, now),
                )
                conn.commit()
        return {"id": user_id, "username": clean, "created_at": now}

    def get_house_json(self, user_id: str) -> dict[str, Any] | None:
        if self.is_postgres:
            with self._connect_pg() as conn:
                row = conn.execute(
                    "SELECT layout_json FROM houses WHERE user_id = %s",
                    (user_id,),
                ).fetchone()
                return json.loads(row["layout_json"]) if row else None
        with self._connect_sqlite() as conn:
            row = conn.execute(
                "SELECT layout_json FROM houses WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            return json.loads(row["layout_json"]) if row else None

    def save_house_json(self, user_id: str, layout_dict: dict[str, Any]) -> None:
        raw = json.dumps(layout_dict, ensure_ascii=False)
        now = time.time()
        if self.is_postgres:
            with self._connect_pg() as conn:
                conn.execute(
                    """
                    INSERT INTO houses (user_id, layout_json, updated_at)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (user_id) DO UPDATE
                    SET layout_json = EXCLUDED.layout_json, updated_at = EXCLUDED.updated_at
                    """,
                    (user_id, raw, now),
                )
                conn.commit()
        else:
            with self._connect_sqlite() as conn:
                conn.execute(
                    """
                    INSERT INTO houses (user_id, layout_json, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE
                    SET layout_json = excluded.layout_json, updated_at = excluded.updated_at
                    """,
                    (user_id, raw, now),
                )
                conn.commit()

    def list_devices(self, user_id: str) -> list[dict[str, Any]]:
        if self.is_postgres:
            with self._connect_pg() as conn:
                rows = conn.execute(
                    "SELECT id, name, kind, brand, secrets_json FROM devices WHERE user_id = %s",
                    (user_id,),
                ).fetchall()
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
        with self._connect_sqlite() as conn:
            rows = conn.execute(
                "SELECT id, name, kind, brand, secrets_json FROM devices WHERE user_id = ?",
                (user_id,),
            ).fetchall()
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
        if self.is_postgres:
            with self._connect_pg() as conn:
                conn.execute(
                    """
                    INSERT INTO devices (user_id, id, name, kind, brand, secrets_json)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (user_id, id) DO UPDATE
                    SET name = EXCLUDED.name, kind = EXCLUDED.kind, brand = EXCLUDED.brand, secrets_json = EXCLUDED.secrets_json
                    """,
                    (user_id, device_id, name, kind, brand, raw_sec),
                )
                conn.commit()
        else:
            with self._connect_sqlite() as conn:
                conn.execute(
                    """
                    INSERT INTO devices (user_id, id, name, kind, brand, secrets_json)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(user_id, id) DO UPDATE
                    SET name = excluded.name, kind = excluded.kind, brand = excluded.brand, secrets_json = excluded.secrets_json
                    """,
                    (user_id, device_id, name, kind, brand, raw_sec),
                )
                conn.commit()

    def update_device_secrets(
        self, user_id: str, device_id: str, secrets: dict[str, Any]
    ) -> None:
        raw_sec = json.dumps(secrets, ensure_ascii=False)
        if self.is_postgres:
            with self._connect_pg() as conn:
                conn.execute(
                    "UPDATE devices SET secrets_json = %s WHERE user_id = %s AND id = %s",
                    (raw_sec, user_id, device_id),
                )
                conn.commit()
        else:
            with self._connect_sqlite() as conn:
                conn.execute(
                    "UPDATE devices SET secrets_json = ? WHERE user_id = ? AND id = ?",
                    (raw_sec, user_id, device_id),
                )
                conn.commit()
