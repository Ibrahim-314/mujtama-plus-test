# PgBouncer local secrets

The Compose stack reads `ops/pgbouncer/pgbouncer.env` as a local-only environment file. It is intentionally ignored by Git.

## First-time setup

1. Copy `pgbouncer.env.example` to `pgbouncer.env`.
2. Set `DB_PASSWORD` to the same strong password stored in `secrets/db_password`.
3. Create the other files referenced by the Compose secrets section under the root `secrets/` directory.
4. Keep both `ops/pgbouncer/pgbouncer.env` and `secrets/` out of Git. The repository ignore rules now do this.

Example copy command:

```sh
cp ops/pgbouncer/pgbouncer.env.example ops/pgbouncer/pgbouncer.env
```

The example value is a placeholder and must be replaced before running the stack. Never use the example value in a real environment.
