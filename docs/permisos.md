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
| events | `/my-agenda` | sesión (sin permiso): cada persona ve y responde sus propios eventos; quien lidera un equipo crea eventos para él y cambia los roles de sus integrantes |
| comms | `/my-announcements`, `/my-teams` | sesión (sin permiso): comunicados que le tocan a la persona; quien lidera un equipo publica para él |
| consejeria | `/my-requests` | sesión (sin permiso): la persona pide una consejería para sí misma y ve en qué va |
| volunteers | `/volunteer-roles` | `volunteers:eventos` |
| volunteers | `/shifts` | `volunteers:turnos` |
| volunteers | `/shift-assignments` | `volunteers:asignaciones` |
| music | `/songs` | `music:canciones` |
| music | `/repertoires` | `music:setlist` |
| music | `/repertoire-songs` | `music:setlist` |
| music | `/availability/me`, `/band-schedule/me` | `music:disponibilidad` |
| music | `/availability`, `/band-schedule`, `/musicians`, `/band-positions` | `music:rol` (leer el rol, los integrantes y los puestos basta con cualquier permiso de música) |

### Roles de música: músico y músico admin

La app de músicos tiene dos roles. Cada uno trae sus permisos la primera vez que arranca el backend (se asignan solo si el rol no tiene ninguno; después se cambian en Administración → Usuarios):

| Rol | Permisos | Qué puede hacer |
|---|---|---|
| `music` (Músicos) | `music:general`, `music:ensayo`, `music:setlist`, `music:disponibilidad` | Ensayar, ver setlists, marcar sus días no disponibles y ver el rol del mes completo (solo lectura) |
| `music_admin` (Músicos admin) | lo anterior + `music:canciones`, `music:rol` | Además, editar canciones, marcar los instrumentos de cada integrante y **crear el rol** mensual |

- **Disponibilidad:** cada músico marca en el calendario los días que no puede tocar. La cuenta tiene que estar vinculada a su ficha de persona.
- **Crear rol:** "Sugerir rol" reparte los puestos de cada culto del mes (por defecto: Dirección, Voz principal, 2 Coros, Teclado, Guitarra eléctrica, Guitarra acústica, Bajo y Batería) entre los integrantes que tocan ese instrumento y están disponibles, de forma pareja. Los cultos que ya pasaron y los ya guardados se conservan (salvo que se marque "Rehacer también los cultos ya guardados"). Cada puesto se puede cambiar antes de guardar.
- **Integrantes:** son las personas de los equipos del ministerio de alabanza (se detecta por nombre: "Adoración" o "Alabanza", o se elige en Crear rol → Integrantes). Para sumar o quitar a alguien se usa Administración → Ministerios → Equipos; en música solo se marcan sus instrumentos y si está activo. Quien sale del equipo deja de aparecer y conserva sus instrumentos por si vuelve; los dados de baja (estado "Inactivo") no cuentan.
- En cada culto se ve cuántos y quiénes del equipo están disponibles y quiénes no.
- **Puestos variables (como piezas):** cada culto se arma a gusto: cada lugar se quita con su ✕ (con quien esté en él) y se suman lugares desde "Sumar: + Coros, + Teclado…" (hasta 12 por puesto). Un culto puede quedar sin guitarra, sin teclado o con 4 voces. Se guardan en `band_event_positions`; un culto sin puestos propios usa los de siempre.
- **Invitados:** un puesto se puede llenar con el nombre de alguien que no tiene cuenta ni ficha en la app (`guest_name`). Los invitados no cuentan para repartir la carga ni para la disponibilidad.
- Se puede poner a alguien que marcó el día como no disponible si quien arma el rol lo acordó con la persona por fuera de la app: la app pide confirmarlo y el puesto queda como **acordado** (`agreed`), visible para ambos.
- Al guardar, el backend rechaza (409) a quien no está en el equipo, no toca ese instrumento o ya tiene otro puesto en ese culto, y a quien marcó el día como no disponible si no viene como acordado.
- Si alguien marca un día como no disponible después de que se guardó el rol, el rol lo señala tanto al músico como a quien lo arma.
- Pruebas: `backend/tests/test_music_bands.py` y `frontend/src/utils/bands.test.ts`.

### Turnos de voluntarios

La sección **Turnos** de Administración se ve con `admin:voluntarios` y usa las rutas de `volunteers` de arriba (roles, turnos y asignaciones), así que también hacen falta `volunteers:eventos`, `volunteers:turnos` y `volunteers:asignaciones`.

- Una persona no puede tener dos turnos que se crucen en horario (409). Los cancelados no cuentan, y que un turno termine justo cuando empieza el otro no es un cruce.
- Borrar un turno borra sus asignaciones.
- Cada voluntario ve sus turnos (rol, horario y si falta confirmar) en "Mi agenda", y el evento aparece en su agenda aunque no sea de su grupo.
- Pruebas: `backend/tests/test_volunteer_shifts.py` y `frontend/src/utils/shifts.test.ts`.

### Lectura con otro permiso

Los músicos necesitan ver los cultos para armar el setlist y ensayar. `GET` en `events` `/events` y `/event-schedules` se permite también con `music:general`, `music:ensayo` o `music:setlist` (`READ_ALTERNATIVE_PERMISSIONS`). Crear o cambiar eventos sigue pidiendo `volunteers:eventos`.

### Agenda e invitados de eventos

- `GET /api/events/my-agenda` y `PUT /api/events/my-agenda/{id}/rsvp` solo piden sesión (`SESSION_ONLY_PATHS`). Devuelven los eventos de la persona vinculada a la cuenta (`users.person_id`; el vínculo lo hace un administrador, no basta con tener el mismo correo): generales, de sus ministerios (incluye los ministerios padre de sus equipos), de sus equipos e invitaciones individuales. Responder a un evento al que no está invitada da 403; a uno pasado, 400.
- `/api/events/event-invitees/{id}` (ver, invitar y quitar invitados individuales) pide `volunteers:eventos`, como el resto del módulo.
- La audiencia de un evento es `general`, `ministry` (con `ministry_id`) o `team` (con `team_id`; el ministerio se toma del equipo).

## Vistas por rol

| Rol | Vista | Se abre en |
|---|---|---|
| `admin` (o `administracion`) | Administración | app de administración |
| `music` (o `musica`, `musicos`) | Músicos | app de músicos |
| `volunteers` (o `voluntarios`) | Voluntarios: Mi agenda, Comunicados, Mis equipos y Consejería | app de voluntarios |

Quien tiene `admin` ve la administración completa y también "Mi agenda". Quien solo tiene `volunteers` entra a la app de Voluntarios.

## Módulos con permisos distintos para leer y escribir

| Módulo | Leer | Crear / editar / borrar |
|---|---|---|
| people `/people` (directorio) | un permiso de administración que use la lista de personas (resumen, usuarios, ministerios, consejerías, calendario, voluntarios, mapa, turnos) o de los de abajo | `admin:personas` |
| people, lo demás (membresías, discipulado, asistencia) | `admin:personas`, `admin:seguimiento` o `admin:metricas` | `admin:personas` |
| groups | los mismos o `admin:ministerios` | `admin:personas` |
| comms | `admin:comunicados` | `admin:comunicados` |
| pdfs, multitracks | sesión | `music:canciones` |

Piden un token válido (401 si falta o es inválido). `/health` sigue público. La lectura se define en `READ_PERMISSIONS` y la escritura en `WRITE_PERMISSIONS`; un voluntario con sesión no ve el directorio de personas ni los comunicados ajenos: usa las rutas personales de arriba. `admin:comunicados` abre la sección Comunicados. `admin:personas` no abre una sección: agrega **+ Nueva persona** y **Editar ficha** en Seguimiento. La cuenta `admin` y la primera cuenta de una instalación nueva los reciben solas.

## Archivos con URL firmada (PDF y audio)

El navegador carga los PDF y los audios con `<iframe>`, `<audio>` y WaveSurfer, que no envían `Authorization`. Por eso la API entrega la URL de cada archivo firmada (`?exp=…&sig=…`, HMAC con `SECURITY_SECRET_KEY`):

- Rutas que aceptan firma: `/api/pdfs/pdfs/{id}/file`, `/api/multitracks/stems/{id}/file`, `/api/multitracks/songs/{id}/guide/file` y `/mix/file`. Solo `GET`/`HEAD`.
- La firma vence a las 12 horas (`SIGNED_URL_TTL_SECONDS`) y solo vale para ese archivo. Una firma alterada, vencida o de otro archivo da 401. Con sesión, el archivo se abre también sin firma.
- Las canciones guardan el enlace a su PDF sin firma y lo devuelven firmado al leerlas.
- Código: `backend/app/core/signed_urls.py`. Pruebas: `backend/tests/test_signed_files.py`.

Cada regla tiene su prueba en `backend/tests/test_permission_rules.py`.

## Cuentas e invitaciones

Nadie puede registrarse por su cuenta. Las cuentas se crean de dos formas:

1. **Un admin crea la cuenta** (Administración → Usuarios → Crear usuario; `POST /api/security/users`).
2. **Invitación**: un admin crea una invitación (Usuarios → Invitaciones) con las vistas y módulos que tendrá la persona, un correo opcional y un vencimiento (1–30 días). Recibe un enlace `…/?invitacion=CODIGO` que sirve una sola vez; la persona elige su contraseña y entra. Solo se guarda el hash del código.

`POST /api/security/auth/register` exige `invitation_code`: sin código → 403, inexistente → 404, usada/vencida/anulada → 410, correo distinto al de la invitación → 400. La cuenta recibe los roles y permisos de la invitación (no se aceptan del formulario).

**Excepción, primera cuenta:** en una instalación sin ninguna cuenta (`GET /api/security/auth/setup-status` → `needs_setup: true`), la pantalla de inicio ofrece crear la cuenta de administración sin invitación. Queda con los roles `admin` y `music` y todos los permisos.

El enlace de invitación apunta a la app que corresponde: una invitación solo para Músicos abre la app de músicos. Las direcciones salen de `ADMIN_APP_URL` y `MUSIC_APP_URL` (ver [desarrollo](desarrollo.md)).

## Seguridad de las cuentas

- La contraseña lleva al menos 8 caracteres.
- Tras 8 intentos fallidos en 15 minutos hay que esperar un minuto entre intentos (`429`).
- Los nombres `admin`, `administrador`, `root` y similares están reservados: no se pueden elegir al registrarse.
- Solo un administrador vincula una cuenta con una ficha de persona.
- La última cuenta con rol `admin` no se puede borrar, desactivar ni dejar sin ese rol.
- Pruebas: `backend/tests/test_account_security.py`.

## Notas de ensayo

`PUT /api/music/repertoires/{id}/notes` guarda las notas del equipo para un culto. Lleva el texto nuevo (`notes`) y el que se tenía a la vista (`previous`); si otra persona las cambió mientras tanto responde `409` y la app ofrece juntar los dos textos. Pruebas: `backend/tests/test_rehearsal_notes.py`.

## Líderes de equipo desde Voluntarios

Quien tiene en un equipo un rol cuyo nombre contiene "Líder" o "Coordinador" (`ministries/leadership.py`) lidera ese equipo. Una persona puede liderar varios equipos y servir en otros; cada acción se revisa equipo por equipo:

- `POST /api/events/my-agenda/team-events`: crea un evento con alcance de equipo (lo ven sus integrantes en "Mi agenda" y responden). Fecha pasada → 400; equipo que no lidera → 403. `GET` lista los próximos con cuántos confirmaron; `DELETE` lo borra.
- `POST /api/comms/my-teams/announcements`: comunicado para el equipo. Solo quien lidera ese equipo lo publica o lo borra.
- `GET /api/events/my-agenda/teams/{id}/members` y `PUT .../members/{member_id}`: cambia el rol de un integrante a uno de los roles del ministerio. No puede cambiar su propio rol (400), para que el equipo no se quede sin líder por error.

## Solicitudes de consejería

`POST /api/consejeria/my-requests` crea una consejería en estado `solicitada`, sin consejero, para la persona vinculada a la cuenta. Solo puede tener una solicitud esperando (409). `GET` devuelve sus solicitudes sin las observaciones del consejero. En Administración → Consejerías aparece "Sin asignar"; al elegir consejero pasa a abierta.

Pruebas: `backend/tests/test_volunteer_leaders.py`, `backend/tests/test_invitations.py`, `backend/tests/test_event_audience.py` (agenda e invitados) y `backend/tests/test_session.py` (renovación de sesión).

## Permisos de administración

`security` exige rol `admin` para administrar usuarios, roles, permisos e invitaciones.
