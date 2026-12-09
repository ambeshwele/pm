#!/usr/bin/env bash
# Deploy Kanban Studio on the VPS (same model as the A4GTM / A4TEAM sites).
#
# Usage:
#   ./scripts/vps-deploy.sh          # deploy only if origin/main has new commits
#   ./scripts/vps-deploy.sh --force  # deploy regardless
#
# Safe to run from cron (installed by scripts/vps-setup.sh every 5 minutes): it exits
# quickly when there is nothing new. The new image is built while the current container
# keeps serving. If the build fails or the new container does not answer, the code goes
# back to the previous commit, the previous release is restarted, and that commit is not
# retried until a new one is pushed (or --force is used).
set -euo pipefail

cd "$(dirname "$0")/.."

# One deploy at a time (cron + a manual run must not overlap).
exec 9>/tmp/pm-deploy.lock
flock -n 9 || { echo "Another pm deploy is running; skipping"; exit 0; }

git fetch origin main --quiet
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse origin/main)

if [[ "$LOCAL" == "$REMOTE" && "${1:-}" != "--force" ]]; then
  exit 0
fi
if [[ "$(cat .failed-commit 2>/dev/null)" == "$REMOTE" && "${1:-}" != "--force" ]]; then
  exit 0
fi

echo "$(date -u +%FT%TZ) Deploying $REMOTE (was $LOCAL)"

if [[ ! -f .env ]]; then
  echo "ERROR: .env is missing. Create $(pwd)/.env (mode 600); see docs/DEPLOY.md." >&2
  exit 1
fi
chmod 600 .env
PORT="$(sed -n 's/^PORT=//p' .env | tail -1)"
PORT="${PORT:-3181}"

healthy() {
  for _ in $(seq 1 60); do
    curl -fs -o /dev/null "http://127.0.0.1:$PORT/api/health" && return 0
    sleep 1
  done
  return 1
}

restore_previous() {
  git reset --hard "$LOCAL" --quiet
  echo "$REMOTE" > .failed-commit
}

git reset --hard origin/main --quiet

if ! docker compose build --quiet; then
  echo "ERROR: build failed; restoring $LOCAL. The live site was not changed." >&2
  restore_previous
  exit 1
fi
# Confirm the new release starts and answers before calling it done. A failed `up` is
# handled like a failed health check: under set -e it would otherwise exit here with the
# code already at the new commit, and later runs would see nothing new to deploy.
if docker compose up -d --remove-orphans && healthy; then
  rm -f .failed-commit
  echo "Deployed $(git rev-parse --short HEAD) on 127.0.0.1:$PORT"
  exit 0
fi

echo "ERROR: new release did not start or answer on 127.0.0.1:$PORT; rolling back to $LOCAL." >&2
docker compose logs --tail 30 app || true
restore_previous
docker compose up -d --build
if healthy; then
  echo "Previous release $(git rev-parse --short HEAD) is serving again."
else
  echo "ERROR: previous release is not answering either; check docker compose logs app." >&2
fi
exit 1
