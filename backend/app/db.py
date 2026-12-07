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
"""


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


def get_user_id(username: str) -> int:
    with connect() as conn:
        row = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
    return row[0]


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
