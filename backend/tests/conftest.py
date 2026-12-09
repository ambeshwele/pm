import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(autouse=True)
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "db" / "app.db"
    monkeypatch.setenv("DATABASE_PATH", str(path))
    return path


@pytest.fixture(autouse=True)
def isolated_env(monkeypatch):
    # `uv run --env-file ../.env pytest` loads the real .env; keep its login and captcha settings out of tests.
    for name in ("APP_USERNAME", "APP_PASSWORD", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "TURNSTILE_HOSTNAMES"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def client():
    with TestClient(app) as client:
        yield client


@pytest.fixture
def signed_in(client):
    client.post("/api/auth/login", json={"username": "user", "password": "password"})
    return client
