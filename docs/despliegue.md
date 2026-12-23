# Despliegue en un servidor

Guía para publicar la plataforma en un servidor propio o un VPS, con un subdominio por app y HTTPS real.

## Requisitos del servidor

Medido en el equipo de desarrollo con los datos de demostración (diciembre de 2026):

| Pieza | Memoria en uso | Imagen |
|---|---|---|
| Backend (FastAPI, un proceso) | ~90 MB | 1,77 GB |
| PostgreSQL 15 | ~50 MB | 430 MB |
| Tres frontends (nginx) | ~10 MB cada uno | ~75 MB cada uno |
| Proxy (Caddy) y respaldo diario | pocos MB | ~50 MB |

Los picos vienen de dos tareas: preparar un ZIP de multipistas (ffmpeg, 4 pistas a la vez) y detectar las secciones de la guía (faster-whisper, modelo `base`: unos cientos de MB durante unos segundos).

| | Mínimo | Recomendado |
|---|---|---|
| CPU | 2 vCPU | 4 vCPU (las cargas de ZIP terminan antes) |
| RAM | 2 GB + 2 GB de swap | 4 GB |
| Disco | 30 GB SSD | 60 GB SSD |
| Sistema | Linux x86_64, por ejemplo Ubuntu 22.04 o 24.04 LTS | igual |
| Software | Docker Engine 24+ con Docker Compose v2.24+ | igual |

### Cuánto crece el disco

| Qué | Cuánto |
|---|---|
| Multipistas | Solo se guarda el MP3 de ensayo: 40 MB (8 pistas) a 140 MB (23 pistas) por canción. 100 canciones ≈ 10 GB. |
| Carga de un ZIP | Mientras se prepara se guardan el ZIP y sus pistas: deja libre al menos 2 veces el ZIP más grande (límite: 2 GB por ZIP). |
| Base de datos | Pocos MB (12 MB con los datos de demostración). |
| PDF de canciones | Lo que pesen los charts subidos. |
| Imágenes de Docker | ~3 GB, más la versión anterior mientras se actualiza. |

### Red

- Un dominio con tres subdominios apuntando a la IP del servidor (registros A o AAAA), por ejemplo `admin.midominio.org`, `musicos.midominio.org` y `voluntarios.midominio.org`.
- Abiertos al público solo los puertos **80** y **443** (y 22 para administrar). Caddy usa el 80 para obtener los certificados de Let's Encrypt.
- Transferencia: antes de ensayar, cada músico descarga la canción completa (40 a 140 MB). Por ejemplo, 10 músicos ensayando un setlist de 6 canciones suman unos 5 GB; al volver a abrir una canción, el navegador reutiliza lo descargado. Elige un plan con buena velocidad de subida y transferencia mensual suficiente.

## Requisitos del cliente

| | Requisito |
|---|---|
| Navegador | Chrome, Edge, Firefox o Safari de los últimos 2 años, con JavaScript activado |
| Conexión | HTTPS |
| Pantalla | Desde 360 px de ancho (celular) |
| Almacenamiento del navegador | Permitido: ahí se guarda la sesión |

Para **ensayar con multipistas**, lo más exigente:

- Al menos 4 GB de RAM en el equipo: la canción completa queda en la memoria del navegador mientras se ensaya (unos 140 MB con 23 pistas).
- Wifi o una buena conexión de datos: la canción se descarga entera antes de sonar.
- Permitir que la página reproduzca audio (si el navegador lo bloquea, basta con tocar Reproducir).

Sin probar todavía: el ensayo de canciones con muchas pistas en celulares de gama baja y con datos móviles lentos.

## Cómo queda armado

```
internet ──80/443──▶ proxy (Caddy, HTTPS con Let's Encrypt)
                       ├─ admin.…        ▶ frontend             ─┐
                       ├─ musicos.…      ▶ music-frontend        ├─ /api ▶ backend ▶ PostgreSQL
                       └─ voluntarios.…  ▶ volunteers-frontend  ─┘
```

- `docker-compose.prod.yml` se suma a `docker-compose.yml`: agrega el proxy, cierra los puertos de los demás servicios (backend y frontends quedan solo dentro de la red de Docker) y hace que todo se reinicie solo.
- `deploy/Caddyfile` elige el frontend por subdominio. Caddy no limita el tamaño de lo que se sube, así que los ZIP de hasta 2 GB pasan; el límite lo pone el nginx de cada frontend.
- Cada frontend sigue sirviendo HTTPS dentro de la red de Docker con el certificado de `frontend/certs/`; ese certificado no lo ve el público, solo el proxy.

## Instalación

1. **Docker:** instala Docker Engine y el plugin de Compose siguiendo la guía oficial para tu distribución. Comprueba con `docker compose version` (2.24 o más nuevo).
2. **Código:** `git clone https://github.com/josuebmurillo/churchtools.git && cd churchtools`.
3. **Certificado interno de los frontends** (no es el público; vale uno autofirmado):

   ```bash
   mkdir -p frontend/certs
   docker run --rm -v "$PWD/frontend/certs:/c" alpine/openssl req -x509 -newkey rsa:2048 -nodes \
     -days 3650 -subj /CN=interno -keyout /c/localhost+3-key.pem -out /c/localhost+3.pem
   ```

4. **`.env`:** `cp .env.example .env` y completa:

   | Variable | Valor |
   |---|---|
   | `SECURITY_SECRET_KEY` | Clave larga y aleatoria, por ejemplo `openssl rand -hex 32` |
   | `POSTGRES_PASSWORD` | Contraseña nueva de la base (no dejes `postgres`) |
   | `ADMIN_DOMAIN`, `MUSIC_DOMAIN`, `VOLUNTEERS_DOMAIN` | Los tres subdominios, sin `https://` |
   | `ADMIN_APP_URL`, `MUSIC_APP_URL`, `VOLUNTEERS_APP_URL` | Las mismas direcciones con `https://` (enlaces de invitación) |
   | `ACME_EMAIL` | Correo para avisos de Let's Encrypt |
   | `BACKUP_HOST_DIR` | Carpeta de respaldos, idealmente otro disco o almacenamiento montado |

5. **Levantar:**

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```

   La primera vez tarda varios minutos (construye las imágenes y descarga el modelo de transcripción). Caddy pide los certificados al primer acceso de cada subdominio.

6. **Comprobar:**

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml ps        # todo "running" / "healthy"
   curl -I https://admin.midominio.org                                         # 200
   curl https://admin.midominio.org/api/health                                 # {"status":"ok",...}
   ```

7. **Primera cuenta:** abre la app de administración. En una instalación sin cuentas, la primera se crea desde la pantalla de inicio y queda como administradora. Las demás se crean por invitación (Usuarios → Invitaciones).

Para no repetir los `-f`, en el servidor puedes poner en `.env`:
`COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml`. Así basta con `docker compose up -d --build`.

## Actualizar

```bash
git pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm -e BACKUP_ONCE=1 db-backup   # respaldo antes
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Las migraciones de la base se aplican solas al arrancar el backend ([migraciones.md](migraciones.md)).

## Operación

- **Respaldos:** el servicio `db-backup` respalda la base cada día ([respaldos.md](respaldos.md)). Lleva copias fuera del servidor. Los volúmenes `pdfs_data` y `multitracks_data` (charts y audios) no entran en ese respaldo: cópialos aparte o guarda los ZIP originales.
- **Registros:** `docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f backend` (o `proxy`, `frontend`...).
- **Espacio de multipistas viejas:** `docker compose exec backend python -m app.modules.multitracks.compact --dry-run` ([desarrollo.md](desarrollo.md#audio-para-ensayar)).
- **Alerta si el sitio se cae:** todavía no viene incluida. Un servicio externo gratuito que consulte `https://admin.midominio.org/api/health` cada pocos minutos alcanza.
