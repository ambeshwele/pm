# Implementation Plan

Each part lists substeps as a checklist, the tests to write, and the success criteria. Work one part at a time; check items off as they are done. Parts 1 and 5 need explicit user sign-off before continuing.

Target design (API, schema, env vars) is described in the root README. If this plan and the README disagree, update the README to match what is built.

## Key decisions

- One container: FastAPI serves `/api/*` and the static Next.js export at `/`.
- Backend layout: `backend/pyproject.toml` (uv), `backend/app/` (code), `backend/tests/` (pytest).
- Board stored as one JSON document per user in SQLite (same shape as frontend `BoardData`). Simple, matches the frontend, and gives the AI the whole board in one piece.
- Auth: hardcoded `user` / `password`, signed HTTP-only session cookie (Starlette `SessionMiddleware`). Secret from `SESSION_SECRET`, falling back to a random value per process (logins reset on restart; fine for the MVP).
- Frontend saves the whole board with `PUT /api/board` after each change.
- AI: Anthropic Python SDK, `client.messages.parse(model="claude-opus-5-5", output_config={"effort": "medium"}, output_format=ChatResult, ...)`. Conversation history kept in the frontend only.
- Host port 8080 (container listens on 8000; host 8000 is taken by another local app). Container name `pm`, image `pm`, Docker volume `pm-data` mounted at `/app/data` for the SQLite file.

---

## Part 1: Plan

- [x] Enrich this document with substeps, tests and success criteria for every part
- [x] Create `frontend/AGENTS.md` describing the existing frontend code
- [x] Create root `CLAUDE.md`
- [x] User reviews and approves this plan

- [x] Success: user approves the plan.

---

## Part 2: Scaffolding

Docker, FastAPI hello world, start/stop scripts.

- [x] `backend/pyproject.toml` via `uv init`; add `fastapi`, `uvicorn[standard]`; dev deps `pytest`, `httpx2`; commit `uv.lock`
- [x] `backend/app/main.py`: `GET /api/health` -> `{"status": "ok"}`; mount `backend/static/` at `/` with `StaticFiles(html=True)` after the API routes
- [x] Placeholder `backend/static/index.html`: "Hello world" page that fetches `/api/health` and shows the result
- [x] `Dockerfile` at repo root (single Python stage for now): uv image, `uv sync --frozen --no-dev`, copy `backend/`, run `uv run uvicorn app.main:app --host 0.0.0.0 --port 8000`
- [x] `.dockerignore` (node_modules, .next, out, .venv, data, .git, .env)
- [x] `scripts/start.sh` (Mac/Linux): `docker build -t pm .`, remove any old `pm` container, `docker run -d --name pm -p 8080:8000 --env-file .env -v pm-data:/app/data pm`
- [x] `scripts/stop.sh`: `docker rm -f pm`
- [x] `scripts/start.ps1`, `scripts/stop.ps1` (Windows) with the same commands
- [x] `backend/tests/test_health.py`
- [x] Update `backend/AGENTS.md`, `scripts/AGENTS.md`, README

Tests:
- [x] pytest: `GET /api/health` returns 200 `{"status": "ok"}`; `GET /` returns the HTML page
- [x] Manual: `./scripts/start.sh`, open http://localhost:8080, page shows "ok" from the API; `curl localhost:8080/api/health`; `./scripts/stop.sh` removes the container

- [x] Success: `uv run pytest` passes; container starts with the script, page and API both respond on port 8080; stop script cleans up.

---

## Part 3: Add in Frontend

Statically build the frontend and serve it from FastAPI.

- [x] `frontend/next.config.ts`: `output: "export"`; confirm `npm run build` writes `frontend/out/`
- [x] Dockerfile becomes multi-stage: Node stage (`npm ci && npm run build`), Python stage copies `frontend/out/` to `backend/static/`
- [x] Remove the Part 2 placeholder `index.html`; add `backend/static/` to `.gitignore`
- [x] Playwright config: add a way to run e2e against the container (`PLAYWRIGHT_BASE_URL=http://localhost:8080`, skip the dev `webServer` when set); dev server for e2e moved to port 3100 (3000 is used by another local app)
- [x] Extend unit tests: `moveCard` edge cases (unknown ids, same position, move into empty column); board header pills follow column renames
- [x] Update README and `frontend/AGENTS.md`

Tests:
- [x] `npm run test:unit` passes
- [x] `npm run test:e2e` passes against dev server and against the container on port 8080
- [x] pytest: `/` returns HTML containing "Kanban Studio"

- [x] Success: `./scripts/start.sh` then http://localhost:8080 shows the demo Kanban board, drag and drop works.

---

## Part 4: Fake sign-in

- [x] Backend: add `itsdangerous` (for `SessionMiddleware`); `app/auth.py` with `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, and a `current_user` dependency returning 401 when not signed in
- [x] Frontend: `src/lib/api.ts` (fetch helpers, `credentials: "same-origin"`)
- [x] `LoginForm` component (username, password, purple submit button, error message on 401)
- [x] `page.tsx`: on load call `/api/auth/me`; show `LoginForm` on 401, otherwise the board; header shows a Log out button
- [x] Dev setup: Next dev rewrites `/api/*` to `http://localhost:8080` (dev only; static export ignores rewrites) so `npm run dev` works with the backend running
- [x] Playwright defaults to the container on 8080 (no dev server), since every page now needs the backend
- [x] Update README, AGENTS files

Tests:
- [x] pytest: login success sets cookie; wrong password 401; `/api/auth/me` 401 without cookie, 200 with; logout clears session
- [x] Vitest: login form submits credentials, shows error on 401, shows board on success, logout returns to login (fetch mocked)
- [x] Playwright: visit `/` -> login form; wrong password shows error; correct login shows board; reload keeps you signed in; log out returns to login

- [x] Success: board only visible after signing in with `user` / `password`; logout works; all tests pass.

---

## Part 5: Database modeling

- [x] `docs/schema.json`: JSON Schema for the stored board document (columns, cards)
- [x] `docs/DATABASE.md`: tables (`users`, `boards`), why board-as-JSON, how the default board is seeded, how multiple users and (later) multiple boards are supported, DB file location (`DATABASE_PATH`, default `data/app.db`)
- [x] User reviews and signs off

- [x] Success: user approves the schema and approach.

---

## Part 6: Backend board API

- [x] `app/models.py`: Pydantic `Card`, `Column`, `Board`; a validator ensures every `cardIds` entry exists in `cards` and every card is in exactly one column
- [x] `app/db.py`: sqlite3 connection to `DATABASE_PATH`; create parent dir, file and tables on startup if missing; insert `user` if missing
- [x] `app/board.py`: `GET /api/board` (creates the default board for the user on first read), `PUT /api/board` (validates and replaces)
- [x] Default board = the frontend's `initialData` (5 columns, 8 cards), stored in `app/default_board.json`
- [x] Update README, `backend/AGENTS.md`

Tests (pytest, temp `DATABASE_PATH` per test):
- [x] DB and tables created when the file does not exist
- [x] `GET /api/board` returns the default board for a new user
- [x] `PUT` then `GET` round-trips; data persists across a new app instance on the same file
- [x] `PUT` with invalid board (unknown card id, card in two columns, missing fields) -> 422
- [x] Both routes 401 when not signed in
- [x] Boards are per user (insert a second user directly, check isolation)

- [x] Success: all backend tests pass; board persists in SQLite.

---

## Part 7: Frontend + Backend

- [x] `KanbanBoard` loads the board from `GET /api/board` (loading state until loaded) instead of `initialData`
- [x] After each change (move, rename, add, delete, edit) save with `PUT /api/board`
- [x] Column rename saves on blur / Enter rather than on every keystroke
- [x] Add card editing (requirement: cards can be edited): Edit button on a card opens inline title/details form, Save / Cancel
- [x] Move `initialData` out of the frontend runtime path (now `src/test/initialData.ts`)
- [x] Playwright runs serially (`workers: 1`) and resets the stored board to `backend/app/default_board.json` before each board test
- [x] Update README, `frontend/AGENTS.md`

Tests:
- [x] Vitest (fetch mocked): board renders from API data; each action sends `PUT` with the expected board; edit card flow
- [x] Playwright against the container: add, edit, move, delete card and rename column, then reload -> changes persist; stop and restart container -> changes persist (volume; checked with curl after the e2e run)

- [x] Success: the board is fully persistent across reloads and container restarts.

---

## Part 8: AI connectivity

- [x] Add `anthropic` dependency
- [x] `app/ai.py`: `Anthropic()` client (reads `ANTHROPIC_API_KEY`); `ask(prompt)` helper using `claude-opus-5-5`, `output_config={"effort": "medium"}`
- [x] Temporary `POST /api/ai/test` route (signed in) that asks "What is 2+2?" and returns the text
- [x] Refusal handling: on `stop_reason == "refusal"` with no text, return a fixed refusal reply (no fallbacks, keep simple)

Tests:
- [x] pytest unit: client mocked, route returns the model text
- [x] pytest live (skipped unless `ANTHROPIC_API_KEY` set; run with `uv run --env-file ../.env pytest`): answer contains "4"
- [x] Manual: `curl` the route in the running container

- [x] Success: live test passes inside and outside the container.

---

## Part 9: AI with board context and structured outputs

- [x] `POST /api/chat` body `{"message", "history": [{"role", "content"}]}`, response `{"reply", "board"}`
- [x] Structured output model `ChatResult`: `reply: str`, `board: AIBoard | None`. `AIBoard` uses a list of cards (not a dict) so the schema works with structured outputs; convert to `Board` and validate before saving
- [x] System prompt: board format, what the AI may do (create, edit, move, delete cards, rename columns), keep existing ids, new card ids must be unique, return `board` only when changing it
- [x] User turn content = current board JSON + user message; prior history prepended
- [x] If `board` returned and valid: save and return it; if invalid: return reply plus a note that the change was not applied, with `board: null`
- [x] Refusal: return the refusal text as `reply`, no board change
- [x] Remove the Part 8 test route and `ai.ask`
- [x] Update README, `backend/AGENTS.md`

Tests:
- [x] pytest (client mocked): reply-only response leaves board unchanged; board update is saved and returned; invalid AI board is not saved; history and board JSON are passed to the client; 401 when signed out
- [x] pytest live (skipped without key): "Add a card called Test AI to Backlog" -> returned board contains the card in Backlog; "Move card-1 to Done" -> card-1 in Done

- [x] Success: chat endpoint answers questions and reliably applies board changes.

---

## Part 10: AI chat sidebar

- [x] `ChatSidebar` component: collapsible right sidebar, message list (user / assistant bubbles), input + purple Send button, loading indicator, error message on failure
- [x] History kept in component state and sent with each request
- [x] When the response includes `board`, replace board state so the UI updates immediately
- [x] Layout: board and sidebar side by side on wide screens; sidebar toggle on narrow screens
- [x] Follow the color scheme (yellow accents, blue links, purple submit, navy headings, gray labels)
- [x] Update README, `frontend/AGENTS.md`

Tests:
- [x] Vitest (fetch mocked): sends message with history; renders reply; board updates when response has `board`; shows error on failure; Send disabled while waiting
- [x] Playwright against the container with a mocked `/api/chat` route (`page.route`): chat updates the board without reload
- [x] Manual with real key: ask the AI to add, edit and move cards; board refreshes

- [x] Success: user can chat with the AI and see it change the board live; all tests pass.
