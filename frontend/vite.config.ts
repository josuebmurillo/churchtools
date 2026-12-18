import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'

// Desarrollo local: HTTPS con certificados de mkcert (ver docs/desarrollo.md).
// Las peticiones a /api se reenvían al backend sin reescribir la ruta.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  server: {
    ...(command === 'serve'
      ? {
          https: {
            key: fs.readFileSync('./certs/localhost+3-key.pem'),
            cert: fs.readFileSync('./certs/localhost+3.pem'),
          },
        }
      : {}),
    host: true,
    port: 8080,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
}))
