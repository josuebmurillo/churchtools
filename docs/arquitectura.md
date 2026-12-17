# Arquitectura

## Visión general

```
                    ┌────────────────────────────┐
navegador ──HTTPS──▶│ nginx (frontend)           │
                    │  /        → SPA (admin/músicos)
                    │  /api/*   → backend         │
                    └─────────────┬──────────────┘
                                  ▼
                    ┌────────────────────────────┐
                    │ backend (FastAPI)          │
                    │  /api/<modulo>/...         │
                    │  guardia de permisos       │
                    └─────────────┬──────────────┘
                                  ▼
                    ┌────────────────────────────┐
                    │ PostgreSQL (church_db)     │
                    └────────────────────────────┘
```

Un único proceso de backend aloja todos los módulos de negocio. Los módulos se comunican con llamadas de función dentro del proceso, no por HTTP.

## Módulos

Cada módulo vive en `backend/app/modules/<nombre>/`, con su `router.py` (rutas, modelos y `init_db`) y, cuando hace falta, sus utilidades.

| Módulo | Responsabilidad | Acceso |
|---|---|---|
| security | Usuarios, roles, permisos, login y `auth/me` | Administración de usuarios: admin |
| people | Personas, membresías, discipulado, asistencia | Abierto |
| ministries | Ministerios, equipos y roles de equipo | Permiso `admin:ministerios` |
| events | Eventos y cronogramas | Permiso `volunteers:eventos` |
| music | Canciones, repertorios y setlists | Permisos `music:*` |
| multitracks | Stems, guías, waveform y estructura de canciones | Abierto (ver pendientes) |
| comms | Anuncios y notificaciones | Abierto |
| groups | Grupos pequeños y miembros | Abierto |
| volunteers | Roles, turnos y asignaciones | Permisos `volunteers:*` |
| calendar | Espacios y reservas | Permiso `admin:calendario` |
| reports | Reportes operativos (no financieros) | Permiso `admin:metricas` |
| pdfs | Almacenamiento de archivos PDF | Abierto |
| consejeria | Solicitudes y seguimiento de consejería | Permiso `admin:consejerias` |
| vendors | Proveedores | Permiso `admin:proveedores` |

La lista completa de reglas está en [permisos.md](permisos.md).

## Convenciones

- **Rutas:** `/api/<modulo>/<recurso>`. Los frontends llaman a `${VITE_API_BASE_URL}/<modulo>...`, por defecto `/api`.
- **Autenticación:** `Authorization: Bearer <token>`. El token lo emite `POST /api/security/auth/login`.
- **Guardia de módulo:** `app/core/permissions.py` aplica a cada módulo las reglas de permisos antes de llegar a la ruta. La lógica de negocio no repite comprobaciones de acceso de ese tipo.
- **Inicialización:** cada módulo expone `init_db()`, que crea sus tablas y datos base. `app/main.py` los ejecuta en orden al arrancar; `security` va primero porque define roles y permisos.
- **Base de datos:** una conexión compartida (`app/core/db.py`), configurada con `CHURCH_DATABASE_URL`.

## Frontend

Un único código fuente produce dos aplicaciones mediante `VITE_APP_VARIANT` (`admin` o `music`). Ambas usan la misma configuración de nginx (`frontend/nginx.conf`), que sirve la SPA y reenvía `/api/` al backend. El frontend de músicos se carga de forma diferida (`React.lazy`).

## Despliegue

`docker-compose.yml` levanta cuatro servicios: `app-db` (PostgreSQL 15), `backend`, `frontend` (administración) y `music-frontend`. Los certificados TLS se montan desde el host y no se incluyen en las imágenes.

## Decisiones y evolución

- La decisión de monolito modular está registrada en [decisiones/0001-monolito-modular.md](decisiones/0001-monolito-modular.md).
- Siguientes pasos: worker separado para multitracks, migraciones con Alembic, esquema por módulo dentro de PostgreSQL y observabilidad (healthchecks y logs estructurados).
