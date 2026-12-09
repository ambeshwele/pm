# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. Read [AGENTS.md](AGENTS.md) first: it holds the business requirements, technical decisions, color scheme and coding standards, and they override anything here. Then read [docs/PLAN.md](docs/PLAN.md) before starting work.

## Current state

Project Management MVP: Kanban board with sign-in and AI chat sidebar. Parts 1-7 of PLAN.md done: Docker container serving the static Next.js Kanban board from FastAPI, behind a fake sign-in (`user` / `password`), persisted in SQLite through the board API. Parts 8-10 done: `POST /api/chat` sends the board and conversation to Claude and saves any board change it returns; the `ChatSidebar` (opened from the header's "AI chat" button) shows the conversation and swaps in the returned board. Part 11 (deploy to https://pm.a4gtm.com on the shared VPS (address kept out of the repo; see local memory) that also hosts other sites: Docker app on 127.0.0.1:3181 behind the server's nginx + certbot, cron push-to-deploy with rollback, daily backups) is live since 2026-12-07: repo at `/var/www/pm`, owner sign-in from the server's `.env`, public `guest` / `guest` login (own board per guest, capped AI chat), Cloudflare Turnstile captcha when its keys are set, pushes to `main` deploy within 5 minutes. Never change the shared VPS (nginx, cron, certs) without the user's explicit go-ahead; other sites run there.

- `frontend/` - Next.js Kanban board with login form, card editing and AI chat sidebar, built as a static export; loads and saves the board through `/api/board`, chats through `/api/chat`
- `backend/` - FastAPI: session-cookie auth (`/api/auth/*`), board API (`/api/board`, SQLite), `/api/health`, and the frontend build at `/` (from gitignored `backend/static/`); see `backend/AGENTS.md`
- `scripts/` - Docker start/stop scripts; VPS `vps-setup.sh`, `vps-deploy.sh`, `backup.sh`; see `scripts/AGENTS.md`
- `docker-compose.yml` - VPS deployment: app on 127.0.0.1:3181 behind the server's nginx; see `docs/DEPLOY.md`
- `Dockerfile` - Node stage builds the frontend; uv Python 3.13 stage copies `frontend/out` to `static/`, runs uvicorn on container port 8000, mapped to host port 8080 by `scripts/start.sh`
- `docs/PLAN.md` - 12-part roadmap (Part 12: guest login, captcha, code review fixes) with checklists; tick items off as they are done
- `docs/DATABASE.md` - SQLite schema and board validation rules; `docs/schema.json` - board JSON schema
- `README.md` - user-facing docs of the built app (quick start, API reference, testing, config)

## Running the app

```bash
./scripts/start.sh   # build image `pm`, run container on http://localhost:8080 with .env and volume pm-data
./scripts/stop.sh    # remove container, keep pm-data
```

Rerun `start.sh` after any frontend or backend change: the container holds a build, not live code. `npm run dev` needs this container running for `/api`.

## Workflow rules

- Follow PLAN.md part by part. Parts 1, 5 and 11 require explicit user approval before moving on.
- Keep it simple: no extra features, no unnecessary defensive code, no emojis, minimal README.
- Debug by proving root cause with evidence before fixing.
- Update `backend/AGENTS.md`, `scripts/AGENTS.md` and README as those parts get built.

## Frontend

Next.js 16 (App Router), React 19, Tailwind 4, dnd-kit, TypeScript. Path alias `@/` -> `frontend/src/`.

```bash
cd frontend
npm install
npm run dev                 # http://localhost:3000, /api proxied to localhost:8080
npm run lint
npm run test:unit           # Vitest (jsdom), src/**/*.test.ts(x)
npx vitest run src/lib/kanban.test.ts   # single file
npm run test:e2e            # Playwright: builds and runs a throwaway pm-test container on 8081, removes it after
npm run test:all
```

Structure:

- `src/app/page.tsx` checks the session and renders `LoginForm` or `KanbanBoard`; `src/lib/api.ts` holds fetch helpers; `layout.tsx` loads fonts (Space Grotesk display, Manrope body)
- `src/lib/kanban.ts` - types `Card`, `Column`, `BoardData`; pure `moveCard(columns, activeId, overId)`; `createId(prefix)`
- `src/components/KanbanBoard.tsx` - loads the board from the API, owns board state, `DndContext` with `pointerWithin` (falls back to `closestCorners`), so drops land on what is under the pointer, including empty columns; every handler saves the whole board
- `KanbanColumn.tsx` - droppable column, title input that saves on blur / Enter, `SortableContext` of cards, `NewCardForm`
- `KanbanCard.tsx` - sortable card with Edit (inline form) and Remove
- `KanbanCardPreview.tsx` - drag overlay; `NewCardForm.tsx` - collapsible add-card form
- `ChatSidebar.tsx` - AI chat panel; holds the conversation, sends it with each message, calls `onBoardChange` with any returned board (already saved by the backend)

Board shape (`BoardData`): `columns` is an ordered list of `{id, title, cardIds}`; `cards` is a map of id -> `{id, title, details}`. Column order and card order live in `columns`. The backend stores and returns this same shape (`docs/schema.json`).

Styling uses CSS variables in `src/app/globals.css` (`--accent-yellow`, `--primary-blue`, `--secondary-purple`, `--navy-dark`, `--gray-text`, `--surface`, `--stroke`, `--shadow`) referenced as Tailwind arbitrary values, e.g. `text-[var(--navy-dark)]`.

Test hooks: `data-testid="column-<columnId>"` and `data-testid="card-<cardId>"`; e2e tests rely on these.

`next.config.ts` sets `output: "export"`; the build goes to `frontend/out/`.

## Backend

```bash
cd backend
uv sync
uv run pytest                                   # Claude mocked; live AI tests skipped
uv run --env-file ../.env pytest                # also run live Claude tests
uv run pytest tests/test_board.py::test_name    # single test
```

See `backend/AGENTS.md` for module layout and routes. Use host port 8080 for the app: ports 8000 and 3000 are taken by unrelated local apps (so e2e must not reuse a dev server on 3000). Never run e2e tests, screenshot scripts or board resets against 8080: it holds the user's real board. Use the pm-test container on 8081, and never set `PLAYWRIGHT_BASE_URL` to 8080 (e2e resets the board on whatever server it targets).

## Backend design

FastAPI in `backend/` managed with `uv`, serving `/api/*` routes plus the static Next.js export at `/`; SQLite created on startup if missing; owner login from `APP_USERNAME`/`APP_PASSWORD` (default `user`/`password`) plus guest login (`guest`/`guest`) that creates a fresh `guest-<hex>` user per sign-in (purged after 7 days, chat capped), optional Turnstile captcha; one board per user; Claude via Anthropic Python SDK, model `claude-opus-5-5` with `output_config={"effort": "medium"}` and structured outputs returning a reply plus optional board update. Chat flow: frontend keeps the history and sends it with each message; backend gets an `AIBoard` (cards as a list, since structured outputs cannot express dict-keyed objects), converts it to `BoardData`, validates and saves it, and returns it, or `null` if unchanged/invalid. All packaged in one Docker container. `ANTHROPIC_API_KEY` lives in root `.env`.
