// Configuración propia de las pruebas: no carga vite.config.ts, que lee los certificados HTTPS
// del servidor de desarrollo (en CI y en contenedores no existen).
import { defineConfig } from 'vitest/config'

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node',
    // Las pruebas de pantallas (.test.tsx) corren con un navegador simulado.
    environmentMatchGlobs: [['src/**/*.test.tsx', 'jsdom']],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
})
