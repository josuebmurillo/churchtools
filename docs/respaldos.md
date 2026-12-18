# Respaldos

## Respaldo diario automático

El servicio `db-backup` de `docker-compose.yml` hace un respaldo de `church_db` cada día y conserva los 14 más recientes. Arranca con el resto del stack (`docker compose up -d`).

- Revisa cada 10 minutos si ya hay respaldo de hoy. Si no lo hay y ya pasó la hora `BACKUP_HOUR` (3 a. m. por defecto, hora de `BACKUP_TZ`), hace uno. Si el equipo estaba apagado a esa hora, lo hace apenas vuelva a encender.
- Los archivos quedan en `BACKUP_HOST_DIR` (por defecto `backups/`) con el mismo formato que `scripts/backup_db.sh`, así que se restauran igual.
- **Copias fuera del equipo:** en `.env`, apunta `BACKUP_HOST_DIR` a una carpeta sincronizada (OneDrive, Google Drive) o a un disco externo y vuelve a correr `docker compose up -d db-backup`. Un respaldo que solo vive en el mismo disco que la base no sirve si ese disco falla.
- Ver qué hizo: `docker compose logs db-backup`. Detenerlo: `docker compose stop db-backup`.
- Código: `scripts/backup_loop.sh`. Probar un respaldo al momento, sin esperar la hora:
  `docker compose run --rm -e BACKUP_ONCE=1 db-backup`.

## Base de datos (a mano)

`scripts/backup_db.sh` guarda un respaldo de `church_db` en `backups/` (ignorada por git) y
conserva los 14 más recientes.

```sh
scripts/backup_db.sh                          # backups/church_db-AAAAMMDD-HHMMSS.dump
KEEP=30 scripts/backup_db.sh                  # conservar 30
BACKUP_DIR=/srv/respaldos scripts/backup_db.sh
```

- Usa `pg_dump` dentro del contenedor `app-db`: solo lee la base y no detiene nada.
- Formato *custom* de PostgreSQL (comprimido). Un respaldo de la base de demostración pesa unos 130 KB.
- Escribe primero un `.partial` y lo renombra al final: si falla, no queda un respaldo a medias.

### Programarlo

En el servidor (Linux), con `crontab -e`, un respaldo diario a las 3:00:

```cron
0 3 * * * cd /ruta/a/churchtools && scripts/backup_db.sh >> backups/backup.log 2>&1
```

Copia `backups/` fuera del servidor (otro disco o almacenamiento externo): un respaldo en el mismo
disco no sirve si ese disco falla.

### Restaurar

```sh
# Probar un respaldo sin tocar la base real (crea la base church_db_prueba):
scripts/restore_db.sh backups/church_db-20261217-030000.dump --into church_db_prueba

# Reemplazar church_db (pide escribir "restaurar"):
docker compose stop backend
scripts/backup_db.sh                    # respaldo del estado actual, por si acaso
scripts/restore_db.sh backups/church_db-20261217-030000.dump
docker compose start backend
```

La restauración se probó en un PostgreSQL desechable: los conteos de personas, eventos,
canciones, setlists y usuarios coinciden con la base original.

## PDFs y multipistas

Los archivos subidos viven en los volúmenes `pdfs_data` y `multitracks_data`, no en la base.
`backup_db.sh` no los copia. Para respaldarlos:

```sh
docker run --rm -v churchtools_pdfs_data:/data:ro -v "$PWD/backups":/out alpine \
  tar czf /out/pdfs-$(date +%Y%m%d).tar.gz -C /data .
docker run --rm -v churchtools_multitracks_data:/data:ro -v "$PWD/backups":/out alpine \
  tar czf /out/multitracks-$(date +%Y%m%d).tar.gz -C /data .
```

Las multipistas pueden pesar varios GB; conviene respaldarlas con menos frecuencia que la base.
