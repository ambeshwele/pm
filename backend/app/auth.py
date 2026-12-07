import os
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel


# The single user's credentials. Locally they default to user / password; the VPS
# deployment requires APP_USERNAME and APP_PASSWORD in .env (see docs/DEPLOY.md).
def username() -> str:
    return os.environ.get("APP_USERNAME", "user")


def password() -> str:
    return os.environ.get("APP_PASSWORD", "password")

router = APIRouter(prefix="/api/auth")


class LoginRequest(BaseModel):
    username: str
    password: str


def current_user(request: Request) -> str:
    username = request.session.get("username")
    if not username:
        raise HTTPException(status_code=401, detail="Not signed in")
    return username


@router.post("/login")
def login(body: LoginRequest, request: Request):
    valid_username = secrets.compare_digest(body.username.encode(), username().encode())
    valid_password = secrets.compare_digest(body.password.encode(), password().encode())
    if not (valid_username and valid_password):
        raise HTTPException(status_code=401, detail="Invalid username or password")
    request.session["username"] = body.username
    return {"username": body.username}


@router.post("/logout")
def logout(request: Request):
    request.session.clear()
    return {"status": "ok"}


@router.get("/me")
def me(username: str = Depends(current_user)):
    return {"username": username}
