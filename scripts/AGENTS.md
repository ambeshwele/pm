# Scripts

Start and stop the app in Docker. Run from anywhere; the start scripts `cd` to the repo root.

- `start.sh` (Mac/Linux), `start.ps1` (Windows): build image `pm`, replace any existing `pm` container, run it detached on host port 8080 (container port 8000) with `.env` loaded and Docker volume `pm-data` mounted at `/app/data` (SQLite lives there from Part 6).
- `stop.sh`, `stop.ps1`: remove the `pm` container. The `pm-data` volume is kept.

`.env` must exist in the repo root (Docker fails with "no such file" otherwise).
