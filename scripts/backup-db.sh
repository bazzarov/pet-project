#!/usr/bin/env bash
set -euo pipefail

# LeadPulse PostgreSQL Backup Script
# Supports direct DIRECT_URL/DATABASE_URL (e.g. Supabase) or Docker Compose `db` service.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-${REPO_ROOT}/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
MODE="auto"
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: ./scripts/backup-db.sh [OPTIONS]

Options:
  --mode <auto|direct|docker>  Backup target mode (default: auto)
  --output-dir <dir>           Output directory (default: ./backups)
  --retention-days <days>      Delete backups older than N days (default: 14)
  --dry-run                    Validate configuration and print planned actions
  -h, --help                   Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      MODE="${2:-}"
      shift 2
      ;;
    --output-dir)
      BACKUP_DIR="${2:-}"
      shift 2
      ;;
    --retention-days)
      RETENTION_DAYS="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if ! [[ "${RETENTION_DAYS}" =~ ^[0-9]+$ ]]; then
  echo "ERROR: BACKUP_RETENTION_DAYS must be a non-negative integer." >&2
  exit 1
fi

load_env_var_if_unset() {
  local key="$1"
  local env_file="$2"
  if [[ -n "${!key:-}" || ! -f "${env_file}" ]]; then
    return
  fi
  local line
  line="$(grep -E "^${key}=" "${env_file}" | tail -n 1 || true)"
  if [[ -n "${line}" ]]; then
    local val="${line#*=}"
    val="${val%\"}"
    val="${val#\"}"
    val="${val%\'}"
    val="${val#\'}"
    export "${key}=${val}"
  fi
}

# Read connection variables safely without executing arbitrary shell code from .env
for env_file in "${REPO_ROOT}/.env.local" "${REPO_ROOT}/.env"; do
  load_env_var_if_unset "DIRECT_URL" "${env_file}"
  load_env_var_if_unset "DATABASE_URL" "${env_file}"
  load_env_var_if_unset "POSTGRES_USER" "${env_file}"
  load_env_var_if_unset "POSTGRES_DB" "${env_file}"
done

RAW_DB_URL="${DIRECT_URL:-${DATABASE_URL:-}}"
# Strip Prisma/Drizzle query hints such as ?schema=public that pg_dump's libpq rejects
SANITIZED_DB_URL="$(printf '%s' "${RAW_DB_URL}" | sed -E 's/([?&])schema=[^&]*&?/\1/g; s/[?&]$//')"

if [[ "${MODE}" == "auto" ]]; then
  if [[ -n "${SANITIZED_DB_URL}" ]] && command -v pg_dump >/dev/null 2>&1; then
    MODE="direct"
  else
    MODE="docker"
  fi
fi

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/leadpulse_${TIMESTAMP}.dump"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"

if [[ "${DRY_RUN}" -eq 1 ]]; then
  echo "[dry-run] mode=${MODE} backup_file=${BACKUP_FILE} retention_days=${RETENTION_DAYS}"
  exit 0
fi

umask 077
mkdir -p "${BACKUP_DIR}"

if [[ "${MODE}" == "direct" ]]; then
  if [[ -z "${SANITIZED_DB_URL}" ]]; then
    echo "ERROR: DIRECT_URL or DATABASE_URL is required for direct backup mode." >&2
    exit 1
  fi
  if ! command -v pg_dump >/dev/null 2>&1; then
    echo "ERROR: pg_dump is not installed in PATH." >&2
    exit 1
  fi

  echo "Creating PostgreSQL custom-format backup via direct connection..."
  pg_dump \
    --format=custom \
    --no-owner \
    --no-privileges \
    --compress=6 \
    --file="${BACKUP_FILE}" \
    "${SANITIZED_DB_URL}"

  if command -v pg_restore >/dev/null 2>&1; then
    pg_restore --list "${BACKUP_FILE}" >/dev/null
  fi
elif [[ "${MODE}" == "docker" ]]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "ERROR: docker is not installed in PATH." >&2
    exit 1
  fi

  PG_USER="${POSTGRES_USER:-postgres}"
  PG_DB="${POSTGRES_DB:-leadpulse}"

  echo "Creating PostgreSQL custom-format backup from Docker Compose service 'db'..."
  docker compose -f "${REPO_ROOT}/docker-compose.yml" exec -T db \
    pg_dump \
      -U "${PG_USER}" \
      -d "${PG_DB}" \
      --format=custom \
      --no-owner \
      --no-privileges \
      --compress=6 \
    > "${BACKUP_FILE}"

  docker compose -f "${REPO_ROOT}/docker-compose.yml" exec -T db \
    pg_restore --list < "${BACKUP_FILE}" >/dev/null
else
  echo "ERROR: Invalid mode '${MODE}'. Expected auto, direct, or docker." >&2
  exit 1
fi

if [[ ! -s "${BACKUP_FILE}" ]]; then
  echo "ERROR: Backup file is empty: ${BACKUP_FILE}" >&2
  rm -f "${BACKUP_FILE}"
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${BACKUP_FILE}" > "${CHECKSUM_FILE}"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "${BACKUP_FILE}" > "${CHECKSUM_FILE}"
fi

if [[ "${RETENTION_DAYS}" -gt 0 ]]; then
  find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name 'leadpulse_*.dump' -o -name 'leadpulse_*.dump.sha256' \) -mtime +"${RETENTION_DAYS}" -delete
fi

echo "Backup completed: ${BACKUP_FILE}"
