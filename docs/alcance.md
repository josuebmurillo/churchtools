# Alcance realista

- **Estado:** propuesta
- **Fecha:** 2026-12-18
- **Reemplaza:** el roadmap de "Plataforma Integral para Iglesia y Academia" (fases 1 a 7) como plan de trabajo. Ese documento queda como visión de largo plazo.

## Por qué replantearlo

El documento de visión describe un ecosistema de microservicios, Kubernetes, bus de eventos, Keycloak, observabilidad completa, IA e integraciones con Moodle, AppSheet y Google Workspace. Contra esa meta el proyecto va en un 25–30 %, y buena parte de lo que falta es infraestructura que la iglesia no necesita:

- La población es de ~1.000 personas con ~30 usuarios a la vez ([decisión 0001](decisiones/0001-monolito-modular.md)).
- El equipo de desarrollo es pequeño, y la plataforma tiene que poder mantenerla una sola persona.
- Lo que más duele hoy es la información repartida en planillas, WhatsApp y procesos manuales, no la escala.

Por eso el alcance se mide por **lo que la iglesia usa cada semana**, no por la arquitectura.

## Principios

1. **Una plataforma, tres apps:** administración, músicos y voluntarios (`admin.cdd`, `musicos.cdd`, `voluntarios.cdd`), sobre un solo backend y una sola base.
2. **Reemplazar planillas, no herramientas que funcionan.** Moodle y AppSheet se quedan mientras sirvan; se integran solo si alguien necesita los datos en otro lado.
3. **Cada módulo entra cuando tiene a alguien que lo va a usar**, con nombre y apellido.
4. **Lo que una persona no puede mantener, no entra.** Nada de servicios que requieran un equipo de operaciones.

## Versión 1.0 — Operación de la iglesia (meta: en producción)

### Ya hecho

| Área | Qué incluye |
|---|---|
| Cuentas y permisos | Inicio de sesión, roles por app, permisos por módulo, invitaciones, renovación de sesión |
| Personas y grupos | Fichas, ministerios, equipos, grupos, membresía |
| Calendario y eventos | Cultos y actividades, reservas de espacios sin choques, invitados y confirmaciones |
| Asistencia y consejería | Registro de asistencia, consejerías |
| Voluntarios | App propia: agenda personal, turnos, confirmación de asistencia; turnos desde administración |
| Música | Biblioteca con estados, setlists, ensayo con multipistas y PDFs, disponibilidad, rol mensual de bandas |
| Comunicados | Comunicados internos por audiencia |
| Reportes | Resumen y gráficos básicos |
| Base técnica | Docker, CI, migraciones con Alembic, respaldo diario, pruebas automáticas |

### Falta para cerrar la 1.0

| # | Tarea | Tamaño | Por qué |
|---|---|---|---|
| 1 | **Puesta en producción:** servidor, los tres subdominios, HTTPS real (Let's Encrypt), respaldos fuera del servidor y una alerta si el sitio se cae | M | Sin esto nadie la usa |
| 2 | **Carga inicial de datos:** importar personas, grupos y ministerios desde las planillas actuales y el ERP básico, sin duplicados | M | Es la única forma de dejar de usar las planillas |
| 3 | **Correo:** invitaciones, recuperar contraseña, aviso del rol de músicos y de los turnos | S–M | Hoy la invitación hay que copiarla y mandarla a mano |
| 4 | **WhatsApp sin API:** botón "enviar por WhatsApp" con el texto armado (enlace `wa.me`) | S | Es el canal real de la iglesia; la API oficial cuesta y exige aprobación |
| 5 | **Familias:** agrupar personas en una familia (padres, hijos) | S | Lo piden Personas, Niños y Consejería |
| 6 | **Guía corta de uso** por app y una sesión de capacitación | S | Sin adopción no hay proyecto |

Tamaños: S = días, M = una o dos semanas de trabajo de una persona.

## Versión 1.1 — Integraciones livianas (solo con alguien que lo pida)

| Área | Propuesta | Se descarta |
|---|---|---|
| Niños | Seguir con AppSheet. Si hace falta, traer su asistencia a la ficha de la persona leyendo la planilla de Google que usa AppSheet | Construir un sistema de check-in propio, salvo que AppSheet deje de servir |
| Academia | Seguir con Moodle. Si hace falta, mostrar en la ficha los cursos y el avance de cada persona (lectura desde Moodle, en un solo sentido) | Matrícula o certificados desde la plataforma |
| Finanzas | Fuera de la 1.x. Si se necesita, empezar solo con registrar donaciones por persona, sin contabilidad | Pagos en línea, contabilidad, reportes financieros |

## Versión 2.0 — Seguimiento pastoral

- **Ficha 360°:** en una sola pantalla, todo lo de una persona (grupos, servicio, asistencia, consejerías, cursos).
- **Alertas simples:** por ejemplo, alguien que lleva tres semanas sin venir, o un voluntario sin turno en dos meses. Se calculan con reglas, no con IA.
- **Tableros:** asistencia, crecimiento y servicio por ministerio.

## Fuera del alcance

Estas piezas del documento de visión no entran. Cada una tiene la señal que haría falta para reconsiderarla.

| Pieza | Se reconsidera si… |
|---|---|
| Microservicios, Kubernetes, Helm, API Gateway | La carga pasa de cientos de usuarios a la vez, o hay varios equipos de desarrollo |
| Bus de eventos (NATS), n8n | Hay más de 3 o 4 integraciones que deban reaccionar a cambios |
| Keycloak / SSO | La iglesia adopta otras apps que necesiten el mismo inicio de sesión |
| Prometheus, Grafana, Loki, Jaeger | El monitoreo simple (alerta de caída y logs de Docker) se queda corto |
| Terraform, Ansible | Hay más de un servidor que mantener |
| IA y búsqueda semántica (pgvector) | La 2.0 está en uso y hay una pregunta concreta que las reglas no resuelven |
| Multi-iglesia, SaaS, app móvil nativa | Otra iglesia quiere usarla. Mientras tanto, las apps web funcionan en el celular |

## Avance

- Contra esta 1.0: **~75 %**. Lo hecho cubre la operación; falta sobre todo ponerla en producción, cargar los datos reales y el correo.
- Contra la visión completa: ~25–30 %, como estaba, pero gran parte de esa diferencia ya no es meta.

## Preguntas abiertas

1. ¿Dónde va a correr en producción (servidor propio, VPS, nube) y quién lo administra?
2. ¿La academia necesita ver datos de Moodle en la plataforma, o puede seguir aparte?
3. ¿El ministerio de niños está conforme con AppSheet?
4. ¿Finanzas es una necesidad real este año?
5. ¿Qué planillas son la fuente de verdad para la carga inicial?
