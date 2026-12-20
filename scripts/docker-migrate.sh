#!/bin/sh
set -eu

verbose="${MIGRATION_VERBOSE:-false}"
for argument in "$@"; do
  case "$argument" in
    --env=*) export PROJECT_ENVIRONMENT="${argument#--env=}" ;;
    --verbose) verbose=true ;;
  esac
done

# A fresh full-schema generation avoids carrying a development database's
# snapshots or namespace into another installation. Only the original runner
# writes to PostgreSQL; it reconciles the generated SQL with existing tables.
migration_dir="$(mktemp -d /app/runtime-migrations/run.XXXXXX)"
trap 'case "$migration_dir" in /app/runtime-migrations/run.*) rm -rf "$migration_dir" ;; esac' EXIT
export DRIZZLE_MIGRATIONS_FOLDER="${migration_dir#/app/}"

# Normal startup prints a summary; warnings/errors still go straight to stderr.
# Keep stdout for diagnostics if a command fails, without hiding its exit status.
run_step() {
  if [ "$verbose" = true ]; then
    "$@"
  elif "$@" > "$migration_dir/details.log"; then
    :
  else
    status=$?
    cat "$migration_dir/details.log" >&2
    return "$status"
  fi
}

echo 'Preparing database schema...'
run_step node /app/node_modules/drizzle-kit/bin.cjs generate --config=/app/drizzle.config.ts

found=false
for file in "$migration_dir"/*.sql; do
  if [ -f "$file" ]; then found=true; break; fi
done
if [ "$found" != true ]; then
  echo 'Schema generation did not produce SQL; migration stopped.' >&2
  exit 1
fi
run_step node /app/maintenance/migrate.cjs "$@"
echo 'Database migrations completed successfully.'
