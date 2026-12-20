# Database migrations

[Architecture](README.md) ? [Updating an installation](../setup/updating.md)

Development and Docker use the original `scripts/run-migrations.ts` script. Drizzle generates SQL from the TypeScript models; the script reconciles that SQL with the configured PostgreSQL database and schema, then applies exported schema SQL for triggers and constraints.

## Development

Docker startup prints a short migration summary. Warnings and errors remain visible. For detailed output, run `docker compose run --rm sheetconnect migrate --verbose`, or set `MIGRATION_VERBOSE=true` in `.env`.

Set your connection in `.env` using `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `DB_SSL`.

`PROJECT_ENVIRONMENT=PRODUCTION` selects `DB_SCHEMA_NAME_PROD`; other values select `DB_SCHEMA_NAME_DEV`. Both default to `public`.

After editing models in `src/lib/drizzle/schema/`:

```sh
npm run db:generate
npm run db:migrate
```

`db:generate` is Drizzle Kit directly. `db:migrate` runs the original TypeScript migration script. Generated SQL lives in `drizzle/migrations/`.

## Docker

`docker compose up -d` generates a fresh full-schema SQL snapshot at runtime using the supplied environment, then applies it with the same migration script before starting the server. The image includes Drizzle Kit, its dependencies, and the TS model files. Development migration filenames and snapshots are not required inside the image.

For an explicit migration:

```sh
docker compose run --rm --no-deps sheetconnect migrate
```

The generated snapshot lives in a temporary container directory and is removed afterwards. Database credentials and schema names come from runtime environment variables, not image build settings.

## Existing data and updates

The script creates missing tables and adds missing columns. Repeated runs reconcile existing tables. A database advisory lock serializes concurrent runs. Keep `DRIZZLE_DROP_LEGACY_COLUMNS=false` to preserve DB-only columns and tables; safety backups remain enabled by default.

There is no additional numbered-history journal, fixed baseline filename, or SQL checksum layer. Old journal tables from the previous implementation are left untouched. The reconciler is not an all-or-nothing transaction across the entire database: back up before updates and review type changes or destructive changes.

User-created sheets, form fields, and cells are application data. They stay in the database during image replacement. PostgreSQL major upgrades and file-storage changes are separate operations.
