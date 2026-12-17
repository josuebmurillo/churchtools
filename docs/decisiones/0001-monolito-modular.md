# 0001. Monolito modular en lugar de microservicios

- **Estado:** aceptada
- **Fecha:** 2026-12-17

## Contexto

La versión anterior tenía 14 microservicios FastAPI, un gateway propio, una base de datos compartida por todos y 17 contenedores. La población meta es de ~1.000 personas con ~30 usuarios concurrentes. La carga es pequeña y el equipo es reducido.

## Decisión

Un backend FastAPI con un módulo por dominio, una base de datos PostgreSQL, un único proceso de API y la guardia de permisos integrada. Las URLs `/api/<modulo>/...` se conservan para no cambiar los frontends.

## Consecuencias

- Menos infraestructura: cuatro contenedores (base, backend, dos frontends) en lugar de diecisiete.
- Sin llamadas HTTP entre módulos ni gateway propio. (Quedaban tres llamadas a los antiguos servicios `music`, `events` y `reports`; se reemplazaron por llamadas directas el 2026-12-17.)
- La separación por módulo permite extraer un servicio más adelante si la carga o el equipo lo exigen.
- La base sigue siendo compartida; la separación por esquema queda como siguiente paso.

## Pendientes de seguridad heredados

- ~~`people`, `groups` y `comms` sin autenticación~~: desde 2026-12-17 exigen sesión iniciada.
- `pdfs` y `multitracks` siguen sin autenticación: el navegador carga audios y PDF por URL directa, sin token. Antes de exponer la plataforma: URL firmadas con vencimiento o cookie de sesión.
- `POST /api/security/auth/register` es público: cualquiera puede crear una cuenta (sin roles ni permisos). Decidir si se cierra, se limita por invitación o se deja.
- El secreto JWT debe definirse siempre (Docker lo exige).
