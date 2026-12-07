import pytest
from fastapi.testclient import TestClient

from app.main import STATIC_DIR, app

client = TestClient(app)


def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.skipif(
    not (STATIC_DIR / "index.html").exists(),
    reason="frontend build not copied to backend/static",
)
def test_root_serves_frontend():
    response = client.get("/")
    assert response.status_code == 200
    assert "Kanban Studio" in response.text
