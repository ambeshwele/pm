import json
import os
import secrets
import urllib.parse
import urllib.request

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app import db

TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
TURNSTILE_ACTION = "login"
GUEST_MAX_AGE_DAYS = 7


# The owner's credentials. Locally they default to user / password; the VPS
# deployment requires APP_USERNAME and APP_PASSWORD in .env (see docs/DEPLOY.md).
def username() -> str:
    return os.environ.get("APP_USERNAME", "user")


def password() -> str:
    return os.environ.get("APP_PASSWORD", "password")


# Public guest login, shown on the sign-in page. Each guest sign-in gets its own board.
def guest_username() -> str:
    return os.environ.get("GUEST_USERNAME", "guest")


def guest_password() -> str:
    return os.environ.get("GUEST_PASSWORD", "guest")


router = APIRouter(prefix="/api/auth")


class LoginRequest(BaseModel):
    username: str
    password: str
    turnstileToken: str = ""


def current_user(request: Request) -> str:
    username = request.session.get("username")
    # The session can outlive its account: guests are deleted after GUEST_MAX_AGE_DAYS,
    # and the owner's username can change in .env.
    if not username or db.get_user_id(username) is None:
        request.session.clear()
        raise HTTPException(status_code=401, detail="Not signed in")
    return username


def matches(given: str, expected: str) -> bool:
    return secrets.compare_digest(given.encode(), expected.encode())


def turnstile_hostnames() -> set[str]:
    """Frontend hostnames a token may come from, e.g. pm.a4gtm.com (TURNSTILE_HOSTNAMES, comma-separated)."""
    return {name.strip() for name in os.environ.get("TURNSTILE_HOSTNAMES", "").split(",") if name.strip()}


def passes_turnstile(token: str, remote_ip: str | None) -> bool:
    """Check a Cloudflare Turnstile token: success, the login action and an allowed hostname.

    Captcha is off when TURNSTILE_SECRET_KEY is unset. Any error fails closed.
    """
    secret = os.environ.get("TURNSTILE_SECRET_KEY")
    if not secret:
        return True
    hostnames = turnstile_hostnames()
    if not token or len(token) > 2048 or not hostnames:
        return False
    form = {"secret": secret, "response": token}
    if remote_ip:
        form["remoteip"] = remote_ip
    data = urllib.parse.urlencode(form).encode()
    try:
        with urllib.request.urlopen(TURNSTILE_VERIFY_URL, data=data, timeout=10) as response:
            result = json.load(response)
    except (OSError, ValueError):
        return False
    return (
        result.get("success") is True
        and result.get("action") == TURNSTILE_ACTION
        and result.get("hostname") in hostnames
    )


@router.get("/config")
def config():
    return {
        "guestUsername": guest_username(),
        "guestPassword": guest_password(),
        "turnstileSiteKey": os.environ.get("TURNSTILE_SITE_KEY", ""),
    }


@router.post("/login")
def login(body: LoginRequest, request: Request):
    remote_ip = request.headers.get("cf-connecting-ip") or request.headers.get("x-real-ip") or (request.client and request.client.host)
    if not passes_turnstile(body.turnstileToken, remote_ip):
        raise HTTPException(status_code=400, detail="Captcha check failed, please try again")
    if matches(body.username, username()) and matches(body.password, password()):
        request.session.clear()
        request.session["username"] = body.username
        return {"username": body.username}
    if matches(body.username, guest_username()) and matches(body.password, guest_password()):
        db.delete_old_guests(GUEST_MAX_AGE_DAYS)
        name = db.GUEST_PREFIX + secrets.token_hex(4)
        db.create_user(name)
        request.session.clear()
        request.session["username"] = name
        return {"username": name}
    raise HTTPException(status_code=401, detail="Invalid username or password")


@router.post("/logout")
def logout(request: Request):
    request.session.clear()
    return {"status": "ok"}


@router.get("/me")
def me(username: str = Depends(current_user)):
    return {"username": username}
