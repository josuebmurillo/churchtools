# Desarrollo

## Requisitos

- Docker y Docker Compose (recomendado), o bien:
- Python 3.11, Node.js 20 y PostgreSQL 15.
- `mkcert` para certificados HTTPS locales.

## Certificados locales (HTTPS)

Los certificados no se versionan. Generarlos una vez en `frontend/certs/`:

```bash
cd frontend
mkdir -p certs && cd certs
mkcert localhost 127.0.0.1 ::1
# genera localhost+2.pem y localhost+2-key.pem; renombrar a los nombres que usa el proyecto:
mv localhost+2.pem localhost+3.pem 2>/dev/null; mv localhost+2-key.pem localhost+3-key.pem 2>/dev/null
```

Los archivos esperados son `frontend/certs/localhost+3.pem` y `frontend/certs/localhost+3-key.pem`.

## Variables de entorno

Backend:

| Variable | Por defecto | Descripción |
|---|---|---|
| `CHURCH_DATABASE_URL` | `sqlite:///./church.db` | URL de la base. En producción: PostgreSQL |
| `SECURITY_SECRET_KEY` | (obligatoria en Docker) | Clave para firmar los JWT |
| `SECURITY_TOKEN_EXPIRE_MINUTES` | `60` | Vigencia del token |
| `PDFS_STORAGE_DIR` | `/data/pdfs` | Carpeta de archivos PDF |
| `MULTITRACKS_STORAGE_DIR` | `/data/multitracks` | Carpeta de stems y audios |
| `MULTITRACKS_WHISPER_MODEL` | `base` | Modelo de transcripción para detectar secciones (`tiny`, `base` o `small`) |
| `MULTITRACKS_WHISPER_DEVICE` | auto | `cpu` o `cuda` |
| `MULTITRACKS_MAX_UNZIPPED_MB` | `6144` | Tamaño máximo del contenido de un ZIP de multipistas ya descomprimido |
| `SIGNED_URL_TTL_SECONDS` | `43200` (12 h) | Vigencia de las URL firmadas de PDF y audio |

Frontend (se fijan al compilar):

| Variable | Por defecto | Descripción |
|---|---|---|
| `VITE_APP_VARIANT` | `admin` | `admin`, `music` o `volunteers` |
| `VITE_API_BASE_URL` | `/api` | Base de la API |
| `VITE_ADMIN_APP_URL` / `VITE_MUSIC_APP_URL` / `VITE_VOLUNTEERS_APP_URL` | dirección actual | Dirección pública de cada app, para los enlaces de invitación y para mandar a cada cuenta a su app. En Docker salen de `ADMIN_APP_URL`, `MUSIC_APP_URL` y `VOLUNTEERS_APP_URL` del `.env` (por defecto `https://localhost`, `https://localhost:8443` y `https://localhost:8444`). |

## Docker

```bash
cp .env.example .env   # y definir SECURITY_SECRET_KEY
docker compose up -d --build
docker compose logs -f backend
```

La detección automática de secciones (faster-whisper, modelo `base`) viene activada y agrega unos 0,5 GB a la imagen del backend. Para quitarla: `WITH_SECTION_ANALYSIS=false` en `.env` y reconstruir. `WHISPER_MODEL` elige el modelo (`tiny`, `base` o `small`); se descarga al construir la imagen.

### Puertos y HTTPS

| Servicio | HTTP | HTTPS |
|---|---|---|
| `frontend` (administración) | 8080 → redirige a `https://localhost/` | 443 |
| `music-frontend` (músicos) | 8081 → redirige a `https://localhost:8443/` | 8443 |
| `volunteers-frontend` (voluntarios) | 8082 → redirige a `https://localhost:8444/` | 8444 |
| `backend` | 8000 | — |

`frontend/nginx.conf` es una plantilla de la imagen oficial de nginx: la variable `HTTPS_PORT` (por defecto `443`; `8443` para `music-frontend` y `8444` para `volunteers-frontend` en `docker-compose.yml`) arma la redirección. Si cambias el puerto HTTPS publicado, cambia también `HTTPS_PORT`.

## Primer usuario y cuentas nuevas

No hay usuarios por defecto. En una instalación sin cuentas, la pantalla de inicio muestra **Crear la cuenta de administración**: esa primera cuenta queda con los roles `admin` y `music` y todos los permisos.

Después nadie puede registrarse por su cuenta. Para sumar personas:

- **Administración → Usuarios → Crear usuario**: el admin pone usuario, correo y contraseña.
- **Administración → Usuarios → Invitaciones**: el admin elige vistas y módulos y obtiene un enlace de un solo uso para enviar por WhatsApp o correo. La persona elige su contraseña. Detalles en [permisos](permisos.md#cuentas-e-invitaciones).

## Integración continua

`.github/workflows/ci.yml` corre en cada push y pull request:

| Trabajo | Qué hace |
|---|---|
| Backend | `ruff check app tests`, `pytest` con SQLite y otra vez con PostgreSQL 15 |
| Frontend | `npm ci`, `npm run lint`, `npm test` (Vitest), build de administración y de músicos |
| Imágenes Docker | `docker build` del backend y de las dos apps (sin publicar) |

Para correr lo mismo en local: `./scripts/test.sh` (backend y builds) y `docker compose build`.

## Respaldos

Ver [respaldos](respaldos.md): `scripts/backup_db.sh` (con rotación) y `scripts/restore_db.sh`.

## Migraciones

El esquema se versiona con Alembic y se migra solo al arrancar. Para cambiar un modelo, ver [migraciones](migraciones.md).

## Datos

Los scripts corren contra la API (no tocan la base directamente) y leen la contraseña de `CHURCH_PASSWORD`.

| Script | Qué hace |
|---|---|
| `scripts/import_repertorio.py <excel> [--dry-run]` | Importa el repertorio de canciones (hojas de estado y de etiquetas) a la biblioteca. Idempotente: volver a correrlo actualiza sin duplicar. |
| `scripts/demo_data_manager.py analyze` | Cuenta registros por recurso. |
| `scripts/demo_data_manager.py refresh-demo --yes` | **Borra** todo menos la biblioteca de canciones y el usuario `admin`, y genera datos de prueba: 96 personas, 8 ministerios, cultos de 4 semanas atrás a 6 adelante con cronograma y setlist, asistencia, consejerías, proveedores, reservas y turnos. |
| `scripts/smoke_test.py` | Verifica el stack en marcha: salud de los 14 módulos, rechazo sin sesión, login y una lectura por módulo. |

Ejemplo dentro de la red de Docker:

```bash
docker run --rm --network churchtools_default -e CHURCH_PASSWORD -v "$PWD/scripts:/scripts:ro" python:3.11-slim \
  python /scripts/smoke_test.py --base-url http://backend:8000/api
```

## Biblioteca de canciones: estado y etiquetas

Cada canción tiene **un estado** (`activa`, `en_implementacion`, `legado`, `archivada`, `en_pausa`, o ninguno) y **varias etiquetas** (`navidad`, `resurreccion`, `follow_me`). `GET /api/music/songs` acepta `?status=` y `?tag=`. Las columnas nuevas de `songs` se agregan solas al arrancar (`ensure_song_columns`). En el frontend, las etiquetas y textos están en `frontend/src/utils/songStatus.ts`.

## Multipistas: audio de ensayo

De cada pista del ZIP se guarda **solo el MP3 de ensayo**: estéreo a 160 kbps para instrumentos y mono a 96 kbps para click, cues y guía. Los WAV del ZIP existen únicamente mientras se convierten y se borran apenas su MP3 está listo. Una canción de 4 minutos con 9 pistas ocupa unos 40 MB (antes, con los WAV guardados, unos 420 MB). Para cambiar la calidad de una canción, se vuelve a subir su ZIP.

### Carga de un ZIP

1. El navegador sube el archivo y muestra los MB enviados y el tiempo que falta. nginx acepta hasta 2 GB en `/api/multitracks/upload` y lo pasa al backend sin guardarlo antes en su disco, así el avance es real.
2. El backend revisa el índice del ZIP (que traiga pistas y no solo la guía), responde `202` y prepara las pistas en segundo plano, varias a la vez (`MULTITRACK_UPLOAD_WORKERS`, por defecto 4). El avance queda en `GET /api/multitracks/songs/{id}/upload-status` (`queued`, `extracting`, `converting` con `done`/`total`, `finishing`, `done` o `failed`).
3. Las pistas anteriores se reemplazan solo cuando la carga nueva terminó bien: si falla o se cancela, la canción queda como estaba. Mientras se prepara una carga no se acepta otra para la misma canción (`409`); si el backend se reinicia a mitad, el estado pasa a `failed` a los 30 minutos (`MULTITRACK_UPLOAD_STALE_SECONDS`) y se puede volver a subir.

Con 9 pistas de 4 minutos (ZIP de 234 MB) preparar todo tarda unos 14 s (antes 28 s, una pista tras otra).

### Audio para ensayar

- Las URL firmadas del audio se mantienen iguales por tramos de 6 horas y el backend responde con `Cache-Control: private` y `ETag`: al volver a abrir una canción, el navegador reutiliza lo que ya descargó.
- La calidad se cambia con `MULTITRACK_STREAM_BITRATE` y `MULTITRACK_STREAM_BITRATE_SPOKEN`.
- Las canciones subidas antes de este cambio pueden tener todavía sus WAV. Para liberar ese espacio (cada WAV se borra solo si su MP3 existe y dura lo mismo; si falta, primero se convierte):

```bash
docker compose exec backend python -m app.modules.multitracks.compact --dry-run   # qué se borraría
docker compose exec backend python -m app.modules.multitracks.compact             # todas
docker compose exec backend python -m app.modules.multitracks.compact --song 105  # una canción
```

- La detección de secciones transcribe la pista guía (unos 2-6 s por canción) y busca las indicaciones habladas ("Intro", "Verso", "Coro"...). Si la imagen se construyó sin ella, la guía queda como "no disponible" y se ensaya con la barra de tiempo. Para volver a analizar una canción ya subida: `docker compose exec backend python -m app.modules.multitracks.reanalyze --song 105`.

## Pruebas

```bash
./scripts/test.sh
```

- `backend/tests/test_parity.py`: comprueba que todas las rutas de la versión de microservicios siguen montadas.
- `backend/tests/test_permissions.py`: autenticación de extremo a extremo y módulos que exigen sesión.
- `backend/tests/test_permission_rules.py`: cada regla de [permisos](permisos.md) (401 / 403 / 200). Falla si se agrega una regla sin su caso.
- `backend/tests/test_cross_module.py`: flujos entre módulos (cronograma de alabanza → setlist, asistencia de culto).
- `backend/tests/test_music_status.py`: estado y etiquetas de canciones.
- `backend/tests/test_no_duplicates.py`: un reporte de asistencia por culto; un espacio no se reserva dos veces en horarios que se cruzan.
- `backend/tests/test_invitations.py`: registro solo por invitación, un solo uso, vencimiento, correo, primera cuenta.
- `backend/tests/test_signed_files.py`: PDF y multipistas con sesión; URL firmadas.
- `backend/tests/test_session.py`: renovación de sesión y cuentas desactivadas.
- `backend/tests/test_event_audience.py`: a quién va un evento, "Mi agenda", confirmaciones e invitados individuales.
- `backend/tests/test_business_rules.py`: reglas sin duplicados (roles, integrantes, canciones, asignaciones), horario de turnos y audiencia de comunicados.
- Frontend: `npm test` (Vitest) prueba fechas locales, choque de reservas, horario del cronograma, estados de canciones, renovación de sesión, mensajes de error y vistas por rol (`src/**/*.test.ts`; configuración en `vitest.config.ts`). Los archivos `.test.tsx` prueban pantallas en un navegador simulado (jsdom y Testing Library): buscadores, tablas, ventanas, fichas de persona, comunicados, notas de ensayo y setlist.
- Las pruebas crean usuarios con `backend/tests/helpers.py` (directo en la base, porque el registro ya no es libre).
- Contra PostgreSQL: `CHURCH_DATABASE_URL=postgresql+psycopg2://... pytest`.

## Convenciones de código

- Backend: `ruff check` y `ruff format` (configuración en `backend/pyproject.toml`; versión fijada en `requirements-dev.txt`).
- Frontend: `npm run lint` (ESLint). Sin errores; quedan 8 avisos `react-hooks/exhaustive-deps`, casi todos en el motor de audio de multipista, donde agregar dependencias puede reiniciar la reproducción.
- Fechas en el frontend: usar `toLocalDateKey`, `dateKeyOf` y `formatShortDate` de `utils/calendar.ts`. No usar `toISOString()` para "hoy": pasa a UTC y en Costa Rica, después de las 18:00, da el día siguiente.
- `.gitattributes` fuerza LF en `*.sh`, `*.conf` y `Dockerfile`, que corren en contenedores Linux.
