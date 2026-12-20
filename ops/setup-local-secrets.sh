#!/usr/bin/env bash
# Prepare local-only environment and Docker secret files for docker-compose.yml.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
umask 077

command -v openssl >/dev/null 2>&1 || { echo "openssl is required" >&2; exit 1; }

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "Created .env from .env.example"
fi

mkdir -p secrets ops/pgbouncer

if [[ ! -s secrets/db_password ]]; then
  openssl rand -hex 32 > secrets/db_password
  echo "Created secrets/db_password"
fi
DB_PASSWORD="$(cat secrets/db_password)"
if [[ -z "$DB_PASSWORD" ]]; then
  echo "secrets/db_password is empty" >&2
  exit 1
fi

if [[ ! -s secrets/database_url ]]; then
  printf 'postgres://mujtama:%s@pgbouncer:5432/mujtama' "$DB_PASSWORD" > secrets/database_url
  echo "Created secrets/database_url"
fi
if grep -Eq '^[[:space:]]*PI_ENABLED=1([[:space:]]|$)' .env; then
  if [[ ! -s secrets/pi_api_key || "$(cat secrets/pi_api_key)" == "disabled" ]]; then
    echo "PI_ENABLED=1 requires a real value in secrets/pi_api_key" >&2
    exit 1
  fi
elif [[ ! -s secrets/pi_api_key ]]; then
  printf 'disabled' > secrets/pi_api_key
  echo "Created placeholder secrets/pi_api_key (Pi remains disabled)"
fi
if [[ ! -s secrets/backup_passphrase ]]; then
  openssl rand -hex 32 > secrets/backup_passphrase
  echo "Created secrets/backup_passphrase"
fi
if [[ ! -s secrets/turn_secret ]]; then
  openssl rand -hex 32 > secrets/turn_secret
  echo "Created secrets/turn_secret"
fi

# Keep PgBouncer's password aligned with the Postgres Docker secret.
printf 'DB_PASSWORD=%s\n' "$DB_PASSWORD" > ops/pgbouncer/pgbouncer.env
chmod 600 .env secrets/* ops/pgbouncer/pgbouncer.env

echo "Local secret files are ready. Keep them private and never commit them."
echo "Review .env and ops/README.md before running docker compose."
