# Permisos

Las reglas se definen en `backend/app/core/permissions.py` (`PROTECTED_MODULE_PERMISSIONS`). Cada regla se evalúa sobre la ruta relativa al módulo: para `/api/music/songs/3`, la ruta relativa es `/songs/3`.

## Flujo

1. La petición llega a una ruta de un módulo.
2. La guardia del módulo calcula el permiso requerido para esa ruta. Si no hay regla, la ruta es pública.
3. Sin encabezado `Authorization` → `401`.
4. Se leen los permisos del usuario del token (`security`). Token inválido → `401`.
5. Si el permiso no está concedido → `403`. Si está concedido, la ruta se ejecuta.

## Reglas

| Módulo | Ruta relativa | Permiso requerido |
|---|---|---|
| ministries | todas | `admin:ministerios` |
| calendar | todas | `admin:calendario` |
| consejeria | todas | `admin:consejerias` |
| reports | todas | `admin:metricas` |
| vendors | todas | `admin:proveedores` |
| events | todas | `volunteers:eventos` |
| volunteers | `/volunteer-roles` | `volunteers:eventos` |
| volunteers | `/shifts` | `volunteers:turnos` |
| volunteers | `/shift-assignments` | `volunteers:asignaciones` |
| music | `/songs` | `music:canciones` |
| music | `/repertoires` | `music:setlist` |
| music | `/repertoire-songs` | `music:setlist` |

## Módulos que exigen sesión (sin permiso concreto)

`people`, `groups` y `comms` (`SESSION_REQUIRED_MODULES`) guardan datos personales: piden un token válido (401 si falta o es inválido), pero no un permiso concreto. `/health` sigue público.

## Módulos públicos

`pdfs` y `multitracks` siguen públicos a propósito: el navegador carga sus audios y PDF por URL directa (`<audio src>`, enlaces) sin encabezado `Authorization`, y la carga de multipistas usa `fetch` sin token. Exigir sesión ahí rompería el ensayo. Para protegerlos hace falta URL firmada o cookie de sesión; ver pendientes en la [decisión 0001](decisiones/0001-monolito-modular.md).

Cada regla tiene su prueba en `backend/tests/test_permission_rules.py`.

## Permisos de administración

`security` exige rol `admin` para administrar usuarios, roles y permisos. El registro de usuarios (`POST /api/security/auth/register`) es público.
