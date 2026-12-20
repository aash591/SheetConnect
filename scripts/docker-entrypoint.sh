#!/bin/sh
set -eu

case "${1:-serve}" in
  serve)
    shift || true
    if [ -z "${JWT_SECRET:-}" ]; then
      JWT_SECRET="$(node /app/maintenance/runtime-secret.cjs)"
      export JWT_SECRET
    fi
    if [ "${DB_SKIP_MIGRATIONS:-false}" != "true" ]; then
      /app/docker-migrate.sh &
      migration_pid=$!
      trap 'kill -TERM "$migration_pid" 2>/dev/null || true' TERM INT
      wait "$migration_pid"
      trap - TERM INT
    fi
    node /app/maintenance/seed-example.cjs
    exec node /app/server.js "$@"
    ;;
  migrate)
    shift
    exec /app/docker-migrate.sh "$@"
    ;;
  create-admin)
    shift
    exec node /app/maintenance/create-admin.cjs "$@"
    ;;
  seed-example)
    shift
    exec node /app/maintenance/seed-example.cjs "$@"
    ;;
  generate-jwt-secret)
    shift
    exec node /app/maintenance/generate-jwt-secret.mjs "$@"
    ;;
  help|--help|-h)
    printf '%s\n' 'Usage: image [serve|migrate|create-admin|seed-example|generate-jwt-secret]' \
      'Maintenance commands use the same database environment as the app.'
    ;;
  *)
    exec "$@"
    ;;
esac
