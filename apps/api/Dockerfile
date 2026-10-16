# Image de l'API CHOOF CV (LOT 03) : API HTTP par défaut, worker via `node dist/worker.js`.
# Contexte de construction : racine du dépôt (espace de travail pnpm).
#   docker build -f apps/api/Dockerfile -t choofcv-api:local .
# Base : Node.js 24.12.0 bookworm-slim, Docker Official Images, épinglée par empreinte linux/amd64
# (D-043, D-044 ; provenance et licence : docs/TECHNICAL-DECISIONS.md, docs/LICENSE-INVENTORY.md).
ARG NODE_IMAGE=docker.io/library/node:24.12.0-bookworm-slim@sha256:6d8047885b91084ceff824c02950be237dafcbfd3d1b6e69d49c919868e806be

FROM ${NODE_IMAGE} AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/config/package.json packages/config/package.json
COPY apps/api/package.json apps/api/package.json

# Compilation : dépendances complètes, sources, `tsc`.
FROM base AS build
RUN pnpm install --frozen-lockfile --filter @choofcv/api...
COPY packages/config packages/config
COPY apps/api apps/api
RUN pnpm --filter @choofcv/api build

# Dépendances d'exécution uniquement (aucun outil de développement ni de test dans l'image finale).
FROM base AS runtime-deps
RUN pnpm install --frozen-lockfile --prod --filter @choofcv/api

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=runtime-deps /repo/node_modules ./node_modules
COPY --from=runtime-deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY apps/api/migrations ./apps/api/migrations
COPY apps/api/restored-migrations ./apps/api/restored-migrations
COPY apps/api/public ./apps/api/public
COPY apps/api/package.json ./apps/api/package.json
WORKDIR /app/apps/api
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
