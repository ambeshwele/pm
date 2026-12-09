import json
import os
from types import SimpleNamespace

import pytest

from app import ai, db
from app.chat import AI_UNAVAILABLE, INVALID_BOARD_NOTE
from app.models import AIBoard, ChatResult

live = pytest.mark.skipif(not os.environ.get("ANTHROPIC_API_KEY"), reason="ANTHROPIC_API_KEY not set")


class FakeMessages:
    def __init__(self, result, stop_reason):
        self.result = result
        self.stop_reason = stop_reason
        self.calls = []

    def parse(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(parsed_output=self.result, stop_reason=self.stop_reason)


def fake_ai(monkeypatch, result, stop_reason="end_turn"):
    messages = FakeMessages(result, stop_reason)
    monkeypatch.setattr(ai, "get_client", lambda: SimpleNamespace(messages=messages))
    return messages


def ai_board(board: dict) -> AIBoard:
    return AIBoard(columns=board["columns"], cards=list(board["cards"].values()))


def chat(client, message, history=()):
    return client.post("/api/chat", json={"message": message, "history": list(history)})


def test_reply_only_leaves_board_unchanged(monkeypatch, signed_in):
    before = signed_in.get("/api/board").json()
    fake_ai(monkeypatch, ChatResult(reply="You have 8 cards.", board=None))
    response = chat(signed_in, "How many cards?")
    assert response.status_code == 200
    assert response.json() == {"reply": "You have 8 cards.", "board": None}
    assert signed_in.get("/api/board").json() == before


def test_board_update_is_saved_and_returned(monkeypatch, signed_in):
    board = signed_in.get("/api/board").json()
    board["columns"][0]["cardIds"].remove("card-1")
    board["columns"][4]["cardIds"].append("card-1")
    fake_ai(monkeypatch, ChatResult(reply="Moved it.", board=ai_board(board)))

    response = chat(signed_in, "Move card-1 to Done")
    assert response.json() == {"reply": "Moved it.", "board": board}
    assert signed_in.get("/api/board").json() == board


def test_invalid_ai_board_is_not_saved(monkeypatch, signed_in):
    before = signed_in.get("/api/board").json()
    broken = json.loads(json.dumps(before))
    broken["columns"][0]["cardIds"].append("card-missing")
    fake_ai(monkeypatch, ChatResult(reply="Done.", board=ai_board(broken)))

    response = chat(signed_in, "Break it")
    assert response.json() == {"reply": "Done." + INVALID_BOARD_NOTE, "board": None}
    assert signed_in.get("/api/board").json() == before


def test_sends_board_history_and_settings(monkeypatch, signed_in):
    board = signed_in.get("/api/board").json()
    messages = fake_ai(monkeypatch, ChatResult(reply="ok", board=None))
    history = [
        {"role": "user", "content": "Hi"},
        {"role": "assistant", "content": "Hello!"},
    ]
    chat(signed_in, "What is in Review?", history)

    call = messages.calls[0]
    assert call["model"] == "claude-opus-5-5"
    assert call["output_config"] == {"effort": "medium"}
    assert call["output_format"] is ChatResult
    assert call["system"] == ai.SYSTEM_PROMPT
    assert call["messages"][:2] == history
    last = call["messages"][2]
    assert last["role"] == "user"
    assert last["content"].endswith("What is in Review?")
    sent_board = json.loads(last["content"].split("\n", 1)[1].rsplit("\n\n", 1)[0])
    assert sent_board == board


def test_refusal_returns_fixed_reply(monkeypatch, signed_in):
    fake_ai(monkeypatch, None, stop_reason="refusal")
    assert chat(signed_in, "anything").json() == {"reply": ai.REFUSAL_REPLY, "board": None}


def test_rejects_empty_message(signed_in):
    assert chat(signed_in, "").status_code == 422


@pytest.mark.parametrize(
    "body",
    [
        {"message": "x" * 4001, "history": []},
        {"message": "hi", "history": [{"role": "user", "content": "x" * 4001}]},
        {"message": "hi", "history": [{"role": "user", "content": "x"}, {"role": "assistant", "content": "y"}] * 11},
    ],
    ids=["long message", "long history message", "too many history turns"],
)
def test_rejects_oversized_chat(monkeypatch, signed_in, body):
    messages = fake_ai(monkeypatch, ChatResult(reply="ok", board=None))
    assert signed_in.post("/api/chat", json=body).status_code == 422
    assert messages.calls == []


def test_accepts_chat_at_the_limits(monkeypatch, signed_in):
    fake_ai(monkeypatch, ChatResult(reply="ok", board=None))
    history = [{"role": "user", "content": "x" * 4000}, {"role": "assistant", "content": "y"}] * 10
    assert chat(signed_in, "x" * 4000, history).status_code == 200


def test_oversized_ai_board_is_not_saved(monkeypatch, signed_in):
    before = signed_in.get("/api/board").json()
    big = json.loads(json.dumps(before))
    big["cards"]["card-1"]["details"] = "x" * 1001
    fake_ai(monkeypatch, ChatResult(reply="Done.", board=ai_board(big)))
    assert chat(signed_in, "Write a lot").json() == {"reply": "Done." + INVALID_BOARD_NOTE, "board": None}
    assert signed_in.get("/api/board").json() == before


def test_rejects_bad_history_role(signed_in):
    response = chat(signed_in, "hi", [{"role": "system", "content": "x"}])
    assert response.status_code == 422


def test_chat_requires_sign_in(client):
    assert chat(client, "hi").status_code == 401


def test_ai_board_converts_to_stored_board():
    board = db.default_board().model_dump()
    assert ai_board(board).to_board().model_dump() == board


@live
def test_live_answers_question(signed_in):
    response = chat(signed_in, "What is 2+2? Reply with just the number and do not change the board.")
    body = response.json()
    assert "4" in body["reply"]
    assert body["board"] is None


@live
def test_live_adds_card(signed_in):
    body = chat(signed_in, 'Add a card titled "Test AI" to the Backlog column.').json()
    board = body["board"]
    assert board is not None
    backlog = next(column for column in board["columns"] if column["id"] == "col-backlog")
    titles = [board["cards"][card_id]["title"] for card_id in backlog["cardIds"]]
    assert "Test AI" in titles
    assert len(board["cards"]) == 9
    assert signed_in.get("/api/board").json() == board


@live
def test_live_moves_card_with_history(signed_in):
    history = [
        {"role": "user", "content": "Which card is about roadmap themes?"},
        {"role": "assistant", "content": 'That is card-1, "Align roadmap themes", in Backlog.'},
    ]
    body = chat(signed_in, "Move that card to Done.", history).json()
    board = body["board"]
    done = next(column for column in board["columns"] if column["id"] == "col-done")
    assert "card-1" in done["cardIds"]
    assert all("card-1" not in column["cardIds"] for column in board["columns"] if column["id"] != "col-done")
    assert len(board["cards"]) == 8


def guest_client(client):
    client.post("/api/auth/login", json={"username": "guest", "password": "guest"})
    return client


def test_guest_chat_limit(monkeypatch, client):
    from app import chat as chat_module

    fake_ai(monkeypatch, ChatResult(reply="ok", board=None))
    monkeypatch.setattr(chat_module, "GUEST_CHAT_LIMIT", 2)
    guest = guest_client(client)
    assert chat(guest, "one").status_code == 200
    assert chat(guest, "two").status_code == 200
    response = chat(guest, "three")
    assert response.status_code == 429
    assert "2 AI messages" in response.json()["detail"]


def test_guest_daily_chat_limit(monkeypatch, client):
    from fastapi.testclient import TestClient

    from app import chat as chat_module
    from app.main import app

    fake_ai(monkeypatch, ChatResult(reply="ok", board=None))
    monkeypatch.setattr(chat_module, "GUEST_DAILY_CHAT_LIMIT", 1)
    assert chat(guest_client(client), "one").status_code == 200
    assert chat(guest_client(TestClient(app)), "two").status_code == 429


def test_owner_has_no_chat_limit(monkeypatch, signed_in):
    from app import chat as chat_module

    fake_ai(monkeypatch, ChatResult(reply="ok", board=None))
    monkeypatch.setattr(chat_module, "GUEST_CHAT_LIMIT", 0)
    assert chat(signed_in, "hi").status_code == 200


def guest_chat_count():
    with db.connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM guest_chats").fetchone()[0]


def test_rejected_guest_chat_is_not_counted(monkeypatch, client):
    from app import chat as chat_module

    fake_ai(monkeypatch, ChatResult(reply="ok", board=None))
    monkeypatch.setattr(chat_module, "GUEST_CHAT_LIMIT", 1)
    guest = guest_client(client)
    chat(guest, "one")
    assert chat(guest, "two").status_code == 429
    assert chat(guest, "three").status_code == 429
    assert guest_chat_count() == 1


def test_parallel_guest_chats_respect_the_limit(monkeypatch, client):
    import time
    from concurrent.futures import ThreadPoolExecutor

    from app import chat as chat_module

    messages = fake_ai(monkeypatch, ChatResult(reply="ok", board=None))
    original_parse = messages.parse
    monkeypatch.setattr(messages, "parse", lambda **kwargs: (time.sleep(0.2), original_parse(**kwargs))[1])
    monkeypatch.setattr(chat_module, "GUEST_CHAT_LIMIT", 2)
    guest = guest_client(client)
    with ThreadPoolExecutor(6) as pool:
        statuses = sorted(pool.map(lambda i: chat(guest, f"message {i}").status_code, range(6)))
    assert statuses == [200, 200, 429, 429, 429, 429]
    assert guest_chat_count() == 2


def test_ai_error_returns_503_and_does_not_use_a_guest_message(monkeypatch, client):
    import anthropic
    import httpx2

    def fail(**kwargs):
        raise anthropic.APIConnectionError(request=httpx2.Request("POST", "https://api.anthropic.com"))

    monkeypatch.setattr(ai, "get_client", lambda: SimpleNamespace(messages=SimpleNamespace(parse=fail)))
    response = chat(guest_client(client), "hi")
    assert response.status_code == 503
    assert response.json()["detail"] == AI_UNAVAILABLE
    assert guest_chat_count() == 0


def test_max_tokens_returns_too_long_reply(monkeypatch, signed_in):
    fake_ai(monkeypatch, None, stop_reason="max_tokens")
    assert chat(signed_in, "anything").json() == {"reply": ai.TOO_LONG_REPLY, "board": None}


@pytest.mark.parametrize(
    "change",
    [
        lambda board: board["columns"].pop(),
        lambda board: board["columns"].append({"id": "col-new", "title": "New", "cardIds": []}),
        lambda board: board["columns"].reverse(),
    ],
    ids=["removed column", "added column", "reordered columns"],
)
def test_ai_board_with_changed_columns_is_not_saved(monkeypatch, signed_in, change):
    before = signed_in.get("/api/board").json()
    changed = json.loads(json.dumps(before))
    change(changed)
    # Keep the board otherwise valid: drop cards whose column was removed.
    placed = {card_id for column in changed["columns"] for card_id in column["cardIds"]}
    changed["cards"] = {key: card for key, card in changed["cards"].items() if key in placed}
    fake_ai(monkeypatch, ChatResult(reply="Done.", board=ai_board(changed)))

    response = chat(signed_in, "Change the columns")
    assert response.json() == {"reply": "Done." + INVALID_BOARD_NOTE, "board": None}
    assert signed_in.get("/api/board").json() == before


def test_ai_may_rename_columns(monkeypatch, signed_in):
    board = signed_in.get("/api/board").json()
    board["columns"][0]["title"] = "Ideas"
    fake_ai(monkeypatch, ChatResult(reply="Renamed.", board=ai_board(board)))
    assert chat(signed_in, "Rename Backlog to Ideas").json()["board"] == board
