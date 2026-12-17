# Desarrollo

## Requisitos

- Docker y Docker Compose (recomendado), o bien:
- Python 3.11, Node.js 20 y PostgreSQL 15.
- `mkcert` para certificados HTTPS locales.

## Certificados locales (HTTPS)

Los certificados no se versionan. Generarlos una vez en `frontend/certs/`:

```bash
cd frontend
mkdir -p certs && cd certs
mkcert localhost 127.0.0.1 ::1
# genera localhost+2.pem y localhost+2-key.pem; renombrar a los nombres que usa el proyecto:
mv localhost+2.pem localhost+3.pem 2>/dev/null; mv localhost+2-key.pem localhost+3-key.pem 2>/dev/null
```

Los archivos esperados son `frontend/certs/localhost+3.pem` y `frontend/certs/localhost+3-key.pem`.

## Variables de entorno

Backend:

| Variable | Por defecto | Descripción |
|---|---|---|
| `CHURCH_DATABASE_URL` | `sqlite:///./church.db` | URL de la base. En producción: PostgreSQL |
| `SECURITY_SECRET_KEY` | (obligatoria en Docker) | Clave para firmar los JWT |
| `SECURITY_TOKEN_EXPIRE_MINUTES` | `60` | Vigencia del token |
| `PDFS_STORAGE_DIR` | `/data/pdfs` | Carpeta de archivos PDF |
| `MULTITRACKS_STORAGE_DIR` | `/data/multitracks` | Carpeta de stems y audios |
| `MULTITRACKS_WHISPER_MODEL` | `tiny` | Modelo de Whisper (si está instalado) |
| `MULTITRACKS_WHISPER_DEVICE` | auto | `cpu` o `cuda` |

Frontend:

| Variable | Por defecto | Descripción |
|---|---|---|
| `VITE_APP_VARIANT` | `admin` | `admin` o `music` |
| `VITE_API_BASE_URL` | `/api` | Base de la API |

## Docker

```bash
cp .env.example .env   # y definir SECURITY_SECRET_KEY
docker compose up -d --build
docker compose logs -f backend
```

Para incluir Whisper en el backend: `WITH_ML=true` en `.env` y reconstruir. La imagen crece varios GB.

## Pruebas

```bash
./scripts/test.sh
```

- `backend/tests/test_parity.py`: comprueba que todas las rutas de la versión de microservicios siguen montadas.
- `backend/tests/test_permissions.py`: verifica autenticación y permisos de extremo a extremo.
- Contra PostgreSQL: `CHURCH_DATABASE_URL=postgresql+psycopg2://... pytest`.

## Convenciones de código

- Backend: `ruff check` y `ruff format` (configuración en `backend/pyproject.toml`).
- Frontend: `npm run lint` (ESLint). Hay errores pendientes; no bloquean la compilación.
