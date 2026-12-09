# Backend

FastAPI app managed with uv (Python 3.13). Runs in Docker via `scripts/start.sh`.

## Layout

- `pyproject.toml`, `uv.lock` - dependencies (`fastapi`, `uvicorn[standard]`, `itsdangerous`, `anthropic`; dev: `pytest`, `httpx2` for `TestClient`)
- `app/main.py` - FastAPI app. `SessionMiddleware` signs the session cookie with `SESSION_SECRET` (random per process if unset); `COOKIE_SECURE=true` makes it HTTPS-only (set by `docker-compose.yml`). API routes under `/api`, registered before the static mount. `StaticFiles(html=True)` serves `static/` at `/`
- `app/auth.py` - owner login from `APP_USERNAME` / `APP_PASSWORD` (defaults `user` / `password`, compared with `secrets.compare_digest`); guest login from `GUEST_USERNAME` / `GUEST_PASSWORD` (default `guest` / `guest`) creates a new `guest-<hex>` user per sign-in and first deletes guests older than 7 days; Cloudflare Turnstile check (`TURNSTILE_SECRET_KEY`, off when unset; siteverify via urllib, without `remoteip`, must return success, action `login` and a hostname from `TURNSTILE_HOSTNAMES`; any error fails closed); `/config` for the sign-in page; logout, `/me`, and the `current_user` dependency (401 when not signed in, or when the session's account no longer exists, e.g. a purged guest; the session is then cleared); protected routes use `Depends(current_user)`
- `app/models.py` - Pydantic `Card`, `Column`, `Board`; `Board` validator checks card references; size limits (`MAX_*`: 10 columns, 100 cards, titles 1-200 chars, details 1000, chat message 4000, history 20 turns) keep requests to the paid model bounded (see docs/DATABASE.md)
- `app/db.py` - sqlite3 at `DATABASE_PATH` (default `data/app.db`, relative to the working dir); `init_db` creates dir, tables and users; `get_board` seeds the default board on first read; `save_board` upserts; `create_user`, `delete_old_guests`, and the `guest_chats` table for guest accounts (`reserve_guest_chat` records a chat and counts in one `BEGIN IMMEDIATE` transaction, `delete_guest_chat` undoes it)
- `app/default_board.json` - default board, same data as the frontend `initialData`
- `app/board.py` - board routes, require sign-in
- `app/ai.py` - Claude client (`claude-opus-5-5`, `output_config={"effort": "medium"}`), created on first use from `ANTHROPIC_API_KEY`. `chat(board, message, history)` calls `messages.parse` with `SYSTEM_PROMPT` and structured output `ChatResult`; the user turn is the board JSON plus the message. Refusal returns a fixed reply; `max_tokens` returns `TOO_LONG_REPLY`; API errors propagate
- `app/chat.py` - chat route: reserves a guest chat atomically against the limits (`GUEST_CHAT_LIMIT` 10 per guest, `GUEST_DAILY_CHAT_LIMIT` 200 per day for all guests, 429 past them; rejected chats are not counted), runs `ai.chat` (Anthropic `APIError` -> 503 and the guest chat is given back), converts and validates the AI board, rejects it if its column ids or order differ from the stored board (columns are fixed), saves it if valid
- `app/models.py` also holds `ChatRequest`, `ChatResponse` and the AI output models (`ChatResult`, `AIBoard` with cards as a list, since structured outputs do not allow dict-shaped objects)
- `static/` - site served at `/`: the Next.js static export (`frontend/out/`). Gitignored; the Dockerfile copies it in. Mounted with `check_dir=False` so the app starts without it
- `tests/` - pytest with FastAPI `TestClient`. `conftest.py` points `DATABASE_PATH` at a temp file for every test; `client` fixture runs the app lifespan (creates the DB); `signed_in` logs in

## Routes

- `GET /api/health` -> `{"status": "ok"}`
- `GET /api/auth/config` -> `{guestUsername, guestPassword, turnstileSiteKey}`
- `POST /api/auth/login` `{username, password, turnstileToken?}` -> `{username}` and session cookie; 400 captcha failed, 401 wrong credentials
- `POST /api/auth/logout` -> clears the session
- `GET /api/auth/me` -> `{username}` or 401
- `GET /api/board` -> board JSON (default board on first read)
- `PUT /api/board` board JSON -> saved board, or 422 if invalid
- `POST /api/chat` `{message, history: [{role: user|assistant, content}]}` -> `{reply, board}`; `board` is the saved updated board, or null when unchanged or invalid. History lives in the frontend

## Commands

```bash
cd backend
uv sync
uv run pytest   # root-page test skipped unless static/ exists; live AI test skipped without a key
uv run --env-file ../.env pytest   # include the live AI tests (2+2, add card, move card with history)
uv run uvicorn app.main:app --reload --port 8080
```

To serve the real frontend locally: `cd frontend && npm run build && rm -rf ../backend/static && cp -r out ../backend/static`.
