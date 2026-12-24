# Arquitectura

## Visión general

```
                    ┌────────────────────────────┐
navegador ──HTTPS──▶│ nginx (frontend)           │
                    │  /        → SPA (admin, músicos o voluntarios)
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
| people | Personas, membresías, discipulado, asistencia | Leer: permisos de administración. Escribir: `admin:personas` |
| ministries | Ministerios, equipos y roles de equipo | Permiso `admin:ministerios` |
| events | Eventos y cronogramas | Permiso `volunteers:eventos` |
| music | Canciones, repertorios y setlists | Permisos `music:*` |
| multitracks | Pistas, guía, forma de onda y secciones de canciones | Leer: sesión. Subir o borrar: `music:canciones` |
| comms | Anuncios y notificaciones | Permiso `admin:comunicados` (cada persona ve los suyos con su sesión) |
| groups | Grupos pequeños y miembros | Leer: permisos de administración. Escribir: `admin:personas` |
| volunteers | Roles, turnos y asignaciones | Permisos `volunteers:*` |
| calendar | Espacios y reservas | Permiso `admin:calendario` |
| reports | Reportes operativos (no financieros) | Permiso `admin:metricas` |
| pdfs | Almacenamiento de archivos PDF | Leer: sesión. Subir o borrar: `music:canciones` |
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

Un único código fuente produce tres aplicaciones mediante `VITE_APP_VARIANT` (`admin`, `music` o `volunteers`), cada una con su propia dirección. Las tres usan la misma configuración de nginx (`frontend/nginx.conf`), que sirve la SPA y reenvía `/api/` al backend. Cada aplicación se descarga por separado (`React.lazy`), y los gráficos de Administración solo al abrir Seguimiento o Métricas.

- **Datos por sección:** en Administración, `useApiData(url, inicial, activo)` pide los datos cuando se abre una sección que los usa (`isOn(...)` en `AdminApp.tsx`).
- **Músicos:** `pages/MusicApp.tsx` tiene el ensayo y el editor de canciones; el resumen de cultos, el setlist y la letra están en `components/music/`.
- **Estilos:** `styles/index.css` importa un archivo por zona. El orden importa: los de abajo ajustan a los de arriba.
- **Ventanas:** cualquier elemento con `aria-modal="true"` recibe el foco, no lo deja salir y se cierra con Escape si su botón de cerrar lleva `data-dialog-close` (`utils/dialogFocus.ts`).

## Despliegue

`docker-compose.yml` levanta seis servicios: `app-db` (PostgreSQL 15), `backend`, `frontend` (administración), `music-frontend`, `volunteers-frontend` y `db-backup` (respaldo diario). Los certificados TLS se montan desde el host y no se incluyen en las imágenes.

### Una dirección por app

En local cada app tiene su puerto (443, 8443 y 8444). En producción la idea es un subdominio por app, por ejemplo `admin.cdd`, `musicos.cdd` y `voluntarios.cdd`:

1. En `.env`, poner las direcciones públicas: `ADMIN_APP_URL`, `MUSIC_APP_URL` y `VOLUNTEERS_APP_URL`. Se usan al compilar, así que hay que reconstruir los tres frontends al cambiarlas. Con ellas los enlaces de invitación abren la app correcta y el inicio de sesión dice a cada cuenta a qué app entrar.
2. Apuntar los tres subdominios al servidor. `docker-compose.prod.yml` agrega un proxy (Caddy, `deploy/Caddyfile`) que elige el frontend por nombre de host y obtiene los certificados de Let's Encrypt; los demás servicios quedan sin puertos públicos.

Los pasos completos y los requisitos del servidor están en [despliegue.md](despliegue.md).

Cada cuenta entra a la app de su rol. Administración también puede abrir la de voluntarios para ver lo mismo que ellos, y tiene "Mi agenda" en su propia app.

## Decisiones y evolución

- La decisión de monolito modular está registrada en [decisiones/0001-monolito-modular.md](decisiones/0001-monolito-modular.md).
- Ya hechos: migraciones con Alembic ([migraciones.md](migraciones.md)), respaldo diario ([respaldos.md](respaldos.md)) y healthchecks de la base y del backend.
- Siguientes pasos: worker separado para multipistas, alerta externa si el sitio se cae y logs estructurados. El alcance por versiones está en [alcance.md](alcance.md).
