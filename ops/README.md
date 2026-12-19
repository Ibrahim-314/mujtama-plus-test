# Local Docker Compose setup

This guide is for the optional self-hosted stack in `docker-compose.yml`. It is separate from the Render test service.

## Prepare local configuration

From the repository root, run:

```sh
bash ops/setup-local-secrets.sh
```

The script:
- Copies `.env.example` to `.env` if it does not exist.
- Creates a random Postgres password, backup passphrase, and TURN shared secret when missing.
- Creates the internal Postgres URL used by the app through PgBouncer.
- Creates a disabled placeholder Pi API key; Pi remains disabled by the default `PI_ENABLED=0`.
- Writes the PgBouncer local environment file with the same password as the Postgres secret.
- Sets restrictive file permissions and does not overwrite existing secret files (except synchronizing the PgBouncer password line with the local Postgres password).

Then start the stack:

```sh
docker compose up -d --build
```

## Files that must remain private

| Local path | Purpose |
|---|---|
| `.env` | Application environment |
| `secrets/db_password` | Postgres database password |
| `secrets/database_url` | App connection URL through PgBouncer |
| `secrets/pi_api_key` | Pi server API key; replace the disabled placeholder only when enabling Pi |
| `secrets/backup_passphrase` | Encrypted backup passphrase |
| `secrets/turn_secret` | Shared HMAC secret for TURN credentials |
| `ops/pgbouncer/pgbouncer.env` | PgBouncer's matching database password |

The repository ignores `.env`, `secrets/`, `server/storage/`, and the local PgBouncer environment file. Do not force-add them.

## Important

- If `secrets/db_password` already exists, keep it as the source of truth. The setup script aligns `ops/pgbouncer/pgbouncer.env` with it.
- If you change the database password manually, update `secrets/database_url` to match.
- Replace `secrets/pi_api_key` with a real server API key before enabling Pi. Keep `PI_ENABLED=0` otherwise.
- The Compose secrets and environment files are not used by the Render test service.
- Rotate any credential that was ever used outside local development if it was committed or shared.
