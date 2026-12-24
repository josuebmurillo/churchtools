#!/bin/sh
# Respaldo diario automático: corre dentro del servicio db-backup de docker-compose.
#
# Cada 10 minutos revisa si ya hay respaldo de hoy. Si no lo hay y ya pasó la hora indicada
# (BACKUP_HOUR, hora local de TZ), hace uno con pg_dump y borra los más viejos (BACKUP_KEEP).
# Si el equipo estuvo apagado a esa hora, el respaldo se hace apenas vuelva a encender.
#
#   BACKUP_HOUR=3   BACKUP_KEEP=14   BACKUP_ONCE=1 (un solo respaldo y termina; para probar)
#
# Además copia los archivos subidos (PDF y multipistas) a /backups/archivos: solo los nuevos o
# cambiados. Lo que se borra en la app pasa a /backups/archivos/_borrados/<día> y se conserva
# BACKUP_KEEP_DELETED_DAYS días (30). BACKUP_FILES=0 lo desactiva.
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

FILES_DIR="$DIR/archivos"
KEEP_DELETED="${BACKUP_KEEP_DELETED_DAYS:-30}"
case "$KEEP_DELETED" in ''|*[!0-9]*) echo "BACKUP_KEEP_DELETED_DAYS debe ser un número" >&2; exit 2 ;; esac

# Copia una carpeta: $1 origen, $2 nombre. Los archivos en proceso (.uploads) no se copian.
mirror() {
  src="$1"
  name="$2"
  dest="$FILES_DIR/$name"
  # Sin el volumen montado no se toca la copia: una carpeta ausente no es "todo borrado".
  [ -d "$src" ] || { echo "$(date '+%F %T') No está $src: no se copian $name" >&2; return 1; }
  mkdir -p "$dest"
  (cd "$src" && find . -type f ! -path '*/.uploads/*' | sort) >/tmp/src.txt
  (cd "$dest" && find . -type f ! -name '*.partial' | sort) >/tmp/dest.txt
  if [ ! -s /tmp/src.txt ] && [ -s /tmp/dest.txt ]; then
    echo "$(date '+%F %T') $name está vacío y la copia no: se conserva la copia sin cambios" >&2
    return 1
  fi
  copied=0
  while IFS= read -r file; do
    if [ ! -f "$dest/$file" ] || [ "$src/$file" -nt "$dest/$file" ] \
      || [ "$(stat -c %s "$src/$file")" != "$(stat -c %s "$dest/$file")" ]; then
      mkdir -p "$(dirname "$dest/$file")"
      if cp -p "$src/$file" "$dest/$file.partial"; then
        mv "$dest/$file.partial" "$dest/$file"
        copied=$((copied + 1))
      else
        rm -f "$dest/$file.partial"
        echo "$(date '+%F %T') No se pudo copiar $name/$file" >&2
        return 1
      fi
    fi
  done </tmp/src.txt
  removed=0
  trash="$FILES_DIR/_borrados/$(date +%Y%m%d)/$name"
  # Líneas que solo están en la copia: ya no existen en la app.
  grep -Fxv -f /tmp/src.txt /tmp/dest.txt >/tmp/gone.txt || true
  while IFS= read -r file; do
    mkdir -p "$(dirname "$trash/$file")"
    mv -f "$dest/$file" "$trash/$file"
    removed=$((removed + 1))
  done </tmp/gone.txt
  echo "$(date '+%F %T') Archivos de $name al día: $copied copiados, $removed movidos a _borrados"
}

backup_files() {
  [ "${BACKUP_FILES:-1}" = "0" ] && return 0
  result=0
  mirror "${PDFS_DIR:-/files/pdfs}" pdfs || result=1
  mirror "${MULTITRACKS_DIR:-/files/multitracks}" multipistas || result=1
  limit="$(date -d "@$(($(date +%s) - KEEP_DELETED * 86400))" +%Y%m%d)"
  for day in "$FILES_DIR"/_borrados/[0-9]*; do
    [ -d "$day" ] || continue
    if [ "$(basename "$day")" -lt "$limit" ]; then rm -rf "$day"; fi
  done
  return "$result"
}

mkdir -p "$DIR"
if [ "${BACKUP_ONCE:-}" = "1" ]; then
  status=0
  backup || status=1
  backup_files || status=1
  exit "$status"
fi

files_day=""

echo "$(date '+%F %T') Respaldo diario de $DB a partir de las $HOUR:00, conserva $KEEP"
while true; do
  today="$(date +%Y%m%d)"
  now_hour="$(date +%H | sed 's/^0//')"
  if ! ls "$DIR/$DB-$today"-*.dump >/dev/null 2>&1 && [ "${now_hour:-0}" -ge "$HOUR" ]; then
    backup || true
  fi
  if [ "$files_day" != "$today" ] && [ "${now_hour:-0}" -ge "$HOUR" ]; then
    if backup_files; then files_day="$today"; fi
  fi
  sleep 600
done
