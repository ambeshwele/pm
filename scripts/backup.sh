#!/usr/bin/env bash
# Back up the SQLite database of the Docker Compose deployment (VPS).
# Writes a dated copy to BACKUP_DIR (default ~/pm-backups) and keeps the newest 14.
# Uses SQLite's backup API, so it is safe while the app is running.
set -euo pipefail
cd "$(dirname "$0")/.."

backup_dir="${BACKUP_DIR:-$HOME/pm-backups}"
mkdir -p "$backup_dir"
file="$backup_dir/app-$(date +%Y%m%d-%H%M%S).db"

docker compose exec -T app python -c "
import sqlite3
source = sqlite3.connect('data/app.db')
target = sqlite3.connect('data/backup.db')
source.backup(target)
target.close()
"
docker compose cp app:/app/data/backup.db "$file"
docker compose exec -T app rm data/backup.db
echo "Saved $file"

ls -1t "$backup_dir"/app-*.db | tail -n +15 | while read -r old; do rm -- "$old"; done
