# Scripts

Start and stop the app in Docker. Run from anywhere; the start scripts `cd` to the repo root.

- `start.sh` (Mac/Linux), `start.ps1` (Windows): build image `pm`, replace any existing `pm` container, run it detached on host port 8080 (container port 8000) with `.env` loaded and Docker volume `pm-data` mounted at `/app/data` (SQLite lives there from Part 6).
- `stop.sh`, `stop.ps1`: remove the `pm` container. The `pm-data` volume is kept.

`.env` must exist in the repo root (Docker fails with "no such file" otherwise).

## VPS deployment (pm.a4gtm.com, shared VPS 72.61.8.212; full guide in docs/DEPLOY.md)

Modelled on the A4GTM site's scripts. All run on the server from `/var/www/pm` (they `cd` to the repo root) and use `docker-compose.yml` there, which binds the app to `127.0.0.1:$PORT` (3181).

- `vps-setup.sh` (root, re-runnable): checks Docker, `.env` (required keys incl. `PORT`) and that the port is free; first deploy; writes `/etc/nginx/sites-available/pm`, `/etc/nginx/conf.d/pm-login-limit.conf` (`pmlogin` zone, 10r/m) and `/etc/nginx/snippets/pm-cloudflare-realip.conf` (Cloudflare ranges fetched from cloudflare.com, previous file kept if the fetch fails); the site rate-limits `location = /api/auth/login` (burst 5, 429) (HTTP only until a certificate exists; `nginx -t` with restore of all three files on failure, so the shared nginx is never left broken); certbot for `DOMAIN` (default `pm.a4gtm.com`) once DNS reaches the server; `/etc/cron.d/pm` (deploy every 5 min, backup 03:30); `.deploy.sh` platform header.
- `vps-deploy.sh [--force]`: `flock`; deploys only when `origin/main` moved; `docker compose build` while the old container serves, then `up -d`; health check `/api/health`; on build failure, failed `up` or failed health check resets to the previous commit, restarts it, writes `.failed-commit` (not retried until a new push). Log: `/var/log/pm-deploy.log`.
- `backup.sh`: copies the SQLite DB out of the `app` service with the `sqlite3` backup API to `$BACKUP_DIR` (default `~/pm-backups`; cron uses `/var/www/pm/backups`) as `app-YYYYMMDD-HHMMSS.db`, keeps the newest 14. Honors `COMPOSE_PROJECT_NAME` / `COMPOSE_ENV_FILES`.
