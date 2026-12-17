#!/usr/bin/env bash
# Ejecuta las pruebas del backend y compila el frontend (ambas variantes).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Backend: lint y pruebas"
cd "$ROOT/backend"
ruff check app tests
pytest -q

echo "==> Frontend: compilación de ambas variantes"
cd "$ROOT/frontend"
VITE_APP_VARIANT=admin npm run build
VITE_APP_VARIANT=music npm run build

echo "Pruebas completadas."
