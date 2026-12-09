import pytest
from fastapi.testclient import TestClient

from app.main import app


def login(client, password="password"):
    return client.post("/api/auth/login", json={"username": "user", "password": password})


def test_login_success_sets_session(client):
    response = login(client)
    assert response.status_code == 200
    assert response.json() == {"username": "user"}
    assert "session" in response.cookies
    assert client.get("/api/auth/me").json() == {"username": "user"}


def test_login_wrong_password():
    client = TestClient(app)
    assert login(client, password="wrong").status_code == 401
    assert client.get("/api/auth/me").status_code == 401


def test_login_wrong_username():
    client = TestClient(app)
    response = client.post("/api/auth/login", json={"username": "admin", "password": "password"})
    assert response.status_code == 401


def test_login_missing_fields():
    client = TestClient(app)
    assert client.post("/api/auth/login", json={"username": "user"}).status_code == 422


def test_me_requires_session():
    assert TestClient(app).get("/api/auth/me").status_code == 401


def test_logout_clears_session():
    client = TestClient(app)
    login(client)
    assert client.post("/api/auth/logout").status_code == 200
    assert client.get("/api/auth/me").status_code == 401


def test_credentials_from_environment(monkeypatch):
    monkeypatch.setenv("APP_USERNAME", "alex")
    monkeypatch.setenv("APP_PASSWORD", "s3cret-pass")
    with TestClient(app) as client:
        assert login(client).status_code == 401
        response = client.post("/api/auth/login", json={"username": "alex", "password": "s3cret-pass"})
        assert response.status_code == 200
        assert client.get("/api/auth/me").json() == {"username": "alex"}
        assert client.get("/api/board").status_code == 200


def test_session_cookie_secure_flag(monkeypatch):
    import importlib

    import app.main

    monkeypatch.setenv("COOKIE_SECURE", "true")
    secure_app = importlib.reload(app.main).app
    try:
        response = login(TestClient(secure_app))
        assert response.status_code == 200
        assert "secure" in response.headers["set-cookie"].lower()
    finally:
        monkeypatch.delenv("COOKIE_SECURE")
        importlib.reload(app.main)


def test_session_cookie_not_secure_by_default():
    response = login(TestClient(app))
    assert "secure" not in response.headers["set-cookie"].lower()


def guest_login(client):
    return client.post("/api/auth/login", json={"username": "guest", "password": "guest"})


def test_config_shows_guest_login_and_site_key(monkeypatch):
    monkeypatch.setenv("TURNSTILE_SITE_KEY", "site-key")
    assert TestClient(app).get("/api/auth/config").json() == {
        "guestUsername": "guest",
        "guestPassword": "guest",
        "turnstileSiteKey": "site-key",
    }


def test_each_guest_login_gets_its_own_board(client):
    first = guest_login(client).json()["username"]
    assert first.startswith("guest-")
    board = client.get("/api/board").json()
    board["columns"][0]["title"] = "Changed by first guest"
    client.put("/api/board", json=board)

    second_client = TestClient(app)
    second = guest_login(second_client).json()["username"]
    assert second != first
    assert second_client.get("/api/auth/me").json() == {"username": second}
    assert second_client.get("/api/board").json()["columns"][0]["title"] == "Backlog"


def test_old_guests_are_deleted(client):
    from app import db

    guest_login(client)
    client.get("/api/board")
    with db.connect() as conn:
        conn.execute("UPDATE users SET created_at = datetime('now', '-8 days') WHERE username LIKE 'guest-%'")
    guest_login(TestClient(app))
    with db.connect() as conn:
        guests = conn.execute("SELECT COUNT(*) FROM users WHERE username LIKE 'guest-%'").fetchone()[0]
        boards = conn.execute("SELECT COUNT(*) FROM boards").fetchone()[0]
    assert (guests, boards) == (1, 0)


def test_session_of_deleted_guest_is_signed_out(client):
    from app import db

    guest_login(client)
    client.get("/api/board")
    with db.connect() as conn:
        conn.execute("UPDATE users SET created_at = datetime('now', '-8 days') WHERE username LIKE 'guest-%'")
    guest_login(TestClient(app))  # purges the old guest
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/board").status_code == 401
    assert client.post("/api/chat", json={"message": "hi"}).status_code == 401
    assert "session" not in client.cookies


def test_session_without_account_is_signed_out(client):
    from app import db

    login(client)
    with db.connect() as conn:
        conn.execute("DELETE FROM users WHERE username = 'user'")
    assert client.get("/api/board").status_code == 401


def fake_siteverify(monkeypatch, result):
    import io
    import json

    from app import auth

    sent = []

    def fake_urlopen(url, data, timeout):
        sent.append(data)
        if isinstance(result, Exception):
            raise result
        return io.BytesIO(json.dumps(result).encode())

    monkeypatch.setattr(auth.urllib.request, "urlopen", fake_urlopen)
    return sent


@pytest.fixture
def turnstile_on(monkeypatch):
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "secret")
    monkeypatch.setenv("TURNSTILE_HOSTNAMES", "pm.a4gtm.com")


GOOD_RESULT = {"success": True, "action": "login", "hostname": "pm.a4gtm.com"}


def test_captcha_required_when_configured(monkeypatch, turnstile_on, client):
    sent = fake_siteverify(monkeypatch, GOOD_RESULT)
    assert login(client).status_code == 400
    assert sent == []
    good = {"username": "user", "password": "password", "turnstileToken": "token"}
    assert client.post("/api/auth/login", json=good).status_code == 200
    assert b"response=token" in sent[0] and b"secret=secret" in sent[0]


@pytest.mark.parametrize(
    "result",
    [
        {"success": False, "action": "login", "hostname": "pm.a4gtm.com"},
        {"success": True, "action": "signup", "hostname": "pm.a4gtm.com"},
        {"success": True, "action": "login", "hostname": "evil.example"},
        OSError("network down"),
    ],
)
def test_captcha_rejects_bad_results(monkeypatch, turnstile_on, client, result):
    fake_siteverify(monkeypatch, result)
    body = {"username": "user", "password": "password", "turnstileToken": "token"}
    assert client.post("/api/auth/login", json=body).status_code == 400


def test_captcha_fails_closed_without_hostnames(monkeypatch, turnstile_on, client):
    monkeypatch.delenv("TURNSTILE_HOSTNAMES")
    fake_siteverify(monkeypatch, GOOD_RESULT)
    body = {"username": "user", "password": "password", "turnstileToken": "token"}
    assert client.post("/api/auth/login", json=body).status_code == 400


def test_turnstile_off_without_secret():
    from app import auth

    assert auth.passes_turnstile("", None) is True


def test_turnstile_rejects_missing_token(monkeypatch):
    from app import auth

    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "secret")
    assert auth.passes_turnstile("", None) is False
