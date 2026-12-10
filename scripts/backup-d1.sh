#!/usr/bin/env bash
set -euo pipefail

# Export Cloudflare D1 database to a safe directory OUTSIDE the git repo
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$(cd "$PROJECT_DIR/.." && pwd)/men-note-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT_FILE="$BACKUP_DIR/men-note-d1-$STAMP.sql"

cd "$PROJECT_DIR"
echo "🍜 Exporting Cloudflare D1 (men-note-db) -> $OUT_FILE"
npx wrangler d1 export men-note-db --remote --output="$OUT_FILE"

# Keep last N days of backups
find "$BACKUP_DIR" -name "men-note-d1-*.sql" -type f -mtime "+$RETENTION_DAYS" -delete 2>/dev/null || true

echo "✅ Backup saved: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
