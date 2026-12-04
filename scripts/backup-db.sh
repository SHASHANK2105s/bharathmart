#!/usr/bin/env bash
# ==============================================================================
# TechnoMart Enterprise Database Disaster Recovery & Automated Backup Script (Linux)
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$SCRIPT_DIR/../backups}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../backend/.env}"

mkdir -p "$BACKUP_DIR"

if [[ -f "$ENV_FILE" ]]; then
  export $(grep -v '^#' "$ENV_FILE" | xargs -d '\n' || true)
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "[-] ERROR: DATABASE_URL not set in environment or $ENV_FILE"
  exit 1
fi

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
DUMP_FILE="$BACKUP_DIR/technomart_backup_${TIMESTAMP}.sql.gz"
SHA_FILE="${DUMP_FILE}.sha256"

echo "=================================================================="
echo "   TechnoMart Database Disaster Recovery & Automated Backup"
echo "=================================================================="
echo "[+] Destination: $DUMP_FILE"

if command -v pg_dump &>/dev/null; then
  pg_dump "$DATABASE_URL" | gzip -9 > "$DUMP_FILE"
  sha256sum "$DUMP_FILE" | awk '{print $1}' > "$SHA_FILE"
  SIZE_MB=$(du -m "$DUMP_FILE" | cut -f1)
  echo "[+] Backup successfully created ($SIZE_MB MB). Checksum saved to $SHA_FILE."
else
  echo "[!] pg_dump utility not found on PATH. Ensure postgresql-client is installed."
  exit 1
fi

echo "[+] Enforcing $RETENTION_DAYS-day backup rotation window..."
find "$BACKUP_DIR" -type f -name "technomart_backup_*.sql.gz*" -mtime "+$RETENTION_DAYS" -exec rm -f {} +
echo "[+] Backup cycle complete."
