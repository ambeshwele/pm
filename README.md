# Kanban Studio - Project Management MVP

A single-board Kanban web app with a built-in AI assistant. Sign in, organise cards across five renamable columns with drag and drop, edit cards inline, and ask Claude in a chat sidebar to add, edit, move or delete cards for you. Every change is saved to SQLite, and the whole app runs locally in one Docker container.

![Next.js](https://img.shields.io/badge/frontend-Next.js%2016-black) ![FastAPI](https://img.shields.io/badge/backend-FastAPI-009688) ![Claude](https://img.shields.io/badge/AI-Claude%20API-d97757) ![SQLite](https://img.shields.io/badge/db-SQLite-003b57) ![Docker](https://img.shields.io/badge/runs%20in-Docker-2496ed)

![Kanban Studio: the AI chat sidebar has just added a "Write release notes" card to Backlog and moved "Prototype analytics view" to In Progress](docs/images/screenshot.png)

*The AI assistant adding a card and moving another in one request. The board updates as soon as the reply arrives.*

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Using the app](#using-the-app)
- [Architecture](#architecture)
- [How the AI assistant works](#how-the-ai-assistant-works)
- [API reference](#api-reference)
- [Data model and database](#data-model-and-database)
- [Project structure](#project-structure)
- [Development](#development)
- [Testing](#testing)
- [Deploying to a server](#deploying-to-a-server)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)
- [Limitations and next steps](#limitations-and-next-steps)
- [Further documentation](#further-documentation)

## Features

- **Sign-in**: a login screen guards the board. The session is kept in a signed, HTTP-only cookie, so you stay signed in across page reloads. The top bar shows who is signed in.
- **Guest login**: anyone can try it with `guest` / `guest` (shown on the sign-in page). Each guest sign-in gets its own fresh sample board, deleted after 7 days, and up to 10 AI messages (200 a day across all guests).
- **Captcha**: with Cloudflare Turnstile keys set, sign-in asks for a Turnstile check to keep bots out.
- **Kanban board**: five fixed columns (Backlog, Discovery, In Progress, Review, Done), each with its own accent colour. Each column can be renamed inline. On a desktop screen the board fills the window below the top bar and each column scrolls its own cards, so "Add a card" always stays in view right below the last card.
- **Cards**: add, edit (title and details), delete, and reorder or move cards between columns by drag and drop. Cards show the first 50 characters of their details (on hover you see all of it; opening the card with Edit shows the full text in a box that grows with it), have a border and shadow for depth, a strip in their column's colour, and a hand cursor showing they can be dragged.
- **Persistence**: every change is saved immediately to a SQLite database stored in a Docker volume, so the board survives reloads and container restarts. Saves run in order, so a slow save never overwrites a newer one. Leaving or reloading the page while a save is still running asks you first, and a failed save reloads the stored board and tells you.
- **Limits**: up to 100 cards per board, titles up to 200 characters and details up to 1000. A full board says so in every column instead of offering "Add a card".
- **AI chat sidebar**: talk to Claude about your board. It can answer questions and make several changes in one request ("add three cards for the launch to Backlog and move the analytics card to Review"). Changes appear on the board straight away, without a reload. The board is locked while the AI is answering, so its reply cannot overwrite your edits.
- **Safe AI changes**: every board the AI returns is validated before it is saved. An invalid change is rejected and the reply tells you it was not applied.
- **Multi-user ready**: the database supports many users with one board each, even though the MVP has a single user.
- **Deployable**: runs at https://pm.a4gtm.com behind nginx and Let's Encrypt on a shared VPS, deploys itself from GitHub with automatic rollback, and backs up daily. See [docs/DEPLOY.md](docs/DEPLOY.md).

## Screenshots

<table>
  <tr>
    <td width="60%"><img src="docs/images/board.png" alt="The board: a top bar with the logo, the signed-in user and the AI chat and Log out buttons, above five colour-coded columns of cards"></td>
    <td width="40%"><img src="docs/images/signin.png" alt="The sign-in page with the guest login hint"></td>
  </tr>
  <tr>
    <td align="center"><em>The board. Each column has its own colour and scrolls its own cards; long details are shortened on the card.</em></td>
    <td align="center"><em>Sign-in, with the public guest login.</em></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/edit-card.png" alt="A card open for editing, showing its full description" width="260"></td>
    <td align="center"><img src="docs/images/mobile.png" alt="The board on a phone, with columns stacked" width="220"></td>
  </tr>
  <tr>
    <td align="center"><em>Opening a card with Edit shows the full description.</em></td>
    <td align="center"><em>On a phone the columns stack.</em></td>
  </tr>
</table>

## Quick start

### Prerequisites

- [Docker](https://docs.docker.com/get-docker/)
- An [Anthropic API key](https://console.anthropic.com/) for the AI chat

### 1. Clone and configure

```bash
git clone https://github.com/ambeshwele/pm.git
cd pm
```

Create a `.env` file in the project root:

```
ANTHROPIC_API_KEY=your-key
```

`.env` is gitignored. Never commit your key.

### 2. Start

```bash
./scripts/start.sh        # Mac / Linux
.\scripts\start.ps1       # Windows PowerShell
```

The script builds the `pm` image, replaces any running `pm` container, and starts a new one with `.env` loaded and the database in the `pm-data` volume.

### 3. Open

Go to **http://localhost:8080** and sign in with:

| Username | Password |
|---|---|
| `user` | `password` |

### 4. Stop

```bash
./scripts/stop.sh         # Mac / Linux
.\scripts\stop.ps1        # Windows PowerShell
```

Stopping removes the container but keeps the `pm-data` volume, so your board is still there next time. To start from a clean board, also run `docker volume rm pm-data`.

## Using the app

| Task | How |
|---|---|
| Rename a column | Click its title, type, then press Enter or click away |
| Add a card | "Add a card" below the last card of a column, fill in a title and optional details, then "Add card" |
| Edit a card | "Edit" on the card, change the title or details, then "Save" (or "Cancel") |
| Delete a card | "Remove" on the card |
| Move a card | Grab it (the cursor turns into a hand) and drag it to another position or column, including anywhere in an empty column; a long column scrolls while you drag |
| Cancel a drag | Press Escape, or drop the card outside the columns |
| Chat with the AI | "AI chat" in the top bar opens the sidebar; type a message and press Enter or "Send" |
| Sign out | "Log out" in the top bar |

Example chat requests:

- "What is in progress right now?"
- "Add a card called Write release notes to Backlog with details: cover the new chat sidebar."
- "Rename the Discovery column to Research."
- "Move every card in Review to Done."
- "Now move the card you just added to In Progress." (the assistant remembers the conversation)

The conversation is kept in the browser for the current page and is cleared on reload. The board itself is always saved on the server.

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["Next.js static app<br/>Kanban board + chat sidebar"]
    end
    subgraph Docker["Docker container (port 8000, host 8080)"]
        API["FastAPI<br/>/api/auth, /api/board, /api/chat"]
        Static["Static files at /<br/>(Next.js export)"]
        DB[("SQLite<br/>/app/data/app.db<br/>pm-data volume")]
    end
    Claude["Claude API<br/>claude-opus-5-5"]

    UI -- "HTML/JS/CSS" --> Static
    UI -- "JSON + session cookie" --> API
    API --> DB
    API -- "board + conversation" --> Claude
    Claude -- "reply + optional new board" --> API
```

- **One container, one origin.** FastAPI serves both the API under `/api` and the statically exported Next.js app at `/`, so there is no CORS to configure.
- **Frontend**: Next.js 16 (App Router) with `output: "export"`, React 19, Tailwind CSS 4, and dnd-kit for drag and drop. It runs entirely in the browser and talks to the API with `fetch`.
- **Backend**: Python 3.13 FastAPI app managed with [uv](https://docs.astral.sh/uv/). Session cookies use Starlette's `SessionMiddleware`.
- **Database**: SQLite through Python's built-in `sqlite3`, created automatically on first start.
- **AI**: the Anthropic Python SDK calls `claude-opus-5-5` with medium effort and structured outputs.
- **Build**: a multi-stage `Dockerfile`. A Node 24 stage builds the frontend, then a uv Python 3.13 stage installs the backend, copies the build into `backend/static/`, and runs uvicorn.

### Request flow for a board change

1. The board loads with `GET /api/board`. On first read the user gets the default demo board.
2. Each change in the UI (drag, rename, add, edit, delete) updates the screen at once and sends the whole board with `PUT /api/board`.
3. The backend validates the board and replaces the stored JSON document.

## How the AI assistant works

1. The sidebar sends `POST /api/chat` with `{"message", "history"}`, where `history` is the earlier turns of the conversation.
2. The backend loads the user's current board and calls Claude with:
   - a system prompt that explains the board format and the rules: it may create, edit, move, reorder and delete cards and rename columns, but may not add, remove or reorder columns; it must keep existing ids and give new cards unique ids
   - the earlier conversation, then a final user turn holding the current board JSON followed by the new message
3. Claude answers with **structured output** matching a Pydantic model:

   ```python
   class ChatResult(BaseModel):
       reply: str              # text shown in the chat
       board: AIBoard | None   # full updated board, or None if nothing changed
   ```

   Structured outputs do not allow map-shaped objects, so `AIBoard` lists cards as an array. The backend converts it back to the stored shape.
4. The backend then:
   - returns the reply alone if `board` is `None`
   - otherwise validates the board. A valid board is saved and returned; an invalid one is discarded and the reply gets the note "(The board change was not valid, so it was not applied.)"
   - returns a fixed polite reply if Claude refuses the request
5. If a board comes back, the sidebar hands it to the Kanban board, which shows it immediately. It is not saved again, since the backend already did.

The core call (`backend/app/ai.py`):

```python
client.messages.parse(
    model="claude-opus-5-5",
    max_tokens=16000,
    output_config={"effort": "medium"},
    system=SYSTEM_PROMPT,
    messages=[*history, {"role": "user", "content": f"Current board:\n{board_json}\n\n{message}"}],
    output_format=ChatResult,
)
```

## API reference

All routes are under `/api` and use JSON. Every route except `/api/health`, `/api/auth/config` and `/api/auth/login` needs a signed-in session and returns `401` without one.

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/health` | - | `{"status": "ok"}` |
| GET | `/api/auth/config` | - | `{"guestUsername", "guestPassword", "turnstileSiteKey"}` for the sign-in page |
| POST | `/api/auth/login` | `{"username", "password", "turnstileToken"}` | `{"username"}` plus a session cookie; `400` if the captcha fails, `401` for wrong credentials. A guest login returns a new `guest-...` name |
| POST | `/api/auth/logout` | - | `{"status": "ok"}`, clears the session |
| GET | `/api/auth/me` | - | `{"username"}` or `401` |
| GET | `/api/board` | - | The user's board |
| PUT | `/api/board` | Board | The saved board, or `422` if invalid |
| POST | `/api/chat` | `{"message", "history"}` | `{"reply", "board"}` (`board` is `null` when unchanged); `429` when a guest limit is reached; `503` when the AI is unavailable |

`history` is a list of `{"role": "user" | "assistant", "content": "..."}`.

Try it with curl while the container is running:

```bash
curl -c jar -X POST localhost:8080/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username": "user", "password": "password"}'
curl -b jar localhost:8080/api/board
curl -b jar -X POST localhost:8080/api/chat -H 'Content-Type: application/json' \
  -d '{"message": "Move card-1 to Done", "history": []}'
```

FastAPI also serves interactive API docs at http://localhost:8080/docs.

## Data model and database

The board is one JSON document with the same shape in the frontend (`BoardData`), the API and the database:

```json
{
  "columns": [
    { "id": "col-backlog", "title": "Backlog", "cardIds": ["card-1"] },
    { "id": "col-done", "title": "Done", "cardIds": [] }
  ],
  "cards": {
    "card-1": { "id": "card-1", "title": "Align roadmap themes", "details": "Draft quarterly themes." }
  }
}
```

- Column order is the order of `columns`; card order within a column is the order of `cardIds`.
- The backend rejects a board (`422`) unless column ids are unique, every card's `id` matches its key, and every card appears in exactly one column.
- Size limits: at most 10 columns and 100 cards; titles 1-200 characters, card details up to 1000. Chat messages are up to 4000 characters, and the chat sends the latest 20 turns of history.

SQLite tables:

```sql
users  (id, username UNIQUE, created_at)
boards (id, user_id UNIQUE -> users.id, data TEXT /* board JSON */, updated_at)
```

Storing the board as one document keeps reads and writes simple: the UI and the AI always work with the whole board, and ordering needs no position columns. See [docs/DATABASE.md](docs/DATABASE.md) for the reasoning, trade-offs and how to support more users and boards, and [docs/schema.json](docs/schema.json) for the JSON Schema.

## Project structure

```
.
├── Dockerfile                 Multi-stage build: Node builds the frontend, uv/Python runs the backend
├── docker-compose.yml         VPS deployment: the app on 127.0.0.1:3181 behind the server's nginx
├── .env                       Your ANTHROPIC_API_KEY (not committed)
├── scripts/                   start/stop scripts for Mac, Linux (.sh) and Windows (.ps1);
│                              vps-setup.sh, vps-deploy.sh, backup.sh for the VPS
├── docs/
│   ├── PLAN.md                10-part implementation plan with checklists
│   ├── DATABASE.md            Database design
│   ├── DEPLOY.md              VPS deployment guide
│   └── schema.json            JSON Schema for the stored board
├── backend/
│   ├── pyproject.toml, uv.lock
│   ├── app/
│   │   ├── main.py            FastAPI app: session middleware, routers, static site at /
│   │   ├── auth.py            Login, logout, /me, current_user dependency
│   │   ├── board.py           GET/PUT /api/board
│   │   ├── chat.py            POST /api/chat: calls the AI, validates and saves board changes
│   │   ├── ai.py              Claude client, system prompt, structured-output call
│   │   ├── db.py              SQLite setup, users, board load/save, default board seeding
│   │   ├── models.py          Pydantic models: Board, Card, Column, chat and AI models
│   │   └── default_board.json Demo board given to a new user
│   └── tests/                 pytest suite
└── frontend/
    ├── next.config.ts         Static export; dev-only /api proxy to localhost:8080
    ├── src/app/page.tsx       Shows the login form or the board depending on the session
    ├── src/lib/               API helpers (api.ts), board types and move logic (kanban.ts)
    ├── src/components/        KanbanBoard, KanbanColumn, KanbanCard, NewCardForm,
    │                          LoginForm, ChatSidebar (with Vitest tests)
    └── tests/                 Playwright end-to-end tests
```

## Development

### Backend

Requires [uv](https://docs.astral.sh/uv/getting-started/installation/).

```bash
cd backend
uv sync                                  # install dependencies into .venv
uv run pytest                            # run tests (AI mocked)
uv run --env-file ../.env pytest         # also run the live Claude tests
```

### Frontend

Requires Node.js 24. The frontend needs the API, so start the container first (`./scripts/start.sh`).

```bash
cd frontend
npm install
npm run dev          # http://localhost:3000 with hot reload; /api is proxied to localhost:8080
npm run lint
npm run build        # static export to frontend/out/
```

After changing frontend or backend code, rerun `./scripts/start.sh` to rebuild the container.

### Styling

Colours are CSS variables in `frontend/src/app/globals.css`, used as Tailwind arbitrary values such as `text-[var(--navy-dark)]`:

| Variable | Colour | Used for |
|---|---|---|
| `--accent-yellow` | `#ecad0a` | Accent lines, highlights |
| `--primary-blue` | `#209dd7` | Links, key sections |
| `--secondary-purple` | `#753991` | Submit buttons, important actions |
| `--navy-dark` | `#032147` | Headings |
| `--gray-text` | `#888888` | Labels, supporting text |

Each column gets an accent colour by position from `COLUMN_COLORS` in `frontend/src/lib/kanban.ts` (yellow, blue, purple, teal, coral, then repeating). It is passed to the column as the CSS variable `--column-accent` and colours the column's top edge, the drop highlight, and the card strips.

Fonts: Space Grotesk for headings, Manrope for body text.

## Testing

| Suite | Command | What it covers |
|---|---|---|
| Backend (pytest) | `cd backend && uv run pytest` | Health, auth, board API and validation, per-user isolation, persistence, chat route with Claude mocked (replies, saved changes, invalid boards, refusals, request contents) |
| Live AI (pytest) | `cd backend && uv run --env-file ../.env pytest` | Real Claude calls: answers a question, adds a card, moves a card using conversation history. Skipped without a key |
| Frontend unit (Vitest) | `cd frontend && npm run test:unit` | Board logic, login flow, board editing and saving, chat sidebar (history, replies, board refresh, errors, loading state) with `fetch` mocked |
| End-to-end (Playwright) | `cd frontend && npm run test:e2e` | Chromium against a throwaway test container on port 8081: sign-in; adding, editing, renaming, deleting and dragging, each surviving a reload; chat updating the board (with `/api/chat` mocked, so no key needed) |

End-to-end tests build the current code into a `pm-test` image, start it as a throwaway container on port 8081 (no volume, no API key), and remove it when they finish, so **your board in the app on port 8080 is never touched**. Docker must be running. The tests reset that container's board before each test and run one at a time because they share it.

Setting `PLAYWRIGHT_BASE_URL` skips the test container and runs against that address instead. Warning: the tests then reset the board on that server. The first run may need `npx playwright install chromium`.

## Deploying to a server

Production runs at **https://pm.a4gtm.com** on a shared Ubuntu VPS, next to other sites:

- `docker-compose.yml` runs the app container on `127.0.0.1:3181` only. The server's existing nginx serves `pm.a4gtm.com` with a Let's Encrypt certificate (certbot) and proxies to it.
- Sign-in uses your own `APP_USERNAME` / `APP_PASSWORD` from the server's `.env`, and the session cookie is HTTPS-only.
- **Push to deploy**: a cron job runs `scripts/vps-deploy.sh` every 5 minutes. It builds new commits on `main`, checks `/api/health`, and rolls back automatically if the build or the new release fails.
- `scripts/backup.sh` backs up the database daily (newest 14 kept).

One-time setup on the server, after adding the `pm` DNS record in Cloudflare:

```bash
git clone https://github.com/ambeshwele/pm.git /var/www/pm && cd /var/www/pm
nano .env && chmod 600 .env   # ANTHROPIC_API_KEY, APP_USERNAME, APP_PASSWORD, SESSION_SECRET, PORT=3181
./scripts/vps-setup.sh        # first deploy, nginx site, certificate, cron
```

The full guide, with checks, restore steps and troubleshooting, is [docs/DEPLOY.md](docs/DEPLOY.md).

## Configuration

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Yes, for chat | - | Claude API key |
| `SESSION_SECRET` | No (yes on a server) | Random per process | Signs session cookies. Set it to keep users signed in across restarts |
| `APP_USERNAME` | No (yes on a server) | `user` | Sign-in username |
| `APP_PASSWORD` | No (yes on a server) | `password` | Sign-in password |
| `GUEST_USERNAME` / `GUEST_PASSWORD` | No | `guest` / `guest` | Public guest login shown on the sign-in page |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | No | unset (captcha off) | Cloudflare Turnstile keys; set both to require the captcha at sign-in |
| `TURNSTILE_HOSTNAMES` | With Turnstile | `pm.a4gtm.com` in `docker-compose.yml` | Comma-separated hostnames a captcha token may come from; the captcha fails closed when empty |
| `COOKIE_SECURE` | No | off | `true` sends the session cookie over HTTPS only. `docker-compose.yml` sets it |
| `PORT` | Server only | `3181` | Host port the container binds to on 127.0.0.1 (nginx proxies to it) |
| `DATABASE_PATH` | No | `data/app.db` (`/app/data/app.db` in Docker) | SQLite file location |

Ports and names used by the scripts:

| Item | Value |
|---|---|
| App URL | http://localhost:8080 (host 8080 -> container 8000) |
| Image / container | `pm` / `pm` (e2e tests use `pm-test` on port 8081) |
| Data volume | `pm-data` mounted at `/app/data` |

## Troubleshooting

- **Port 8080 already in use**: change the host port in `scripts/start.sh` (or `start.ps1`), for example `-p 8081:8000`, and open that port instead.
- **Chat says it could not reach the AI**: check that `.env` holds a valid `ANTHROPIC_API_KEY`, then restart with `./scripts/start.sh`. Run `docker logs pm` for details.
- **Signed out after a restart**: expected unless `SESSION_SECRET` is set in `.env`.
- **Want a fresh board**: `./scripts/stop.sh`, then `docker volume rm pm-data`, then `./scripts/start.sh`.
- **`npm run dev` shows API errors**: the dev server proxies `/api` to the container, so the container must be running on port 8080.

## Limitations and next steps

This is an MVP.

- One owner account, whose username and password come from `.env` (`user` / `password` locally), plus throwaway guest accounts. No sign-up. Use a long, unique password on a server, and a spend limit on the API key.
- One board per user, with a fixed set of five columns.
- Chat history lives in the browser and is lost on reload.
- If two tabs edit at once, the last save wins.

The schema is ready for real users (add a `password_hash` column) and for several boards per user (drop the unique constraint on `boards.user_id` and add a name). See [docs/DATABASE.md](docs/DATABASE.md).

## Further documentation

- [docs/PLAN.md](docs/PLAN.md) - how the project was built, part by part, with tests and success criteria
- [docs/DATABASE.md](docs/DATABASE.md) - database design
- [docs/DEPLOY.md](docs/DEPLOY.md) - deploying to a VPS
- [AGENTS.md](AGENTS.md) - business requirements, technical decisions and coding standards
- [backend/AGENTS.md](backend/AGENTS.md), [frontend/AGENTS.md](frontend/AGENTS.md), [scripts/AGENTS.md](scripts/AGENTS.md) - detailed notes on each part of the code
