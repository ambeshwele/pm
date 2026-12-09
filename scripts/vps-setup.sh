#!/usr/bin/env bash
# One-time (re-runnable) setup of Kanban Studio on the shared VPS. Run as root from the
# cloned repo (see docs/DEPLOY.md):
#
#   cd /var/www/pm && ./scripts/vps-setup.sh
#
#   1. checks Docker, .env and that PORT is free, then runs the first deploy
#   2. writes the nginx site (DOMAIN -> 127.0.0.1:PORT), HTTP only until a certificate exists
#   3. gets a Let's Encrypt certificate with certbot once DNS reaches this server,
#      then switches the site to HTTPS with HTTP -> HTTPS redirect
#   4. installs cron: auto-deploy every 5 minutes, database backup daily at 03:30
#   5. writes the vps-platform discovery header (.deploy.sh)
#
# Env overrides: DOMAIN (pm.a4gtm.com), CERT_EMAIL (contact@a4teams.com)
set -euo pipefail

cd "$(dirname "$0")/.."
APP_DIR="$(pwd)"
APP_NAME="pm"
DOMAIN="${DOMAIN:-pm.a4gtm.com}"
CERT_EMAIL="${CERT_EMAIL:-contact@a4teams.com}"
VHOST="/etc/nginx/sites-available/$APP_NAME"
CERT_DIR="/etc/letsencrypt/live/$DOMAIN"

say() { echo "[setup] $*"; }
[[ $EUID -eq 0 ]] || { echo "Run as root." >&2; exit 1; }
command -v docker >/dev/null && docker compose version >/dev/null \
  || { echo "Docker with the Compose plugin is required." >&2; exit 1; }

# --- Settings checks -------------------------------------------------------------
[[ -f .env ]] || { echo ".env missing in $APP_DIR (create it, mode 600; see docs/DEPLOY.md)" >&2; exit 1; }
chmod 600 .env
for name in ANTHROPIC_API_KEY APP_USERNAME APP_PASSWORD SESSION_SECRET PORT; do
  grep -qE "^$name=.+" .env || { echo "$name missing in .env" >&2; exit 1; }
done
PORT="$(sed -n 's/^PORT=//p' .env | tail -1)"

# Port guard: refuse a port that another site already uses.
if grep -Rqs "127.0.0.1:$PORT;" /etc/nginx/sites-enabled/ && ! grep -qs "127.0.0.1:$PORT;" "$VHOST"; then
  echo "Port $PORT is used by another nginx site; pick another PORT in .env." >&2; exit 1
fi
if ss -tln | grep -q ":$PORT " && ! docker compose ps --status running -q app 2>/dev/null | grep -q .; then
  echo "Port $PORT already has a listener that is not $APP_NAME; pick another PORT in .env." >&2; exit 1
fi

# --- First deploy ------------------------------------------------------------------
say "deploying"
mkdir -p backups && chmod 700 backups
./scripts/vps-deploy.sh --force

# --- nginx site ----------------------------------------------------------------------
LIMIT_CONF="/etc/nginx/conf.d/$APP_NAME-login-limit.conf"
REALIP_CONF="/etc/nginx/snippets/$APP_NAME-cloudflare-realip.conf"

# Login rate limit per client IP: 10 a minute with a burst of 5, then 429.
write_limit_zone() {
  echo "limit_req_zone \$binary_remote_addr zone=${APP_NAME}login:10m rate=10r/m;" > "$LIMIT_CONF"
}

# The domain is proxied by Cloudflare, so the client IP comes from CF-Connecting-IP, trusted
# only from Cloudflare's own ranges. Keeps the previous file if the ranges cannot be fetched.
write_realip() {
  local v4 v6 tmp
  v4="$(curl -fsS --max-time 10 https://www.cloudflare.com/ips-v4)" || v4=""
  v6="$(curl -fsS --max-time 10 https://www.cloudflare.com/ips-v6)" || v6=""
  if [[ -z "$v4" || -z "$v6" ]]; then
    [[ -f "$REALIP_CONF" ]] && return 0
    echo "Could not fetch Cloudflare IP ranges and $REALIP_CONF does not exist." >&2; exit 1
  fi
  tmp="$(mktemp)"
  {
    echo "# Cloudflare ranges, written by $APP_DIR/scripts/vps-setup.sh $(date -u +%F)"
    printf '%s\n' $v4 $v6 | sed 's/^/set_real_ip_from /; s/$/;/'
    echo "real_ip_header CF-Connecting-IP;"
  } > "$tmp"
  install -m 644 "$tmp" "$REALIP_CONF"; rm -f "$tmp"
}

proxy_lines() {
  cat <<EOF
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
EOF
}

proxy_block() {
  echo "    include $REALIP_CONF;"
  echo "    client_max_body_size 1m;"
  echo
  echo "    location = /api/auth/login {"
  echo "        limit_req zone=${APP_NAME}login burst=5 nodelay;"
  echo "        limit_req_status 429;"
  proxy_lines
  echo "    }"
  echo
  echo "    location / {"
  proxy_lines
  echo "        # AI chat replies can take a while."
  echo "        proxy_read_timeout 120s;"
  echo "    }"
}

# Answers on every server block so setup can tell the domain reaches THIS site,
# whether DNS points here directly or through the Cloudflare proxy.
probe_block() {
  echo "    location = /.well-known/pm-origin { default_type text/plain; return 200 \"pm-origin\\n\"; }"
}

ssl_lines() {
  echo "    ssl_certificate $CERT_DIR/fullchain.pem;"
  echo "    ssl_certificate_key $CERT_DIR/privkey.pem;"
  [[ -f /etc/letsencrypt/options-ssl-nginx.conf ]] && echo "    include /etc/letsencrypt/options-ssl-nginx.conf;"
  [[ -f /etc/letsencrypt/ssl-dhparams.pem ]] && echo "    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;"
  return 0
}

write_vhost() {
  local tmp; tmp="$(mktemp)"
  if [[ -f "$CERT_DIR/fullchain.pem" ]]; then
    {
      echo "# Kanban Studio ($DOMAIN) - written by scripts/vps-setup.sh; edits are overwritten when it runs."
      echo "server {"
      echo "    listen 80;"
      echo "    listen [::]:80;"
      echo "    server_name $DOMAIN;"
      probe_block
      echo "    location / { return 301 https://$DOMAIN\$request_uri; }"
      echo "}"
      echo
      echo "server {"
      echo "    listen 443 ssl http2;"
      echo "    listen [::]:443 ssl http2;"
      echo "    server_name $DOMAIN;"
      ssl_lines
      probe_block
      echo "    add_header Strict-Transport-Security \"max-age=31536000\" always;"
      echo "    access_log /var/log/nginx/$APP_NAME.access.log;"
      echo "    error_log /var/log/nginx/$APP_NAME.error.log;"
      echo
      proxy_block
      echo "}"
    } > "$tmp"
  else
    {
      echo "# Kanban Studio ($DOMAIN) - HTTP only until the Let's Encrypt certificate exists."
      echo "server {"
      echo "    listen 80;"
      echo "    listen [::]:80;"
      echo "    server_name $DOMAIN;"
      probe_block
      echo "    access_log /var/log/nginx/$APP_NAME.access.log;"
      echo "    error_log /var/log/nginx/$APP_NAME.error.log;"
      echo
      proxy_block
      echo "}"
    } > "$tmp"
  fi

  # Never leave the shared nginx broken: keep the old files and restore them if the test fails.
  local saved f
  saved="$(mktemp -d)"
  for f in "$VHOST" "$LIMIT_CONF" "$REALIP_CONF"; do
    [[ -f "$f" ]] && cp "$f" "$saved/$(basename "$f")"
  done
  write_limit_zone
  write_realip
  install -m 644 "$tmp" "$VHOST"; rm -f "$tmp"
  ln -sf "$VHOST" "/etc/nginx/sites-enabled/$APP_NAME"
  if ! nginx -t 2>/tmp/pm-nginx-test.log; then
    cat /tmp/pm-nginx-test.log >&2
    for f in "$VHOST" "$LIMIT_CONF" "$REALIP_CONF"; do
      if [[ -f "$saved/$(basename "$f")" ]]; then cp "$saved/$(basename "$f")" "$f"; else rm -f "$f"; fi
    done
    [[ -f "$VHOST" ]] || rm -f "/etc/nginx/sites-enabled/$APP_NAME"
    rm -rf "$saved"
    echo "nginx config test failed; previous config restored, nginx not reloaded" >&2
    exit 1
  fi
  rm -rf "$saved"
  systemctl reload nginx
}

write_vhost
say "nginx site written ($( [[ -f $CERT_DIR/fullchain.pem ]] && echo https || echo http only ))"

# --- TLS: Let's Encrypt (certbot), only once DNS reaches this server ------------------
MY_IPS=" $(hostname -I 2>/dev/null) "
dns_points_here() {
  local ip
  for ip in $(getent ahostsv4 "$1" | awk '{print $1}' | sort -u); do
    [[ "$MY_IPS" == *" $ip "* ]] && return 0
  done
  return 1
}
reaches_here() { [[ "$(curl -fs --max-time 10 "http://$1/.well-known/pm-origin" 2>/dev/null)" == "pm-origin" ]]; }

if [[ ! -f "$CERT_DIR/fullchain.pem" ]]; then
  if ! dns_points_here "$DOMAIN" && ! reaches_here "$DOMAIN"; then
    say "DNS for $DOMAIN does not reach this server yet; skipping certificate. Re-run this script once it does."
  else
    say "requesting Let's Encrypt certificate for $DOMAIN"
    certbot certonly --nginx --non-interactive --agree-tos -m "$CERT_EMAIL" \
      -d "$DOMAIN" --deploy-hook "systemctl reload nginx"
    write_vhost
    say "https enabled"
  fi
fi

# --- Cron: auto-deploy every 5 min + daily database backup (03:30, keeps 14) ---------
cat > /etc/cron.d/$APP_NAME <<CRON
# Kanban Studio (written by scripts/vps-setup.sh)
*/5 * * * * root cd $APP_DIR && /bin/bash -lc ./scripts/vps-deploy.sh >> /var/log/$APP_NAME-deploy.log 2>&1
30 3 * * * root cd $APP_DIR && BACKUP_DIR=$APP_DIR/backups ./scripts/backup.sh >> $APP_DIR/backups/backup.log 2>&1
CRON
chmod 644 /etc/cron.d/$APP_NAME
say "cron installed: auto-deploy every 5 min (log /var/log/$APP_NAME-deploy.log), backup daily 03:30"

# --- Platform discovery header (vps-platform convention) --------------------------
cat > "$APP_DIR/.deploy.sh" <<HDR
#!/usr/bin/env bash
# platform:name=$APP_NAME
# platform:port=$PORT
# platform:domain=$DOMAIN
#
# Written by scripts/vps-setup.sh. Deploys normally happen by pushing to origin/main
# (cron runs scripts/vps-deploy.sh every 5 minutes); this runs one immediately.
set -euo pipefail
cd "$APP_DIR"
exec ./scripts/vps-deploy.sh --force
HDR
chmod 755 "$APP_DIR/.deploy.sh"

say "done: http$( [[ -f $CERT_DIR/fullchain.pem ]] && echo s)://$DOMAIN"
