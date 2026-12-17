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

Los módulos no listados (people, groups, comms, pdfs, multitracks) son públicos en la configuración actual; ver pendientes de seguridad en la [decisión 0001](decisiones/0001-monolito-modular.md).

## Permisos de administración

`security` exige rol `admin` para administrar usuarios, roles y permisos. El registro de usuarios (`POST /api/security/auth/register`) es público.
