# PgBouncer local environment

The Compose stack reads `ops/pgbouncer/pgbouncer.env` as a local-only environment file. It is ignored by Git.

For a complete first-time setup of `.env`, PgBouncer credentials, and Docker secret files, run from the repository root:

```sh
bash ops/setup-local-secrets.sh
```

The script creates missing local files only. It does not overwrite an existing database password, Pi API key, backup passphrase, TURN secret, or `.env`. Review `ops/README.md` before starting the Compose stack.
