# Frontend

Next.js 16 (App Router) + React 19 + Tailwind 4 + dnd-kit, TypeScript. Built as a static export (`output: "export"` in `next.config.ts`, output in `out/`) and served by the FastAPI backend at `/`. Users sign in through the backend session API before seeing the board. The board is loaded from `GET /api/board` and every change is saved with `PUT /api/board` (whole board). The AI chat sidebar sends messages to `POST /api/chat` and swaps in any board the AI returns.

## Commands

```bash
npm install
npm run dev            # http://localhost:3000; /api/* rewritten to the container on localhost:8080 (dev only)
npm run build
npm run lint
npm run test:unit      # Vitest + Testing Library (jsdom), src/**/*.test.ts(x)
npm run test:e2e       # Playwright (chromium) against a throwaway pm-test container on 8081 (built and removed by tests/global-setup.ts); PLAYWRIGHT_BASE_URL targets another server instead (and resets its board)
npm run test:all
```

## Layout

- `src/app/layout.tsx` - root layout; loads Space Grotesk (`--font-display`) and Manrope (`--font-body`) via `next/font/google`
- `src/app/page.tsx` - client component: checks `/api/auth/me`, renders nothing while checking, `LoginForm` when signed out or when the server cannot be reached, `KanbanBoard` when signed in
- `src/lib/api.ts` - fetch helpers: `getCurrentUser`, `getAuthConfig`, `login` (returns the username, throws with the message to show), `logout`, `getBoard`, `saveBoard` (both throw `SignedOutError` on 401 and `Error` on other non-2xx), `sendChat` (throws on non-2xx; `ChatLimitError` with the server's message on 429); `ChatMessage` type
- `src/components/LoginForm.tsx` - username/password form with guest-login hint and fill button, Cloudflare Turnstile widget (explicit render, reset after a failed try) when the config has a site key, error text on failed login or when the captcha script cannot load
- `src/app/globals.css` - Tailwind import and color/surface CSS variables
- `src/lib/kanban.ts` - data types, seed data and pure board logic
- `src/components/KanbanBoard.tsx` - owns board state, drag and drop context, all mutation handlers
- `src/components/KanbanColumn.tsx` - droppable column, `ColumnTitle` input (saves the trimmed title on blur / Enter, puts the old title back when blank; keyed by title so it resets when the board changes elsewhere), sortable card list, add-card form; accent color per column (`columnColor(index)` in `lib/kanban.ts`, passed as CSS variable `--column-accent`); on `lg` screens the page is one screen tall (`h-screen`, at least 600px) and the columns fill the space under the header; below `lg` each column is capped to the screen. Either way the card list scrolls inside the column, so "Add a card" stays right below the last card and in view
- `src/components/KanbanCard.tsx` - sortable card with Edit (inline title/details form, Save / Cancel) and Remove buttons in a row below the text; details are cut to the first 50 characters (`previewDetails` in `lib/kanban.ts`, full text on hover and in the edit form, whose textarea grows with the text via `field-sizing-content`, up to `max-h-72`) (so text keeps the full width in narrow columns); not draggable while editing; `cursor-grab` when draggable; `cardSurface` (border, heavier bottom edge, column-colored left strip) is shared with `KanbanCardPreview`
- `src/components/KanbanCardPreview.tsx` - card rendered in the drag overlay
- `src/components/NewCardForm.tsx` - collapsible title/details form
- `src/components/ChatSidebar.tsx` - AI chat panel (see Chat sidebar below)
- `src/test/setup.ts` - jest-dom matchers
- `src/test/initialData.ts` - default board fixture (same data as `backend/app/default_board.json`)
- `src/test/fetch.ts` - `mockFetch`, `mockBackend(chat?)` (signed-in API with GET/PUT board, `/api/chat` answered by an optional handler, default echo; `savedBoards()`)
- `tests/kanban.spec.ts`, `tests/auth.spec.ts`, `tests/chat.spec.ts` - Playwright e2e

Path alias: `@/` -> `src/`.

## Data model (`src/lib/kanban.ts`)

```ts
type Card = { id: string; title: string; details: string };
type Column = { id: string; title: string; cardIds: string[] };
type BoardData = { columns: Column[]; cards: Record<string, Card> };
```

- Column order is the `columns` array order; card order within a column is `cardIds` order.
- `moveCard(columns, activeId, overId)` - pure; `overId` may be a card id or a column id. Handles reorder in the same column, move to another column at the hovered card's position, and drop onto a column (appends to end). Returns `columns` unchanged for unknown ids.
- `createId(prefix)` - random + timestamp id, e.g. `card-k3j2x9lq1abc`.

## Behavior (`KanbanBoard`)

- `useState<BoardData | null>`, loaded from the API on mount; shows "Loading board..." until then.
- Each handler builds the next board and calls `update(next)`, which sets state and queues the save; saves run one at a time, in order.
- Errors: a 401 on load or save calls `onLogout` (back to the login form); a failed load shows a message instead of the board; a failed save shows an alert in the header and reloads the stored board.
- `DndContext` with `PointerSensor` (6px activation distance) and a collision detection that uses `pointerWithin` and falls back to `closestCorners` (with `closestCorners` alone, a card in the next column beat the middle of a tall empty column); `DragOverlay` shows `KanbanCardPreview`.
- Handlers: drag end -> `moveCard`; rename column; add card (empty details become "No details yet."); edit card; delete card.
- Top bar (`<header>`): `Logo` (`components/Logo.tsx`, same mark as the tab icon `app/icon.svg`), the title, "Signed in as <username>" (`username` prop from `page.tsx`), an "AI chat" toggle and a Log out button (`onLogout` prop).
- Board full: at `MAX_CARDS` (100) cards the columns show a "board is full" note instead of the add form (`boardFull` prop).
- While a save is in flight, leaving or reloading the page asks for confirmation (`beforeunload`).
- Renders `ChatSidebar` beside the board; `onBoardChange={setBoard}` (no PUT, the backend already saved it); `onPendingChange` makes the columns `inert` (read-only, dimmed, with a status line) while the AI answers, since its reply replaces the whole board; `waitForSaves` lets the chat wait for queued saves before sending.
- Inputs have `maxLength` matching the backend limits (`MAX_TITLE`, `MAX_DETAILS` in `kanban.ts`, `MAX_MESSAGE` in `api.ts`).

## Chat sidebar (`ChatSidebar`)

- Closed by default; toggled by the header "AI chat" button, closed by its Close button. Uses the `hidden` attribute (Tailwind preflight hides it) so the conversation survives closing.
- Wide screens (`xl`): sticky 384px column to the right of the board. Narrower: fixed overlay on the right (full width below `sm`).
- Conversation is component state only. Each send waits for pending board saves, then posts `{message, history}` where history is the latest 20 turns before this message.
- While waiting: Send disabled, "Thinking..." (`role="status"`). On failure: the unanswered message is removed and put back in the input, and an error shows.
- User bubbles navy, assistant bubbles light surface; purple Send button.

## Styling

Colors come from CSS variables in `globals.css` and are used as Tailwind arbitrary values, e.g. `text-[var(--navy-dark)]`, `bg-[var(--secondary-purple)]`:

`--accent-yellow #ecad0a`, `--primary-blue #209dd7`, `--secondary-purple #753991`, `--navy-dark #032147`, `--gray-text #888888`, plus `--surface`, `--surface-strong`, `--stroke`, `--shadow`.

## Test hooks

- `data-testid="column-<columnId>"`, `data-testid="card-<cardId>"`
- Column title input: `aria-label="Column title"`
- Remove button: `aria-label="Delete <card title>"`; Edit button: `aria-label="Edit <card title>"`; edit fields `aria-label="Card title"` / `"Card details"`
- Add form: button "Add a card", placeholders "Card title" / "Details", submit "Add card"
- Chat: `<aside aria-label="AI chat">` (role `complementary`), input `aria-label="Message"`, button "Send", bubbles `data-testid="chat-user"` / `"chat-assistant"`

## Existing tests

- `src/lib/kanban.test.ts` - `moveCard` reorder, cross-column move, drop on column, empty column, unknown ids, drop on self; `createId`
- `src/components/KanbanBoard.test.tsx` (API mocked) - loads board, loading state, rename on blur / Enter / unchanged, add and remove, empty title ignored, cancel add, edit, cancel edit, empty edit title; asserts the saved board each time; load and save errors (401 -> `onLogout`, 500 message, failed save alert and reload, saves sent in order)
- `src/components/ChatSidebar.test.tsx` (API mocked) - open/close, sends history, renders replies, board replaced (not re-saved), error keeps the message, Send disabled while waiting, empty message ignored, board locked while waiting, history capped at 20 turns, waits for a pending save
- `src/app/page.test.tsx` - auth flow with `fetch` stubbed: signed out, already signed in, valid and invalid login, logout, server unreachable, captcha script error
- `tests/kanban.spec.ts` - resets the board, then: loads board; add, edit, rename, remove and drag each survive a reload
- `tests/chat.spec.ts` - `/api/chat` mocked with `page.route`: reply updates the board without reload; failure shows the error
- `tests/auth.spec.ts` - login form first, wrong password, session survives reload, logout
- `tests/helpers.ts` - `signIn`, `signInToBoard`, `openFreshBoard` (API login + board reset), `dragCardToColumn`
- `tests/global-setup.ts` - builds image `pm-test` from the repo, runs it on port 8081 with no volume or API key, waits for `/api/health`, removes it after the run. Never point tests at the real app on 8080: they reset the board
- Playwright runs with `workers: 1` because tests share the stored board

Selector gotchas: a disabled `useSortable` sets `aria-disabled` on the card, so drag props are not applied while editing; cards get `role="button"` from dnd-kit, so the card's accessible name includes its Remove button text (use `exact: true` for the Remove button); the board `<header>` sits inside `<main>`, so it has no `banner` role in browsers; Next adds an empty `role="alert"` route announcer, so match the login error by text; dnd-kit adds a `role="status"` live region, so look for the chat "Thinking..." status inside the sidebar.
