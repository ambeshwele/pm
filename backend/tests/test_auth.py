from fastapi.testclient import TestClient

from app.main import app


def login(client, password="password"):
    return client.post("/api/auth/login", json={"username": "user", "password": password})


def test_login_success_sets_session():
    client = TestClient(app)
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
