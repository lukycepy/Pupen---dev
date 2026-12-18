#!/usr/bin/env bash
# Záloha konfigurace serveru (Nginx, PM2, crontab, .env) do jednoho šifrovaného archivu.
# Použití: BACKUP_KEY=... BACKUP_DIR=/var/backups/pupen ./backup-config.sh
set -euo pipefail
: "${BACKUP_KEY:?nastavte BACKUP_KEY}"
OUT="${BACKUP_DIR:-/var/backups/pupen}"
APP="${APP_DIR:-$(cd "$(dirname "$0")/../../.." && pwd)}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT" "$TMP/cfg"
[ -d /etc/nginx ] && cp -a /etc/nginx/sites-available /etc/nginx/nginx.conf "$TMP/cfg/" 2>/dev/null || true
crontab -l > "$TMP/cfg/crontab.txt" 2>/dev/null || true
command -v pm2 >/dev/null && pm2 save >/dev/null 2>&1 && cp -a "$HOME/.pm2/dump.pm2" "$TMP/cfg/" 2>/dev/null || true
for f in .env .env.local; do [ -f "$APP/$f" ] && cp -a "$APP/$f" "$TMP/cfg/$f"; done
tar -C "$TMP" -czf "$TMP/cfg.tgz" cfg
openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_KEY -in "$TMP/cfg.tgz" -out "$OUT/config-$STAMP.tgz.enc"
chmod 600 "$OUT/config-$STAMP.tgz.enc"
find "$OUT" -name 'config-*.tgz.enc' -mtime +30 -delete
echo "OK $OUT/config-$STAMP.tgz.enc"
