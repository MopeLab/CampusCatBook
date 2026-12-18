FROM node:24.19.0-alpine AS build
WORKDIR /src
COPY package*.json .npmrc ./
RUN npm ci --ignore-scripts
COPY docs/openapi.json docs/
COPY miniprogram/src/theme.ts miniprogram/src/submissions.ts miniprogram/src/
COPY miniprogram/src/assets/home/calico.svg miniprogram/src/assets/home/
COPY admin-web admin-web
RUN npm run build:admin

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
ARG REVISION
LABEL org.opencontainers.image.revision=$REVISION
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/admin-web/dist /srv/admin
