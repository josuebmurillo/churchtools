# Frontend

SPA en React, TypeScript y Vite. Un mismo código produce dos aplicaciones:

| Variante | Comando de desarrollo | Build |
|---|---|---|
| Administración | `npm run dev` (https://localhost:8080) | `VITE_APP_VARIANT=admin npm run build` |
| Músicos | `npm run dev:music` (https://localhost:5174) | `VITE_APP_VARIANT=music npm run build` |

## Requisitos

- Node.js 20.
- Certificados locales en `frontend/certs/` (ver [docs/desarrollo.md](../docs/desarrollo.md)).

## Comandos

```bash
npm ci
npm run dev        # administración
npm run dev:music  # músicos
npm run build      # compila TypeScript y genera dist/
npm run lint       # ESLint (pendientes conocidos)
```

## Estructura

```
src/
  components/   Componentes reutilizables
  pages/        Vistas principales (AdminApp, MusicApp, LoginPage)
  services/     Cliente de la API (api.ts) y servicios por dominio
  store/        Estado global (zustand) y cliente de consultas (TanStack Query)
  types/        Tipos TypeScript
  utils/        Utilidades
```

La API se consume en `/api/<modulo>/...` (ver [docs/api.md](../docs/api.md)).
