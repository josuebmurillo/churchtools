#!/bin/sh
# Restaura un respaldo hecho con scripts/backup_db.sh.
#
#   scripts/restore_db.sh backups/church_db-20261217-030000.dump            # pide confirmación
#   scripts/restore_db.sh backups/church_db-...dump --into church_db_prueba  # a otra base, sin tocar church_db
#
# Restaurar sobre church_db REEMPLAZA todos sus datos: primero detén el backend
# (docker compose stop backend) y haz un respaldo del estado actual.
set -eu

cd "$(dirname "$0")/.."

if [ $# -lt 1 ]; then
  echo "Uso: scripts/restore_db.sh <archivo.dump> [--into <base>]" >&2
  exit 2
fi

dump="$1"
shift
target_db="church_db"
if [ "${1:-}" = "--into" ]; then
  target_db="${2:?Falta el nombre de la base después de --into}"
fi
DB_USER="${POSTGRES_USER:-postgres}"

if [ ! -f "$dump" ] || [ "$(head -c 5 "$dump")" != "PGDMP" ]; then
  echo "$dump no es un respaldo válido (formato custom de pg_dump)" >&2
  exit 1
fi

case "$target_db" in
  *[!a-zA-Z0-9_]*) echo "Nombre de base no válido: $target_db" >&2; exit 2 ;;
esac

if [ "$target_db" = "church_db" ]; then
  printf 'Esto reemplaza TODOS los datos de church_db con %s. Escribe "restaurar" para seguir: ' "$dump"
  read -r answer
  [ "$answer" = "restaurar" ] || { echo "Cancelado."; exit 1; }
  docker compose exec -T app-db dropdb -U "$DB_USER" --if-exists --force church_db
fi

docker compose exec -T app-db createdb -U "$DB_USER" "$target_db"
docker compose exec -T app-db pg_restore -U "$DB_USER" -d "$target_db" --no-owner --exit-on-error <"$dump"
echo "Restaurado en $target_db"
