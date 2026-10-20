# Image du relais HTTPS (Caddy) contenant la console d'administration compilée (D-071).
# Contexte de construction : racine du dépôt (espace de travail pnpm).
#   docker build -f apps/admin/Dockerfile -t choofcv-proxy:local .
# Bases épinglées par empreinte linux/amd64 (D-043) : Node.js (même image que l'API) pour compiler la console,
# Caddy 2.11.7 (Apache-2.0, Docker Official Images, D-044) pour la servir. Configuration : infra/preproduction.
ARG NODE_IMAGE=docker.io/library/node:24.12.0-bookworm-slim@sha256:6d8047885b91084ceff824c02950be237dafcbfd3d1b6e69d49c919868e806be
ARG CADDY_IMAGE=docker.io/library/caddy:2.11.7-alpine@sha256:173b26306d711395accaeba8b67afcaad2a085ccb1e6bf26010bfe8c095a5229

FROM ${NODE_IMAGE} AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/config/package.json packages/config/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY apps/api/package.json apps/api/package.json
# La console reprend les schémas de l'API (zod) et quelques modules sans dépendance de l'application mobile
# (client HTTP, couleurs, masquage) : sources copiées, dépendances de l'API installées pour la compilation seule.
RUN pnpm install --frozen-lockfile --filter @choofcv/admin... --filter @choofcv/api
COPY packages/config packages/config
COPY apps/api/src apps/api/src
COPY apps/mobile/src apps/mobile/src
COPY apps/admin apps/admin
RUN pnpm --filter @choofcv/admin build

FROM ${CADDY_IMAGE}
COPY infra/preproduction/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/admin/dist /srv/admin
