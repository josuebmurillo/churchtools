# Imagen de la SPA: administración, músicos o voluntarios según VITE_APP_VARIANT.
FROM node:20-alpine AS build
WORKDIR /app
ARG VITE_APP_VARIANT=admin
ENV VITE_APP_VARIANT=${VITE_APP_VARIANT}
# Direcciones públicas de cada app: los enlaces de invitación apuntan a la app que corresponde.
ARG VITE_ADMIN_APP_URL=""
ARG VITE_MUSIC_APP_URL=""
ARG VITE_VOLUNTEERS_APP_URL=""
ENV VITE_ADMIN_APP_URL=${VITE_ADMIN_APP_URL}
ENV VITE_MUSIC_APP_URL=${VITE_MUSIC_APP_URL}
ENV VITE_VOLUNTEERS_APP_URL=${VITE_VOLUNTEERS_APP_URL}
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
# Plantilla: el entrypoint de nginx genera /etc/nginx/conf.d/default.conf sustituyendo ${HTTPS_PORT}.
COPY nginx.conf /etc/nginx/templates/default.conf.template
# Puerto HTTPS publicado en el host, usado en la redirección desde HTTP.
ENV HTTPS_PORT=443
# Los certificados NO se copian a la imagen: se montan en tiempo de ejecución.
EXPOSE 80 443
CMD ["nginx", "-g", "daemon off;"]
