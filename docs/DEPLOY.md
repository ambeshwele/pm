# Deploying to the VPS (pm.a4gtm.com)

Kanban Studio runs on the shared VPS that already hosts a4teams.com and a4gtm.com (Ubuntu 24.04; called `<server-ip>` below), at **https://pm.a4gtm.com**. It follows the same model as the A4GTM site: push to GitHub and the server deploys itself.

## How it runs

```
Browser --HTTPS--> Cloudflare (DNS for a4gtm.com) --> nginx on the VPS (pm.a4gtm.com, Let's Encrypt)
                                                        |
                                                        v
                                     Docker container on 127.0.0.1:3181 (FastAPI + frontend)
                                                        |
                                                 pm_pm-data volume (SQLite)
```

- The repo lives at `/var/www/pm`. `docker-compose.yml` runs the app container, built on the server from the repo, bound to `127.0.0.1:3181` only (the next free port on the VPS; 3011-3171 are taken). Nothing new is exposed to the internet.
- The VPS's existing **nginx** serves `pm.a4gtm.com` and proxies to the container. **certbot** issues and renews the certificate. Both are already installed and used by the other sites.
- nginx takes the real client IP from Cloudflare's `CF-Connecting-IP` header (trusted only from Cloudflare's ranges, `/etc/nginx/snippets/pm-cloudflare-realip.conf`) and limits `/api/auth/login` to 10 attempts a minute per IP with a burst of 5 (`/etc/nginx/conf.d/pm-login-limit.conf`); more get 429 and the sign-in form says to wait a minute.
- The app runs as uid 10001 inside the container, not root. Files in the `pm_pm-data` volume must be owned by that uid (see Restore).
- `scripts/vps-deploy.sh` (cron, every 5 minutes) deploys new commits on `origin/main`. It builds the new image while the old one keeps serving, checks `/api/health`, and rolls back to the previous commit if the build fails or the new release does not start or answer. A failed commit is not retried until a new one is pushed.
- `scripts/backup.sh` (cron, daily 03:30) saves the database to `/var/www/pm/backups/app-YYYYMMDD-HHMMSS.db` on the same server and keeps the newest 14.
- Sign-in uses your own `APP_USERNAME` / `APP_PASSWORD` from `.env`, and the session cookie is HTTPS-only.

`scripts/vps-setup.sh` sets all of this up in one go and can be re-run safely. It never leaves the shared nginx broken: if `nginx -t` fails it restores the previous config and does not reload.

Local development is unchanged: `scripts/start.sh` still runs the app on http://localhost:8080.

## 1. DNS (Cloudflare)

In the Cloudflare dashboard for **a4gtm.com**, add a record:

| Type | Name | Content | Proxy status |
|---|---|---|---|
| `A` | `pm` | `<server-ip>` | **DNS only** (grey cloud) |

Start with **DNS only** so certbot can reach the server directly. Once HTTPS works you can switch it to **Proxied** (orange cloud) like a4gtm.com. With the proxy on, the zone's SSL/TLS mode must be **Full (strict)** or **Full**.

Check: `dig +short pm.a4gtm.com` prints `<server-ip>`.

## 2. Get the code onto the server

```bash
ssh root@<server-ip>
git clone https://github.com/ambeshwele/pm.git /var/www/pm
cd /var/www/pm
```

The repo is public, so no deploy key is needed. If you make it private later, add a read-only deploy key as for A4GTM.

## 3. Create `.env` on the server

```bash
nano /var/www/pm/.env
chmod 600 /var/www/pm/.env
```

```
ANTHROPIC_API_KEY=your-key
APP_USERNAME=your-username
APP_PASSWORD=a-long-unique-password
SESSION_SECRET=paste-the-output-of-openssl-rand-hex-32
PORT=3181
TURNSTILE_SITE_KEY=your-turnstile-site-key
TURNSTILE_SECRET_KEY=your-turnstile-secret-key
```

- Turnstile (login captcha): the widget for `pm.a4gtm.com` (mode **Managed**) has site key `0x4AAAAAAGmbPwYDAQd4DfK2`. Store its secret key here without pasting it anywhere else. Without both keys the captcha is off. The server accepts a token only for the `login` action and a hostname in `TURNSTILE_HOSTNAMES` (default `pm.a4gtm.com` in `docker-compose.yml`; never add `localhost` on the server).
- Anyone can sign in as `guest` / `guest` (change with `GUEST_USERNAME` / `GUEST_PASSWORD`). Each guest gets a separate board, deleted after 7 days, and 10 AI messages; all guests together get 200 AI messages a day.

- Generate `SESSION_SECRET` with `openssl rand -hex 32`. Keeping it fixed means you stay signed in across deploys.
- `.env` is never committed. `git reset --hard` in the deploy script leaves it alone.
- Set a monthly spend limit for the API key in the [Anthropic Console](https://console.anthropic.com/), since anyone who gets the password can use the AI chat.

## 4. Run the setup

```bash
cd /var/www/pm && ./scripts/vps-setup.sh
```

It checks Docker, `.env` and that port 3181 is free, runs the first deploy (the first image build takes a few minutes), writes `/etc/nginx/sites-available/pm` (plus the login rate limit zone and the Cloudflare real-IP snippet), requests the Let's Encrypt certificate once DNS reaches the server, switches the site to HTTPS, and installs `/etc/cron.d/pm`. If DNS was not ready yet, fix it and run the script again.

## 5. Check it

- https://pm.a4gtm.com loads with a valid certificate; http://pm.a4gtm.com redirects to HTTPS
- Your `APP_USERNAME` / `APP_PASSWORD` works; `user` / `password` is rejected; the Turnstile check shows on the sign-in page
- `guest` / `guest` opens a fresh sample board
- Add a card and reload: it is still there. Ask the AI chat to move it: the board updates
- `curl -m 5 http://<server-ip>:3181` fails from your computer (the app only listens on 127.0.0.1)
- The other sites (a4teams.com, a4gtm.com) still load

## Updating

Push to `main` on GitHub. Within 5 minutes the server deploys it. Watch it with:

```bash
tail -f /var/log/pm-deploy.log
```

To deploy immediately: `/var/www/pm/.deploy.sh` (same as `./scripts/vps-deploy.sh --force`).

## Backups and restore

Backups run daily at 03:30 into `/var/www/pm/backups/app-YYYYMMDD-HHMMSS.db` (log: `backups/backup.log`). Run one by hand with `cd /var/www/pm && BACKUP_DIR=backups ./scripts/backup.sh`. Backups stay on this server for now, so a lost server loses them too; to keep a copy elsewhere: `scp -r root@<server-ip>:/var/www/pm/backups ./pm-backups`.

Restore:

```bash
cd /var/www/pm
docker compose stop app
docker compose cp backups/app-YYYYMMDD-HHMMSS.db app:/app/data/app.db
# docker cp writes the file as root; the app runs as uid 10001.
docker compose run --rm --no-deps --user 0 app chown -R 10001:10001 /app/data
docker compose start app
```

## Day-to-day commands (in /var/www/pm)

| Task | Command |
|---|---|
| Status | `docker compose ps` |
| App logs | `docker compose logs -f app` |
| nginx logs | `tail -f /var/log/nginx/pm.error.log` |
| Deploy log | `tail -f /var/log/pm-deploy.log` |
| Restart | `docker compose restart` |
| Change password | Edit `APP_PASSWORD` in `.env`, then `docker compose up -d`. Existing sessions stay signed in; to sign everyone out, also set a new `SESSION_SECRET` |

Do not run `docker compose down -v`: `-v` deletes the database volume.

## Troubleshooting

- **Setup says DNS does not reach this server**: check the Cloudflare record (step 1) and wait a minute, then re-run `./scripts/vps-setup.sh`.
- **Certificate request fails while the record is Proxied**: switch it to DNS only, re-run the setup, then turn the proxy back on.
- **"required variable ... is missing a value"**: a value is missing from `.env` (step 3).
- **A push did not go live**: read `/var/log/pm-deploy.log`. A failed build or health check rolls back and records the commit in `.failed-commit`; push a fix or run `./scripts/vps-deploy.sh --force`.
- **App exits with "attempt to write a readonly database"**: files in the data volume are owned by root. Run `docker compose run --rm --no-deps --user 0 app chown -R 10001:10001 /app/data`, then `docker compose up -d`.
- **Sign-in says "Too many sign-in attempts"**: the nginx login limit; wait a minute.
- **Chat says it could not reach the AI**: check `ANTHROPIC_API_KEY` and the spend limit, then `docker compose logs app`.
- **Changing `APP_USERNAME`** starts a new, empty board for the new name and signs out sessions of the old name. The old board stays in the database under the old name.

## Removing it

```bash
cd /var/www/pm && docker compose down        # keep the data volume
rm /etc/nginx/sites-enabled/pm /etc/nginx/sites-available/pm /etc/nginx/conf.d/pm-login-limit.conf /etc/nginx/snippets/pm-cloudflare-realip.conf && nginx -t && systemctl reload nginx
rm /etc/cron.d/pm
certbot delete --cert-name pm.a4gtm.com
```

Then delete the `pm` record in Cloudflare.
