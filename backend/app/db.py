import json
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from app.models import Board

DEFAULT_BOARD_PATH = Path(__file__).resolve().parent / "default_board.json"

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY,
  username   TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS boards (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id),
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- One row per AI chat message sent by a guest, for the guest chat limits.
CREATE TABLE IF NOT EXISTS guest_chats (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
"""

# Guest accounts are named GUEST_PREFIX + random hex, one per guest sign-in.
GUEST_PREFIX = "guest-"


def database_path() -> Path:
    return Path(os.environ.get("DATABASE_PATH", "data/app.db"))


@contextmanager
def connect():
    conn = sqlite3.connect(database_path())
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init_db(usernames: list[str]) -> None:
    database_path().parent.mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)
        conn.executemany(
            "INSERT OR IGNORE INTO users (username) VALUES (?)",
            [(username,) for username in usernames],
        )


def create_user(username: str) -> None:
    with connect() as conn:
        conn.execute("INSERT INTO users (username) VALUES (?)", (username,))


def delete_old_guests(days: int) -> None:
    """Delete guest accounts, their boards and chat records older than `days`."""
    old_guests = f"""
        SELECT id FROM users
        WHERE username LIKE '{GUEST_PREFIX}%' AND created_at < datetime('now', '-{int(days)} days')
    """
    with connect() as conn:
        conn.execute(f"DELETE FROM guest_chats WHERE user_id IN ({old_guests})")
        conn.execute(f"DELETE FROM boards WHERE user_id IN ({old_guests})")
        conn.execute(f"DELETE FROM users WHERE id IN ({old_guests})")


def reserve_guest_chat(user_id: int) -> tuple[int, int, int]:
    """Record a guest chat and return (its row id, chats by this guest, chats by all guests
    in the last day), both counts including this one.

    Count and insert run in one write transaction, so parallel requests cannot all pass
    the limit check before any of them is recorded.
    """
    with connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row_id = conn.execute("INSERT INTO guest_chats (user_id) VALUES (?)", (user_id,)).lastrowid
        mine = conn.execute(
            "SELECT COUNT(*) FROM guest_chats WHERE user_id = ?", (user_id,)
        ).fetchone()[0]
        today = conn.execute(
            "SELECT COUNT(*) FROM guest_chats WHERE created_at > datetime('now', '-1 day')"
        ).fetchone()[0]
    return row_id, mine, today


def delete_guest_chat(row_id: int) -> None:
    with connect() as conn:
        conn.execute("DELETE FROM guest_chats WHERE id = ?", (row_id,))


def get_user_id(username: str) -> int | None:
    with connect() as conn:
        row = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
    return row[0] if row else None


def default_board() -> Board:
    return Board.model_validate_json(DEFAULT_BOARD_PATH.read_text())


def get_board(user_id: int) -> Board:
    with connect() as conn:
        row = conn.execute("SELECT data FROM boards WHERE user_id = ?", (user_id,)).fetchone()
    if row is None:
        board = default_board()
        save_board(user_id, board)
        return board
    return Board.model_validate_json(row[0])


def save_board(user_id: int, board: Board) -> None:
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO boards (user_id, data) VALUES (?, ?)
            ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = CURRENT_TIMESTAMP
            """,
            (user_id, board.model_dump_json()),
        )
