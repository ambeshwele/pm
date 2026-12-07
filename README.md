 # Project Management MVP

A Kanban board web app with AI chat. Sign in, manage cards across renamable columns with drag and drop, and ask an AI assistant to create, edit or move cards.

## Status

All 10 parts of [docs/PLAN.md](docs/PLAN.md) are built.

- `frontend/` - Next.js Kanban board with sign-in, card editing, saved state and an AI chat sidebar, built as a static export
- `backend/` - FastAPI: sign-in API, board API backed by SQLite, AI chat API, `/api/health`, and the frontend build at `/`
- `scripts/` - start/stop scripts for Mac, Linux and Windows

## Stack

- Frontend: Next.js (static export), React, Tailwind, dnd-kit
- Backend: Python FastAPI, managed with uv
- Database: SQLite, created on first start
- AI: Claude API (Anthropic Python SDK), model `claude-opus-5-5` at medium effort
- Packaging: single Docker container, run locally

## Setup

Create `.env` in the project root:

```
ANTHROPIC_API_KEY=your-key
```

Optional: `SESSION_SECRET` to keep sign-ins across restarts.

MVP sign-in credentials: `user` / `password`.

## Frontend development

```bash
cd frontend
npm install
npm run dev        # http://localhost:3000, /api proxied to the container on 8080
npm run test:unit  # Vitest
npm run test:e2e   # Playwright against the running container (./scripts/start.sh first)
```

## Backend development

```bash
cd backend
uv sync
uv run pytest
```

## Running the app

Requires Docker.

```bash
./scripts/start.sh   # Mac/Linux (scripts\start.ps1 on Windows)
./scripts/stop.sh    # Mac/Linux (scripts\stop.ps1 on Windows)
```

The app is served at http://localhost:8080. The start script builds the image and runs the container with `.env` loaded and the database stored in a Docker volume, so the board survives restarts.

## Project layout

```
frontend/            Next.js app, built as a static export
backend/
  pyproject.toml     uv project
  app/
    main.py          FastAPI app, mounts /api routers and the static site at /
    auth.py          login, logout, current-user dependency
    board.py         board read/write routes
    chat.py          AI chat route
    ai.py            Claude API client, prompt and structured output model
    db.py            SQLite connection and table creation
    models.py        Pydantic models (Board, Column, Card, chat request/response)
  tests/             pytest tests
scripts/             start/stop scripts
Dockerfile
docs/                plan and design documents
```

## Implementation

### Docker

Multi-stage `Dockerfile`:

1. Node stage runs `npm ci && npm run build` in `frontend/`. `next.config.ts` sets `output: "export"`, so the build is plain HTML/JS/CSS in `frontend/out/`.
2. Python stage installs dependencies with `uv sync --frozen`, copies `backend/` and the `frontend/out/` build into `backend/static/`, and runs `uv run uvicorn app.main:app --host 0.0.0.0 --port 8000`.

### Serving

FastAPI registers the `/api` routers first, then mounts `backend/static/` at `/` with `StaticFiles(html=True)`. During frontend development, `npm run dev` can proxy `/api` to the backend on port 8080.

### Database

SQLite file at `DATABASE_PATH` (default `data/app.db`), created on startup if missing. Each user's board is stored as one JSON document. See [docs/DATABASE.md](docs/DATABASE.md) and [docs/schema.json](docs/schema.json).

### Authentication

- `POST /api/auth/login` checks the credentials against the hardcoded `user` / `password`.
- On success the backend stores the username in a signed, HTTP-only session cookie (Starlette `SessionMiddleware`, signed with `SESSION_SECRET`).
- A `current_user` dependency reads the cookie and returns `401` when it is missing. Every board and chat route depends on it.
- The frontend calls `GET /api/auth/me` on load and shows the login form on `401`.

### Board persistence

- The frontend loads the board with `GET /api/board` and keeps it in React state as `BoardData`.
- After each change (move, edit, add, delete, rename column) the frontend sends the full board with `PUT /api/board`.
- The backend validates the body against the `Board` Pydantic model and replaces the stored JSON.

### AI chat

`POST /api/chat` takes the user's message and the conversation history. `ai.py` calls Claude:

```python
response = client.messages.parse(
    model="claude-opus-5-5",
    max_tokens=16000,
    output_config={"effort": "medium"},
    system=SYSTEM_PROMPT,
    messages=[*history, {"role": "user", "content": f"Board:\n{board_json}\n\n{message}"}],
    output_format=ChatResult,
)
```

- `SYSTEM_PROMPT` explains the board format and tells Claude it can create, edit, move or delete cards and rename columns.
- `ChatResult` is a Pydantic model with `reply: str` and `board: AIBoard | None`. `AIBoard` lists cards as an array (structured outputs do not allow maps); the backend converts it to `Board` and validates it. An invalid board is not saved and the reply says so.
- When `response.parsed_output.board` is set, the backend saves it and returns it; the chat sidebar passes it to the board, which replaces its state so the UI refreshes.
- If `stop_reason` is `"refusal"`, the route returns the refusal as the reply with no board change.
- The client reads `ANTHROPIC_API_KEY` from the environment.
- Conversation history is kept in the frontend only and sent with each request; it is not stored in the database.

## API

All routes are under `/api` and use JSON. Routes other than `/api/health` and `/api/auth/login` require a signed-in session and return `401` otherwise.

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/health` | - | `{"status": "ok"}` |
| POST | `/api/auth/login` | `{"username", "password"}` | `200` and session cookie, or `401` |
| POST | `/api/auth/logout` | - | `200`, clears the session cookie |
| GET | `/api/auth/me` | - | `{"username"}` |
| GET | `/api/board` | - | Board |
| PUT | `/api/board` | Board | Saved board |
| POST | `/api/chat` | `{"message", "history"}` | `{"reply", "board"}` |

Board (same shape as `BoardData` in `frontend/src/lib/kanban.ts`):

```json
{
  "columns": [
    { "id": "col-backlog", "title": "Backlog", "cardIds": ["card-1"] }
  ],
  "cards": {
    "card-1": { "id": "card-1", "title": "Align roadmap themes", "details": "Draft quarterly themes." }
  }
}
```

Chat:

- `history` is a list of prior turns: `[{"role": "user" | "assistant", "content": "..."}]`
- `reply` is the assistant's text answer
- `board` is the updated board when the AI changed it, otherwise `null`

Example:

```bash
curl -c jar -X POST localhost:8080/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username": "user", "password": "password"}'
curl -b jar localhost:8080/api/board
curl -b jar -X POST localhost:8080/api/chat -H 'Content-Type: application/json' \
  -d '{"message": "Move card-1 to Done", "history": []}'
```

## Testing

- Backend: `cd backend && uv run pytest`. Tests use a temporary SQLite file and FastAPI's `TestClient`; AI tests mock the Claude client; three live tests run only when `ANTHROPIC_API_KEY` is set (`uv run --env-file ../.env pytest`).
- Frontend: Vitest unit tests and Playwright end-to-end tests (see Frontend development). The Playwright chat tests mock `/api/chat`, so they need no key.

## Environment variables

| Name | Required | Default | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Yes | - | Claude API key |
| `SESSION_SECRET` | No | random per process | Signs the session cookie |
| `DATABASE_PATH` | No | `data/app.db` | SQLite file location |

## Docs

- [AGENTS.md](AGENTS.md) - requirements, technical decisions, coding standards
- [docs/PLAN.md](docs/PLAN.md) - implementation plan
- [docs/DATABASE.md](docs/DATABASE.md), [docs/schema.json](docs/schema.json) - database design and board JSON schema
