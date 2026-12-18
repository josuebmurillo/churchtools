#!/bin/sh
# Respaldo diario automático: corre dentro del servicio db-backup de docker-compose.
#
# Cada 10 minutos revisa si ya hay respaldo de hoy. Si no lo hay y ya pasó la hora indicada
# (BACKUP_HOUR, hora local de TZ), hace uno con pg_dump y borra los más viejos (BACKUP_KEEP).
# Si el equipo estuvo apagado a esa hora, el respaldo se hace apenas vuelva a encender.
#
#   BACKUP_HOUR=3   BACKUP_KEEP=14   BACKUP_ONCE=1 (un solo respaldo y termina; para probar)
#
# Usa las variables de conexión estándar de PostgreSQL: PGHOST, PGUSER, PGPASSWORD, PGDATABASE.
set -eu

DIR=/backups
HOUR="${BACKUP_HOUR:-3}"
KEEP="${BACKUP_KEEP:-14}"
DB="${PGDATABASE:-church_db}"

case "$KEEP" in ''|*[!0-9]*|0) echo "BACKUP_KEEP debe ser un número mayor que 0" >&2; exit 2 ;; esac
case "$HOUR" in ''|*[!0-9]*) echo "BACKUP_HOUR debe ser una hora de 0 a 23" >&2; exit 2 ;; esac

backup() {
  stamp="$(date +%Y%m%d-%H%M%S)"
  target="$DIR/$DB-$stamp.dump"
  # Primero a .partial: un respaldo fallido nunca queda con nombre válido.
  if ! pg_dump -d "$DB" --format=custom --no-owner >"$target.partial"; then
    rm -f "$target.partial"
    echo "$(date '+%F %T') Falló el respaldo de $DB" >&2
    return 1
  fi
  if [ "$(head -c 5 "$target.partial")" != "PGDMP" ]; then
    rm -f "$target.partial"
    echo "$(date '+%F %T') El archivo generado no parece un respaldo de PostgreSQL" >&2
    return 1
  fi
  mv "$target.partial" "$target"
  echo "$(date '+%F %T') Respaldo listo: $target ($(wc -c <"$target" | tr -d ' ') bytes)"
  count=0
  for old in $(ls -1 "$DIR/$DB"-*.dump 2>/dev/null | sort -r); do
    count=$((count + 1))
    if [ "$count" -gt "$KEEP" ]; then
      rm -f "$old"
      echo "$(date '+%F %T') Borrado por rotación: $old"
    fi
  done
}

mkdir -p "$DIR"
if [ "${BACKUP_ONCE:-}" = "1" ]; then
  backup
  exit $?
fi

echo "$(date '+%F %T') Respaldo diario de $DB a partir de las $HOUR:00, conserva $KEEP"
while true; do
  today="$(date +%Y%m%d)"
  now_hour="$(date +%H | sed 's/^0//')"
  if ! ls "$DIR/$DB-$today"-*.dump >/dev/null 2>&1 && [ "${now_hour:-0}" -ge "$HOUR" ]; then
    backup || true
  fi
  sleep 600
done
