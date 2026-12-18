#!/bin/sh
# Respaldo de la base de datos (church_db) con rotación.
#
#   scripts/backup_db.sh                 # guarda backups/church_db-AAAAMMDD-HHMMSS.dump
#   KEEP=30 scripts/backup_db.sh         # conserva los 30 más recientes (por defecto 14)
#   BACKUP_DIR=/srv/respaldos scripts/backup_db.sh
#
# Solo lee la base: usa pg_dump dentro del contenedor app-db (formato "custom", comprimido).
# Para restaurar: scripts/restore_db.sh <archivo.dump>  (ver docs/respaldos.md).
#
# Los PDFs y multipistas viven en los volúmenes pdfs_data y multitracks_data; este script no
# los copia (ver docs/respaldos.md).
set -eu

cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-backups}"
KEEP="${KEEP:-14}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="church_db"

case "$KEEP" in
  ''|*[!0-9]*|0) echo "KEEP debe ser un número mayor que 0" >&2; exit 2 ;;
esac

mkdir -p "$BACKUP_DIR"
stamp="$(date +%Y%m%d-%H%M%S)"
target="$BACKUP_DIR/$DB_NAME-$stamp.dump"
partial="$target.partial"

# Se escribe primero a .partial: si pg_dump falla, no queda un respaldo a medias con nombre válido.
if ! docker compose exec -T app-db pg_dump -U "$DB_USER" -d "$DB_NAME" --format=custom --no-owner >"$partial"; then
  rm -f "$partial"
  echo "Falló el respaldo de $DB_NAME" >&2
  exit 1
fi

# Un dump válido en formato custom empieza con "PGDMP".
if [ "$(head -c 5 "$partial")" != "PGDMP" ]; then
  rm -f "$partial"
  echo "El archivo generado no parece un respaldo de PostgreSQL" >&2
  exit 1
fi

mv "$partial" "$target"
size="$(wc -c <"$target" | tr -d ' ')"
echo "Respaldo listo: $target ($size bytes)"

# Rotación: conserva solo los $KEEP más recientes (los nombres ordenan por fecha).
count=0
for old in $(ls -1 "$BACKUP_DIR"/"$DB_NAME"-*.dump 2>/dev/null | sort -r); do
  count=$((count + 1))
  if [ "$count" -gt "$KEEP" ]; then
    rm -f "$old"
    echo "Borrado por rotación: $old"
  fi
done
