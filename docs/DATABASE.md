# Database

SQLite, one file at `DATABASE_PATH` (default `data/app.db`; in Docker `/app/data/app.db`, inside the `pm-data` volume). On startup the backend creates the directory, the file and the tables if they do not exist. Python's built-in `sqlite3`; no ORM, no migration tool.

## Tables

```sql
CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY,
  username   TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS boards (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id),
  data       TEXT NOT NULL,  -- board JSON, see docs/schema.json
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

## Board as one JSON document

Each user's whole board (columns and their order, cards and their order) is one JSON value in `boards.data`, in the shape defined by [schema.json](schema.json). It is the same shape the frontend holds in state (`BoardData`) and the shape the AI reads and returns.

Why:
- Every read and write is the whole board: `GET /api/board` returns it, `PUT /api/board` replaces it, the AI gets it in full and returns it in full. Separate `columns` / `cards` tables would just be reassembled into this document on every request.
- Order lives in arrays (`columns`, `cardIds`), so moves need no position columns or reindexing.
- A board is small (tens of cards), so rewriting it on each change is cheap.

Trade-offs: no SQL queries over individual cards, and last write wins if two tabs edit at once. Neither matters for one user with one board.

## Validation

`schema.json` covers structure. The backend's Pydantic `Board` model enforces the same structure plus rules JSON Schema cannot express, and rejects the write with 422 otherwise:
- every id in a column's `cardIds` exists in `cards`
- every card appears in exactly one column
- each card's `id` matches its key in `cards`
- column ids are unique

## Seeding

- The `user` row is inserted on startup if missing.
- A user's board is created the first time it is read, from the default board (the current frontend demo data: Backlog, Discovery, In Progress, Review, Done, with 8 cards).

## More users and boards later

- Users: the tables already support many users. Real sign-up would add a `password_hash` column to `users`; the MVP checks the hardcoded `user` / `password` and stores only the username.
- Boards: `UNIQUE(user_id)` enforces one board per user. Dropping it and adding a `name` column allows several boards per user; the board JSON does not change.
