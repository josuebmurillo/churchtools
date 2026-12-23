# Plataforma de Iglesia

Plataforma para la gestión de una iglesia: personas, ministerios, eventos, música (setlists y multitracks), voluntariado, calendario, grupos, comunicaciones, consejería, reportes, proveedores y archivos PDF.

Arquitectura: **monolito modular**. Un backend FastAPI sirve todos los módulos bajo `/api/<modulo>` y tres aplicaciones React comparten el mismo código fuente, cada una con su propia dirección (en producción, p. ej. `admin.cdd`, `musicos.cdd` y `voluntarios.cdd`):

| App | Variante | Uso | URL local (Docker) |
|---|---|---|---|
| Administración | `VITE_APP_VARIANT=admin` | Gestión integral | https://localhost |
| Músicos | `VITE_APP_VARIANT=music` | Cultos, setlists, ensayos | https://localhost:8443 |
| Voluntarios | `VITE_APP_VARIANT=volunteers` | Turnos, reuniones y eventos de cada persona; confirmar asistencia | https://localhost:8444 |

## Estructura del repositorio

```
backend/        API (monolito modular): app/core, app/modules/<modulo>, tests
frontend/       SPA React + Vite (administración, músicos y voluntarios)
docs/           Documentación técnica (ver docs/README.md)
scripts/        Utilidades: pruebas y datos de demostración
archive/        Código fuera de alcance por ahora (Moodle, pruebas de la versión anterior)
.github/        CI y agentes de apoyo
deploy/         Proxy de producción (Caddyfile)
docker-compose.yml
docker-compose.prod.yml   Producción: proxy con HTTPS y sin puertos internos expuestos
```

## Inicio rápido con Docker

1. Generar certificados locales para HTTPS (una vez, ver [docs/desarrollo.md](docs/desarrollo.md)).
2. Crear el archivo `.env` a partir de `.env.example` y definir `SECURITY_SECRET_KEY`.
3. Levantar el stack:

```bash
docker compose up -d --build
```

Verificar la API: `curl http://localhost:8000/api/health`.

## Desarrollo local

```bash
# Backend
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
CHURCH_DATABASE_URL=postgresql+psycopg2://postgres:postgres@localhost:5432/church_db \
  uvicorn app.main:app --reload

# Frontend
cd frontend
npm ci
npm run dev:admin       # administración en https://localhost:5173
npm run dev:music       # músicos en https://localhost:5174
npm run dev:volunteers  # voluntarios en https://localhost:5175
```

## Pruebas

```bash
./scripts/test.sh
```

Ejecuta lint y pruebas del backend (`pytest`) y compila el frontend. La CI en `.github/workflows/ci.yml` hace lo mismo en cada cambio.

## Documentación

- [Arquitectura](docs/arquitectura.md)
- [Desarrollo](docs/desarrollo.md)
- [Despliegue y requisitos](docs/despliegue.md)
- [Migraciones](docs/migraciones.md) y [respaldos](docs/respaldos.md)
- [Alcance por versiones](docs/alcance.md)
- [API](docs/api.md)
- [Permisos](docs/permisos.md)
- [Decisiones de arquitectura](docs/decisiones/)
- [Modelo de datos](docs/modelo-datos.md)

## Estado y pendientes

- Multipistas: la conversión de audio (ffmpeg) y la detección de secciones (faster-whisper) corren dentro del backend, en segundo plano. Separarlas en un worker es el siguiente paso si la carga crece.
- Producción: falta una alerta externa si el sitio se cae (ver [docs/despliegue.md](docs/despliegue.md#operación)).
- Frontend: ESLint sin errores; quedan 8 avisos en el motor de audio (ver [docs/desarrollo.md](docs/desarrollo.md)).
- Finanzas y las integraciones con Moodle y AppSheet quedan fuera del alcance actual.
