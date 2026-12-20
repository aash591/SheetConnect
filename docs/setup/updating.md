# Updating SheetConnect

[Setup guide](README.md) · [Migration development](../architecture/migrations.md)

Updates keep your existing PostgreSQL and file volumes. The new image generates SQL from its TypeScript models using your runtime database/schema settings. The original migration script reconciles new columns and tables before the app starts. User-created sheets, columns, and cell values remain in the database.

## 1. Back up

Stop the app while taking the database backup. Keep PostgreSQL running:

```sh
docker compose stop sheetconnect
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/sheetconnect-backup.dump'
docker compose cp postgres:/tmp/sheetconnect-backup.dump ./sheetconnect-backup.dump
```

Keep a backup for each release. Back up `./uploads`, `.env`, and the `app_config` volume too. For an external database, use its backup tools instead.

## 2. Update the app

For an external database, use `docker compose -f docker-compose.external.yml` in the app commands below, and take the database backup through your PostgreSQL provider or tools.

For a published image containing this migration system, set `SHEETCONNECT_IMAGE` in `.env` to the new release tag:

```sh
docker compose pull sheetconnect
docker compose up -d --no-deps sheetconnect
docker compose logs -f sheetconnect
```

For a source checkout instead:

```sh
git pull
docker compose build sheetconnect
docker compose up -d --no-deps sheetconnect
```

For a versioned release build, set `VER` in `.env` and run `npm run build:docker`. After a successful build, the script updates the default image tag in both Compose files, plus `VER` and `SHEETCONNECT_IMAGE` in Compose's `.env`, to match the built image. Then run `docker compose up -d --no-build sheetconnect`. `npm run push` uploads that same versioned tag.

The migration runner takes a database lock and reconciles the freshly generated schema with existing tables. Restarts repeat this check using the original script. These commands update only SheetConnect; PostgreSQL major-version upgrades are a separate operation.

## If an update fails

The new server does not start when migration fails. Stop the app and inspect its logs:

```sh
docker compose stop sheetconnect
docker compose logs --tail 100 sheetconnect
```

Some schema changes may already have been applied before an error. Correct the underlying problem or use a fixed release, then start the app again. The original reconciler does not wrap the entire upgrade in a single transaction.

Switching to an older image does not undo database changes. To roll back an incompatible update, restore the matching database/files backup and the matching app version.

Keep `DRIZZLE_DROP_LEGACY_COLUMNS=false`. Never use `docker compose down -v` as an update step: it deletes the database and generated-secret volumes.
