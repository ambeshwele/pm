import copy
import sqlite3

import pytest
from fastapi.testclient import TestClient

from app import db
from app.main import app
from app.models import Board


def test_creates_database_when_missing(database_path, client):
    assert database_path.exists()
    with sqlite3.connect(database_path) as conn:
        tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        users = [row[0] for row in conn.execute("SELECT username FROM users")]
    assert {"users", "boards"} <= tables
    assert users == ["user"]


def test_init_is_idempotent(client):
    db.init_db(["user"])
    with db.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1


def test_default_board_is_valid():
    board = db.default_board()
    assert [column.title for column in board.columns] == [
        "Backlog", "Discovery", "In Progress", "Review", "Done",
    ]
    assert len(board.cards) == 8


def test_get_returns_default_board_for_new_user(signed_in):
    response = signed_in.get("/api/board")
    assert response.status_code == 200
    assert response.json() == db.default_board().model_dump()


def test_put_then_get_round_trips(signed_in):
    board = signed_in.get("/api/board").json()
    board["columns"][0]["title"] = "Ideas"
    board["columns"][0]["cardIds"].remove("card-1")
    board["columns"][4]["cardIds"].append("card-1")
    board["cards"]["card-9"] = {"id": "card-9", "title": "New", "details": ""}
    board["columns"][1]["cardIds"].append("card-9")

    response = signed_in.put("/api/board", json=board)
    assert response.status_code == 200
    assert response.json() == board
    assert signed_in.get("/api/board").json() == board


def test_board_persists_across_app_restarts(signed_in):
    board = signed_in.get("/api/board").json()
    board["columns"][0]["title"] = "Persisted"
    signed_in.put("/api/board", json=board)

    with TestClient(app) as fresh:
        fresh.post("/api/auth/login", json={"username": "user", "password": "password"})
        assert fresh.get("/api/board").json()["columns"][0]["title"] == "Persisted"


def mutate(board, change):
    board = copy.deepcopy(board)
    change(board)
    return board


INVALID_CHANGES = {
    "unknown card id in column": lambda b: b["columns"][0]["cardIds"].append("missing"),
    "card in two columns": lambda b: b["columns"][1]["cardIds"].append("card-1"),
    "card in no column": lambda b: b["columns"][0]["cardIds"].remove("card-1"),
    "card key does not match id": lambda b: b["cards"].update(
        {"card-1": {"id": "card-x", "title": "T", "details": ""}}
    ),
    "duplicate column id": lambda b: b["columns"].append(
        {"id": "col-backlog", "title": "Dup", "cardIds": []}
    ),
    "missing card field": lambda b: b["cards"]["card-1"].pop("details"),
    "empty card title": lambda b: b["cards"]["card-1"].update({"title": ""}),
    "missing columns": lambda b: b.pop("columns"),
    "empty column title": lambda b: b["columns"][0].update({"title": ""}),
    "card title too long": lambda b: b["cards"]["card-1"].update({"title": "x" * 201}),
    "card details too long": lambda b: b["cards"]["card-1"].update({"details": "x" * 1001}),
    "too many columns": lambda b: b["columns"].extend(
        {"id": f"col-extra-{i}", "title": "Extra", "cardIds": []} for i in range(6)
    ),
    "too many cards": lambda b: [
        (b["cards"].update({f"c{i}": {"id": f"c{i}", "title": "T", "details": ""}}), b["columns"][0]["cardIds"].append(f"c{i}"))
        for i in range(93)
    ],
}


@pytest.mark.parametrize("name", INVALID_CHANGES)
def test_put_rejects_invalid_board(signed_in, name):
    board = signed_in.get("/api/board").json()
    response = signed_in.put("/api/board", json=mutate(board, INVALID_CHANGES[name]))
    assert response.status_code == 422
    assert signed_in.get("/api/board").json() == board


def test_routes_require_sign_in(client):
    assert client.get("/api/board").status_code == 401
    board = db.default_board().model_dump()
    assert client.put("/api/board", json=board).status_code == 401


def test_boards_are_per_user(signed_in):
    db.init_db(["other"])
    other_id = db.get_user_id("other")
    other_board = Board(columns=[{"id": "col-x", "title": "Other", "cardIds": []}], cards={})
    db.save_board(other_id, other_board)

    assert signed_in.get("/api/board").json() == db.default_board().model_dump()
    assert db.get_board(other_id) == other_board
