// Configuración propia de las pruebas: no carga vite.config.ts, que lee los certificados HTTPS
// del servidor de desarrollo (en CI y en contenedores no existen).
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
