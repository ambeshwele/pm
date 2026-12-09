# Code Review

Date: 2026-12-09. Scope: the whole repository at commit `a4bfdae` (backend, frontend, Docker, deploy scripts, tests, docs).

## Summary

The codebase is small, consistent and easy to follow. It matches the project's "keep it simple" rule: no dead code, few dependencies, clear module boundaries, and good test coverage for its size (53 backend tests including live Claude calls, 34 frontend unit tests, 12 Playwright end-to-end tests, all passing). Security basics are in place: signed HTTP-only session cookie, `Secure` cookie in production, constant-time credential checks, parameterised SQL, server-side board validation, Turnstile that fails closed, and the app bound to `127.0.0.1` behind nginx.

The main problems are in behaviour that only shows up over time or under concurrency, not in the happy path:

1. Guest sessions outlive guest accounts, which breaks the app for returning guests (confirmed).
2. An AI chat reply overwrites board edits the user made while waiting for it.
3. Chat input size is unbounded, which matters because the guest login is public and every message goes to Claude Opus.
4. The frontend ignores failed saves and failed loads.
5. One failure path in `vps-deploy.sh` leaves the server stuck without a rollback.

## Findings

Severity: **High** = user-visible bug or real cost/security exposure in production; **Medium** = bug with a narrower trigger; **Low** = minor issue or hardening.

### High

#### H1. Returning guests get a broken app after their account is purged (confirmed)

**Status: fixed.** `current_user` now checks that the account still exists and otherwise clears the session and returns 401, so the frontend shows the login form. Tests: `test_session_of_deleted_guest_is_signed_out`, `test_session_without_account_is_signed_out`.

`backend/app/auth.py:107`, `backend/app/db.py:95-98`, `frontend/src/lib/api.ts:51-54`

Guest accounts are deleted after 7 days (`delete_old_guests`, run on every guest sign-in), but the session cookie lasts 14 days (Starlette `SessionMiddleware` default `max_age`). The session only stores the username, so after the purge:

- `GET /api/auth/me` still returns 200 (it only reads the session),
- `GET /api/board` and `POST /api/chat` return 500, because `get_user_id` does `row[0]` on `None`.

Reproduced with `TestClient`: guest signs in, account is aged 8 days, another guest signs in and triggers the purge, then the first client gets `me 200, board 500, chat 500`.

In the browser, `page.tsx` sees a signed-in user and renders the board; `getBoard()` calls `response.json()` on the 500 body ("Internal Server Error"), the promise rejects, and the page stays on "Loading board..." forever with no way to sign out (the Log out button is only rendered after the board loads). The same happens to the owner if `APP_USERNAME` is changed while a session is active.

Fix: make `current_user` look the user up and return 401 when the row is missing (and clear the session), or set `max_age` on `SessionMiddleware` to match `GUEST_MAX_AGE_DAYS`. The first also fixes the renamed-owner case. Add a backend test for it.

#### H2. AI chat reply overwrites edits made while the AI was thinking

**Status: fixed.** While a chat message is pending, the board columns are `inert` (read-only, dimmed, with a status line), and the chat waits for queued board saves before sending, so the backend reads the latest board. Tests: "locks the board while the AI is answering", "waits for a pending board save before sending" (`ChatSidebar.test.tsx`).

`backend/app/chat.py:35-43`, `frontend/src/components/KanbanBoard.tsx:203`

`/api/chat` reads the board at the start of the request, the model takes several seconds (often 10-30 s with Opus), then the returned board replaces the stored one wholesale. The board stays fully editable while the chat is pending. Scenario: user asks the AI to "add a card for release notes", then drags another card to Done while it is thinking. The drag is saved by `PUT /api/board`, then the chat response saves the AI's board (built from the old snapshot) and `onBoardChange` swaps it into the UI. The drag is silently lost, both on screen and in the database.

Fix (simple option): disable board editing while a chat request is pending (lift `pending` from `ChatSidebar` to `KanbanBoard`). Stronger option: store a board version/`updated_at`, send it with the chat, and refuse to save the AI's board if the stored board changed in the meantime (reply with a note asking the user to retry).

#### H3. Unbounded chat input on a public login with a paid model

**Status: fixed.** Limits in `models.py`: message and each history message up to 4000 characters, history up to 20 turns (the frontend sends only the latest 20), boards up to 10 columns and 100 cards, titles up to 200 and details up to 1000 characters. Worst case is now roughly 50k input tokens per call instead of about 250k. Inputs in the frontend have matching `maxLength`. Stored boards on the live server were checked against the new limits before the change (largest: 10 cards, 58-character details). Tests: `test_rejects_oversized_chat`, `test_accepts_chat_at_the_limits`, `test_oversized_ai_board_is_not_saved`, new cases in `test_put_rejects_invalid_board`, "sends only the latest 20 turns of history". History turns are also cut to 4000 characters on the frontend, since AI replies can be longer and would otherwise make every later message in the conversation fail (test: "cuts long AI replies in the history to the backend limit").

`backend/app/models.py:41-43`, `backend/app/chat.py`, `backend/app/models.py:18-20`

`ChatRequest.message`, `ChatRequest.history` and the stored board have no size limits. The only cap is nginx `client_max_body_size 1m`. Anyone can sign in as `guest` and send up to 1 MB of history per message, which is roughly 250k input tokens to `claude-opus-5-5` per call. A guest can also first `PUT` a 1 MB board, which is then sent with every chat. Per-guest (10) and daily (200 across all guests) limits cap the number of calls, but not their size: 200 calls at ~250k tokens each is about 50M input tokens a day. A new guest account is created on every guest sign-in, so the per-guest limit only adds a captcha solve per 10 messages.

Fix: add limits in the models, e.g. `message: str = Field(min_length=1, max_length=4000)`, `history: list[ChatMessage] = Field(default=[], max_length=40)`, a `max_length` on `ChatMessage.content`, and limits on card title/details length and card count in `Board`. Optionally trim history server-side to the last N turns. The Anthropic Console spend limit (Part 11 decision) remains the backstop.

### Medium

#### M1. Failed saves are silent; failed loads hang or crash the page

**Status: fixed.** `getBoard`/`saveBoard` check the response and throw `SignedOutError` on 401. `KanbanBoard` returns to the login form on 401, shows a message when the load fails, shows an alert and reloads the stored board when a save fails, and sends saves one at a time in order. Tests in `KanbanBoard.test.tsx` ("KanbanBoard errors").

`frontend/src/lib/api.ts:51-62`, `frontend/src/components/KanbanBoard.tsx:35-48`

- `saveBoard` never checks `response.ok` and its promise is not awaited or caught. If the session has expired (401) or the board is rejected (422), the UI shows the change but it is not stored; the user finds out after a reload.
- `getBoard` does not check `response.ok`. On a 401 JSON response it sets the board to `{"detail": ...}` and the render crashes on `board.columns.map`; on a non-JSON error it hangs on "Loading board..." (see H1).
- Saves are fire-and-forget and concurrent. FastAPI runs sync handlers in a thread pool, so two quick changes (e.g. a drag right after a rename) can be written in the wrong order and the older board wins. Low probability, but the fix for the first point (await each save in order, or keep a single in-flight save) removes it.

Fix: check `response.ok` in both helpers; on 401 return to the login form; on save failure show a message and reload the board from the server. Serialise saves.

#### M2. `vps-deploy.sh` can get stuck at a new commit without rolling back

**Status: fixed.** A failed `docker compose up` now takes the rollback path. Rehearsed locally with a fake `docker` that fails `up`: the old script stayed on the bad commit with no `.failed-commit` and the next run did nothing; the new one restores the previous commit, restarts it and writes `.failed-commit`.

`scripts/vps-deploy.sh:55-62`

The script runs `git reset --hard origin/main` before building, under `set -e`. If `docker compose up -d --remove-orphans` (line 62) fails, for example on a port conflict or a Docker daemon error, the script exits immediately without calling `restore_previous`. The working tree is left at the new commit, so on the next cron run `LOCAL == REMOTE` and the script exits early forever; the site stays on whatever state `up` left it in, and no `.failed-commit` is written. The same applies to any other command failing between the reset and the health check.

Fix: treat a failed `up` like a failed health check (`if ! docker compose up -d --remove-orphans || ! healthy; then ... rollback`), or install a `trap` on `ERR` after the reset that calls the rollback path.

#### M3. The AI can change the fixed columns

**Status: fixed** for the AI path: `chat.py` rejects an AI board whose column ids or order differ from the stored board (renames still allowed). `PUT /api/board` is unchanged. Tests: `test_ai_board_with_changed_columns_is_not_saved`, `test_ai_may_rename_columns`.

`backend/app/chat.py:38-42`, `backend/app/models.py:18-33`

The business requirement says columns are fixed (only renamable), and the system prompt tells the model not to add, remove or reorder columns, but nothing enforces it. `Board` validation accepts any set of columns, so an AI board that drops a column (with its cards) or adds one is saved. The same is true for `PUT /api/board`, though only the user's own frontend calls that.

Fix: in `chat.py`, reject an AI board whose column ids (in order) differ from the current board's and reply with `INVALID_BOARD_NOTE`. Add a mocked test.

#### M4. Guest chat limit check is not atomic

**Status: fixed.** `db.reserve_guest_chat` inserts and counts in one `BEGIN IMMEDIATE` transaction; chats over the limit are deleted again. Tests: `test_parallel_guest_chats_respect_the_limit`, `test_rejected_guest_chat_is_not_counted`.

`backend/app/chat.py:16-34`

`check_guest_limits` counts rows and `record_guest_chat` inserts in separate connections. Requests sent in parallel by the same guest all pass the check before any of them is recorded, so a guest can exceed the 10-message limit (and the daily limit) by sending many requests at once. Combined with H3 this is the main cost exposure.

Fix: do the count and the insert in one transaction (`BEGIN IMMEDIATE`), or insert first and then count, rejecting (and deleting the row) when over the limit.

#### M5. AI errors become 500s and still cost the guest a message

**Status: fixed.** Anthropic `APIError` returns 503 with a clear message and gives the guest chat back; `max_tokens` returns a "too long" reply instead of the refusal text. Tests: `test_ai_error_returns_503_and_does_not_use_a_guest_message`, `test_max_tokens_returns_too_long_reply`.

`backend/app/ai.py:35-49`, `backend/app/chat.py:32-35`

Anthropic API errors (overloaded, rate limited, timeouts, invalid history order) are not handled, so the route returns 500 and the frontend shows "Could not reach the AI". For guests the message is recorded before the call, so a failed call still uses one of their 10 messages. Also, `parsed_output is None` for reasons other than refusal (for example `max_tokens` reached on a very large board) is reported to the user as "Sorry, I can't help with that request", which is misleading.

Fix: record the guest chat only after a successful AI call (or delete the row on failure, keeping the atomic check from M4); map `anthropic.APIError` to a 502/503 with a clear message; return a distinct reply when `stop_reason == "max_tokens"`.

### Low

#### L1. Changing the owner password does not sign out existing sessions

**Status: documented.** `docs/DEPLOY.md` now says to set a new `SESSION_SECRET` to sign everyone out after a password change. A renamed owner is already signed out by the H1 fix.

`backend/app/auth.py:102-105`. The session only stores the username, so a stolen or old session cookie stays valid for 14 days after `APP_PASSWORD` changes. Rotating `SESSION_SECRET` is the only way to revoke it. Worth a line in `docs/DEPLOY.md` ("to sign everyone out, change `SESSION_SECRET`"), or store a password fingerprint in the session.

#### L2. Spoofable client IP passed to Turnstile

**Status: fixed.** The Turnstile check no longer sends `remoteip` (it is optional).

`backend/app/auth.py:99`. `cf-connecting-ip` is trusted from any client. nginx on the VPS also accepts direct connections to the origin IP (not only from Cloudflare), so a client can set this header to any value. It only feeds Turnstile's optional `remoteip` check, so the impact is limited to weakening that check. Prefer `X-Real-IP` set by nginx, or restrict the origin to Cloudflare IP ranges.

#### L3. No login attempt limit when Turnstile is off

**Status: fixed (approved change to the shared VPS nginx).** `scripts/vps-setup.sh` writes a pm-only Cloudflare `real_ip` snippet (trusts `CF-Connecting-IP` only from Cloudflare ranges) and a `pmlogin` zone; `location = /api/auth/login` allows 10 a minute per client IP with a burst of 5, then 429. The sign-in form shows "Too many sign-in attempts..." (test: "explains when sign-in attempts are rate limited"). No app-level per-account lockout, so nobody can lock the owner out.

`backend/app/auth.py:97-113`. Without Turnstile keys (local runs, or if the keys are removed in production) there is no throttling of password guesses for the owner account. Production has Turnstile configured, so this is hardening only. nginx `limit_req` on `/api/auth/login` would cover it without app code.

#### L4. Turnstile script failure leaves sign-in blocked

**Status: fixed.** A script load error shows "The captcha could not load...". Test: "explains when the captcha script cannot load".

`frontend/src/components/LoginForm.tsx:30-41`. `loadTurnstile` has no `onerror`. If the Cloudflare script is blocked (ad blocker, network error), the widget never appears and the form keeps saying "Please complete the captcha" with no explanation. Add `script.onerror` and show "Captcha could not load; disable blockers or try again".

#### L5. Network errors on first load show a blank page

**Status: fixed.** An unreachable server shows the login form; a failed config fetch leaves the form usable. Test: "shows the login form when the server cannot be reached".

`frontend/src/app/page.tsx:12-14`. `getCurrentUser()` rejects on a network error (server down, deploy in progress) and the page stays blank (`username === undefined` renders `null`). A catch that treats it as signed out, or a retry message, would be clearer.

#### L6. Empty column titles are accepted

**Status: fixed.** The frontend trims titles and puts the old title back when blank; the backend requires 1-200 characters. Tests: "keeps the old column title when the new one is blank", "trims a renamed column title", "empty column title" case.

`frontend/src/components/KanbanColumn.tsx:89-93`, `backend/app/models.py:12-15`. Clearing a column title and blurring saves `""`. `Column.title` has no `min_length`. Either keep the old title when the input is blank or add `min_length=1` (the frontend would then also need to handle the 422, see M1).

#### L7. Container runs as root and has no health check

**Status: fixed.** The image has a `HEALTHCHECK` on `/api/health` and runs as uid 10001 (`app`); uvicorn starts from the venv directly, so nothing outside `data/` is written. Existing volumes (server and local) were chowned to 10001 before the change went live; new volumes take the ownership from the image. Restore steps in `docs/DEPLOY.md` include the chown. Checked: the new image fails on a root-owned volume ("attempt to write a readonly database") and works after the chown; backups via `docker compose exec` work as the new user.

`Dockerfile`. The app runs as root inside the container. A `USER` with ownership of `/app/data` is cheap hardening. A Compose `healthcheck` on `/api/health` would also let `docker compose ps` show unhealthy containers; the deploy script already checks health itself, so this is optional.

#### L8. Backups stay on the same server

**Status: accepted for now (owner decision).** Backups stay on the same server in `/var/www/pm/backups`, dated `app-YYYYMMDD-HHMMSS.db`, daily, newest 14 kept. The risk of losing the server and its backups together is accepted; `docs/DEPLOY.md` documents a manual `scp` to keep a copy elsewhere.

`scripts/backup.sh`. Daily backups are written to `/var/www/pm/backups` on the VPS itself, so a lost disk or server loses the database and its backups together. Copying them off the server (even a weekly `rsync`/`scp` from another machine) would close that gap.

## Tests

Good:

- Backend tests are isolated (temp `DATABASE_PATH` per test, and now the `.env` sign-in and Turnstile settings are cleared per test).
- Board validation, per-user isolation, persistence across restarts, guest limits, Turnstile success/failure paths and the chat route (reply only, saved change, invalid board, refusal, request contents) are all covered.
- Playwright runs against a throwaway container on 8081 and never touches the real board.

Missing tests that match the findings above:

- Session of a deleted guest or renamed owner gets 401, not 500 (H1).
- AI board with changed columns is rejected (M3).
- Oversized chat message/history is rejected with 422 (H3).
- Frontend: `saveBoard` failure and `getBoard` 401 handling (M1).
- Deploy script: failed `docker compose up` rolls back (M2); the existing rehearsal covers build failure and crash on start, not this path.

## Documentation drift

**Status: fixed.** `docs/PLAN.md` has a Part 12 for the guest login, captcha and these fixes; `docs/DATABASE.md` covers `guest_chats`, guest users and the size limits.

- `docs/PLAN.md` Part 11 still records "single user" sign-in and "no app-side rate limit"; guest login, guest chat limits and Turnstile were added afterwards and have no plan entry.
- `docs/DATABASE.md` lists the `users` and `boards` tables but not `guest_chats`, nor how guest users are created and purged.

## Suggested order of work

1. H1 (small backend change plus a test; fixes a user-visible hang in production).
2. H3 and M4 together (size limits and an atomic guest limit; closes the cost exposure on the public guest login).
3. M1 (frontend error handling for load/save; also covers the frontend side of H1).
4. H2 (disable editing during a pending chat is a few lines).
5. M2 (deploy script rollback on failed `up`).
6. M3, M5, then the Low items as time allows.
7. Update `docs/PLAN.md` and `docs/DATABASE.md`.
