# API

Base: `/api`. Documentación interactiva de FastAPI: `/docs` y `/openapi.json` en el backend.

## Convención

```
/api/<modulo>/<recurso>
```

Ejemplos: `GET /api/people/people`, `POST /api/security/auth/login`, `GET /api/music/songs`.

## Sistema

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/health` | Estado general |
| GET | `/api/<modulo>/health` | Estado de cada módulo |

## Autenticación

1. `POST /api/security/auth/login` con `{"identifier": "...", "password": "..."}` devuelve `access_token`.
2. Enviar `Authorization: Bearer <token>` en las rutas protegidas.
3. `GET /api/security/auth/me` devuelve el usuario con sus roles y permisos.

Errores: `401` si falta el token o es inválido; `403` si el usuario no tiene el permiso requerido.

## Módulos

Cada módulo expone sus rutas bajo su prefijo. El listado de rutas por módulo se genera a partir del código (`backend/app/modules/*/router.py`). Para reglas de acceso, ver [permisos.md](permisos.md).

| Prefijo | Módulo |
|---|---|
| `/api/security` | Usuarios, roles y permisos |
| `/api/people` | Personas |
| `/api/ministries` | Ministerios |
| `/api/events` | Eventos |
| `/api/music` | Música |
| `/api/multitracks` | Multitracks |
| `/api/comms` | Comunicaciones |
| `/api/groups` | Grupos |
| `/api/volunteers` | Voluntarios |
| `/api/calendar` | Calendario |
| `/api/reports` | Reportes |
| `/api/pdfs` | PDFs |
| `/api/consejeria` | Consejería |
| `/api/vendors` | Proveedores |
