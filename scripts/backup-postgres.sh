#!/usr/bin/env bash
set -euo pipefail

# Daily compressed PostgreSQL backup with retention pruning for Telpora production.
# Usage:
#   BACKUP_DIR=/var/backups/telpora RETENTION_DAYS=14 ./scripts/backup-postgres.sh
# Or against Docker Compose:
#   COMPOSE_FILE=/www/server/panel/data/compose/telpora/docker-compose.yaml ./scripts/backup-postgres.sh

BACKUP_DIR="${BACKUP_DIR:-/var/backups/telpora}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
POSTGRES_USER="${POSTGRES_USER:-telpora}"
POSTGRES_DB="${POSTGRES_DB:-telpora}"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

OUT_FILE="${BACKUP_DIR}/telpora-${TIMESTAMP}.dump.gz"

if [[ -n "${COMPOSE_FILE:-}" ]]; then
    docker compose -f "${COMPOSE_FILE}" exec -T postgres \
        pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --format=custom --no-owner \
        | gzip -9 > "${OUT_FILE}"
elif [[ -n "${DATABASE_URL:-}" ]]; then
    pg_dump "${DATABASE_URL}" --format=custom --no-owner | gzip -9 > "${OUT_FILE}"
else
    echo "error: set COMPOSE_FILE or DATABASE_URL before running backup-postgres.sh" >&2
    exit 1
fi

chmod 600 "${OUT_FILE}"
find "${BACKUP_DIR}" -type f -name 'telpora-*.dump.gz' -mtime "+${RETENTION_DAYS}" -delete

echo "Backup written to ${OUT_FILE} ($(du -h "${OUT_FILE}" | cut -f1))"
