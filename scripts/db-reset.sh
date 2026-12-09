#!/usr/bin/env bash
# Recrea la base de datos local (la del DATABASE_URL_OWNER del .env),
# aplica las migraciones de la rama actual y corre el seed.
# Uso: pnpm db:reset
set -euo pipefail
cd "$(dirname "$0")/.."

set -a; source .env; set +a

DB_NAME="${DATABASE_URL_OWNER##*/}"
DB_NAME="${DB_NAME%%\?*}"

case "$DATABASE_URL_OWNER" in
  *@localhost*|*@127.0.0.1*) ;;
  *) echo "Rechazado: DATABASE_URL_OWNER no apunta a localhost." >&2; exit 1 ;;
esac

PSQL="docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1"

echo "→ Recreando base '$DB_NAME'"
$PSQL -c "DROP DATABASE IF EXISTS \"$DB_NAME\" WITH (FORCE);"
$PSQL -c "CREATE DATABASE \"$DB_NAME\" OWNER inventia_owner;"
$PSQL -c "GRANT CONNECT ON DATABASE \"$DB_NAME\" TO inventia_app;"

echo "→ Migrando"
pnpm nx run db:migrate
echo "→ Seed"
pnpm nx run db:seed
echo "✔ Base '$DB_NAME' lista"
