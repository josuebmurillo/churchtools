
# API y Microservicios (Iglesia)

Esqueleto inicial con FastAPI y microservicios por dominio para una futura app de gestión de iglesia (sin finanzas).

---

## Frontend (React + Vite)

El frontend está en la carpeta `frontend/` y utiliza React, TypeScript y Vite.

### Instalación y uso

```bash
cd frontend
npm install
npm run dev           # Modo desarrollo
npm run build         # Compilar para producción
npm run lint          # Linting de código
```

### Variantes de entorno
- `npm run dev:admin`        → App de administración (puerto 5173)
- `npm run dev:music`        → App de músicos (puerto 5174)

### Estructura relevante
- `src/components/`   → Componentes reutilizables
- `src/pages/`        → Vistas principales
- `src/hooks/`        → Hooks personalizados
- `src/services/`     → Servicios API
- `src/types/`        → Tipos TypeScript
- `src/utils/`        → Utilidades

---

## Servicio Multitracks

Servicio para gestión y análisis de stems de audio (multitracks) para canciones.

### Endpoints principales
- `GET /health`                  → Estado del servicio
- `GET /stems`                   → Listar stems
- `GET /songs/{song_id}/stems`   → Stems de una canción
- `GET /songs/{song_id}/waveform`→ Waveform de la canción
- `GET /songs/{song_id}/structure`→ Estructura detectada
- `GET /songs/{song_id}/guide`   → Audio guía
- `GET /songs/{song_id}/mix`     → Mixdown
- `POST /upload`                 → Subir ZIP de stems
- `DELETE /songs/{song_id}/stems`→ Eliminar stems y archivos asociados

### Flujo de procesamiento
1. Subir ZIP con stems y guía.
2. El servicio extrae, convierte y almacena los archivos.
3. Genera waveform, mixdown y análisis de estructura automáticamente.

### Dependencias clave
- FastAPI, SQLAlchemy, Uvicorn
- ffmpeg (procesamiento de audio)
- whisper (transcripción/segmentación)

---

## Archivos de configuración y scripts

- `vite.config.ts`, `tsconfig*.json` → Configuración de build y TypeScript para frontend
- `requirements.txt`, `requirements-dev.txt` → Dependencias de backend y pruebas
- Scripts de pruebas:
	- Backend: `pytest` (ver sección Pruebas)
	- Frontend: `npm run lint` (linting)

---

## Servicios
- Gateway
- People (personas)
- Ministries (ministerios)
- Events (eventos)
- Music (música y repertorio)
- Comms (anuncios y notificaciones)
- Groups (discipulados / grupos pequeños)
- Volunteers (voluntarios y turnos)
- Calendar (reservas de espacios)
- Security (usuarios y roles)
- Reports (reportes no financieros)
- PDFs (gestión de archivos)
- Consejeria (solicitudes y seguimiento de consejería)

## Requisitos
- Docker y Docker Compose (recomendado)
- O Python 3.11 si deseas ejecutar localmente

## Frontends

El proyecto tiene dos aplicaciones frontend independientes construidas desde el mismo código fuente:

| Servicio | Puerto | Descripción |
|---|---|---|
| `frontend` | 8080 / 443 | App de administración (gestión integral) |
| `music-frontend` | 8081 / 8443 | App de músicos (cultos, setlists, ensayos) |

## Moodle (LMS)

Se agregó un Moodle independiente para formación, conectado por sincronización de usuarios con el servicio de seguridad.

| Servicio | Puerto | Descripción |
|---|---|---|
| `moodle` | 8082 | Moodle web |
| `moodle-sync` | 8015 | Servicio de sincronización de usuarios |

### Levantar Moodle + sincronizador

```bash
docker compose up -d moodle-db moodle moodle-sync
```

### Cómo se alimenta desde Administración

1. Los usuarios se crean/actualizan en Administración (servicio `security`).
2. `moodle-sync` consulta `security` y crea/actualiza/suspende usuarios en Moodle.
3. La sincronización se dispara con:

```bash
curl -X POST http://localhost:8015/sync/users
```

### Configuración necesaria de token en Moodle

El servicio `moodle-sync` usa Web Services de Moodle y requiere `MOODLE_WS_TOKEN`.

Recomendado:
1. En Moodle habilita Web Services.
2. Crea un servicio externo con estas funciones:
	- `core_user_get_users_by_field`
	- `core_user_create_users`
	- `core_user_update_users`
3. Genera un token para el usuario administrador y colócalo como variable `MOODLE_WS_TOKEN`.

Si no configuras el token, `moodle-sync` responderá con error controlado al intentar sincronizar.

Cada frontend usa la variable de build `VITE_APP_VARIANT` para determinar qué secciones muestra.
Los permisos de la app de música se gestionan desde la sección **Usuarios** del panel de administración.

## Ejecutar con Docker
1. (Opcional) Copia `.env.example` a `.env`.
2. Ejecuta Docker Compose.

### Levantar solo una app (independientes)

Con el acceso desacoplado, puedes levantar solo la parte que necesitas.

- Solo app de musicos (frontend en 8081):
	`docker compose up -d app-db security gateway events music multitracks pdfs music-frontend`

- Solo app de administracion (frontend en 8080):
	`docker compose up -d app-db security gateway people ministries events comms groups volunteers calendar reports consejeria vendors frontend`

Ambas apps comparten el mismo login y usuarios porque autentican contra `security`, que usa la misma base PostgreSQL `app-db`.

## Base de datos
Todos los servicios usan PostgreSQL (contenedor `app-db`).
Se incluye Alembic por servicio para manejar migraciones.

## Ejecutar localmente (por servicio)
1. Entra a la carpeta del servicio.
2. Instala dependencias: `pip install -r requirements.txt`
3. Ejecuta: `uvicorn app.main:app --reload --port 8000`

## Migraciones (Alembic)
Dentro de cada servicio:
1. Generar migración inicial: `alembic revision --autogenerate -m "init"`
2. Aplicar migraciones: `alembic upgrade head`

Comando único (desde la raíz) para generar y aplicar en todos los servicios:
`for svc in people ministries events music comms groups volunteers calendar security reports pdfs consejeria; do dir="./services/$svc"; docker compose run --rm -v "$dir:/app" -w /app $svc alembic revision --autogenerate -m "init"; docker compose run --rm -v "$dir:/app" -w /app $svc alembic upgrade head; done`

## Testing

## Dataset demo (sin musica)

Se incluye un gestor para analizar, limpiar y regenerar datos realistas de demo excluyendo canciones/repertorios.

Script: `scripts/demo_data_manager.py`

```bash
# Ver huella actual de datos
python3 scripts/demo_data_manager.py analyze

# Limpiar datos de dominios no-musica (destructivo)
python3 scripts/demo_data_manager.py reset --yes

# Sembrar un dataset realista
python3 scripts/demo_data_manager.py seed

# Flujo completo: limpiar + sembrar + analizar
python3 scripts/demo_data_manager.py refresh-demo --yes
```

Credenciales por defecto usadas por el script:
- Usuario: `admin@iglesia.com`
- Password: `Admin2026`

Opciones utiles:
- `--base-url` para gateway (default `http://localhost:8000`)
- `--auth-url` para security (default `http://localhost:8009`)
- `--identifier` y `--password` para otro usuario

### Suite de Tests Automatizados
Cobertura completa: **82 tests** verificando todos los 15 servicios + gateway + auth + RBAC/permisos + permisos por rol + validaciones de negocio.

#### Instalación rápida
```bash
# Con pipx (recomendado - sin venv)
pipx install pytest httpx

# O dentro de un venv
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
```

#### Ejecutar tests
```bash
# Todos los tests
pytest tests/ -v

# O usar el script rápido
./run-tests.sh                # Todos
./run-tests.sh TestVendors    # Solo vendors
./run-tests.sh test_health    # Solo health checks
```

#### Cobertura
| Módulo | Tests | Scope |
|---|---|---|
| Health Checks | 15 | Todos los servicios activos |
| Security/Auth | 13 | Login, JWT, gestión de usuarios, control de acceso admin, permisos por secciones y por rol |
| People | 3 | Gestión de personas, email único |
| Vendors | 5 | Gestión completa, validación, gateway |
| Ministries | 5 | Gestión de ministerios, roles, miembros |
| Events | 2 | Listado + creación |
| Music | 3 | Canciones + repertorios |
| Groups | 2 | Miembros únicos |
| Volunteers | 3 | Turnos válidos, asignaciones únicas (servicio backend) |
| Calendar | 2 | Reservas sin solapamiento |
| Comms | 1 | Validación audiencia |
| Consejeria | 2 | Listado + creación |
| Reports | 2 | Reportes de asistencia/participación |
| Gateway | 10 | Rutas a servicios, control de acceso por secciones + 404 |
| **Total** | **82** | **✅ 100% passing** |

#### Archivos de tests
- `tests/test_business_rules.py` - Reglas de negocio por dominio
- `tests/test_all_services.py` - Suite completa de integración (health, gestión, validaciones)

## Endpoints base
Cada servicio expone:
- `GET /health`
- Operaciones básicas según su dominio (`/people`, `/ministries`, `/events`, `/songs`)

## Gateway
El gateway enruta por prefijo:
- `/people` -> People
- `/ministries` -> Ministries
- `/events` -> Events
- `/music` -> Music
- `/comms` -> Comms
- `/groups` -> Groups
- `/volunteers` -> Volunteers
- `/calendar` -> Calendar
- `/security` -> Security
- `/reports` -> Reports
- `/pdfs` -> PDFs
- `/consejeria` -> Consejeria
- `/vendors` -> Vendors

### Permisos de gateway
El gateway aplica control de acceso por permisos de módulo.

```mermaid
flowchart LR
	A[Request al Gateway] --> B{Ruta protegida?}
	B -- No --> Z[Forward]
	B -- Si --> C{Token valido?}
	C -- No --> E[401]
	C -- Si --> D{Permiso requerido presente?}
	D -- No --> F[403]
	D -- Si --> Z
```

Consulta la matriz completa en `docs/permisos-gateway.md` para el detalle permiso -> endpoint.

> Nota: En desarrollo, las tablas todavía pueden crearse al iniciar el servicio, pero se recomienda usar Alembic para mantener el esquema versionado.

## Arquitectura de seguridad y módulos

- Los **roles** (`admin`, `music`) controlan a qué app puede entrar cada usuario.
- Los **permisos directos** controlan qué secciones puede ver dentro de cada app.
- Los **permisos de rol** (`GET/POST/DELETE /roles/{id}/permissions`) permiten asignar permisos a todos los usuarios de un rol sin modificarlos individualmente. Los permisos efectivos de `auth/me` incluyen tanto directos como heredados del rol.
- El panel **Usuarios** en la app de administración permite gestionar las secciones de la app de músicos por rol desde la interfaz.

## Pendientes UX (por revisar)
- Revisar y unificar terminología en toda la UI (ej. culto/evento, persona/miembro, guardar/crear) para consistencia total.



Contrasena moodle: Admin1!1