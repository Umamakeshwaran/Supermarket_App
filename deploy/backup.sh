#!/usr/bin/env bash
# Consistent copy of the live SQLite database plus uploaded photos, kept for 14 days.
set -euo pipefail
DEST=/var/backups/mpmart
TS=$(date +%Y%m%d-%H%M%S)
cd /opt/mpmart
docker compose exec -T mpmart node -e "
  const { DatabaseSync } = require('node:sqlite');
  new DatabaseSync('/data/freshmart.db').exec(\"VACUUM INTO '/data/backup-$TS.db'\");
"
CID=$(docker compose ps -q mpmart)
docker cp "$CID:/data/backup-$TS.db" "$DEST/mpmart-$TS.db"
docker compose exec -T mpmart rm -f "/data/backup-$TS.db"
docker cp "$CID:/data/uploads" - | gzip > "$DEST/uploads-$TS.tar.gz"
find "$DEST" -type f -mtime +14 -delete
echo "$(date -Is) backup ok: mpmart-$TS.db"
