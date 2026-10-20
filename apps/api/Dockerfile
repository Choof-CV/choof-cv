# Image de l'API CHOOF CV (LOT 03) : API HTTP par défaut, worker via `node dist/worker.js`.
# Contexte de construction : racine du dépôt (espace de travail pnpm).
#   docker build -f apps/api/Dockerfile -t choofcv-api:local .
# Base : Node.js 24.12.0 bookworm-slim, Docker Official Images, épinglée par empreinte linux/amd64
# (D-043, D-044 ; provenance et licence : docs/TECHNICAL-DECISIONS.md, docs/LICENSE-INVENTORY.md).
# Exploitation (docs/DEPLOIEMENT-ET-REPRISE.md) :
#   comptes du personnel, dans l'image de l'API : node db/staff.ts create --role ADMIN|MODERATOR ...
#   migrations, image d'outillage séparée (jamais au démarrage de l'API) :
#     docker build -f apps/api/Dockerfile --target migrate -t choofcv-migrate:local .
#     docker run --rm -e DATABASE_HOST=... [...] choofcv-migrate:local up|down
#   sauvegardes et exercice de restauration, image séparée avec les outils PostgreSQL 18 (D-073) :
#     docker build -f apps/api/Dockerfile --target backup -t choofcv-backup:local .
ARG NODE_IMAGE=docker.io/library/node:24.12.0-bookworm-slim@sha256:6d8047885b91084ceff824c02950be237dafcbfd3d1b6e69d49c919868e806be
# FFmpeg (D-063, licence LGPL-3.0 validée) : build BtbN « lgpl » datée, copie durable Choof-CV/ffmpeg-build (D-072),
# même archive et même empreinte que la CI.
ARG FFMPEG_URL=https://github.com/Choof-CV/ffmpeg-build/releases/download/ffmpeg-n8.1.3-18-g46d899d7a0/ffmpeg-n8.1.3-18-g46d899d7a0-linux64-lgpl-8.1.tar.xz
ARG FFMPEG_SHA256=92c4e998938ad72f8ec6b1b7e290efa0fef1d48261fb87ac43e942e6a6096bf0
# Outils PostgreSQL 18.6 des sauvegardes (D-073) : même image épinglée que compose.yaml et restore-drill.sh.
ARG POSTGRES_IMAGE=docker.io/library/postgres:18.6-trixie@sha256:0377e72c5289ed2f98cf61b1a9c2db9eb9d300317fe14244492fbc94343b3d04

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

# Outillage des migrations : node-pg-migrate et ses dépendances (dont des paquets BlueOak-1.0.0, autorisés pour
# l'outillage seulement, D-036) restent hors de l'image de l'API. Image lancée ponctuellement par l'exploitant.
FROM build AS migrate
WORKDIR /repo/apps/api
USER node
ENTRYPOINT ["node", "db/cli.ts"]
CMD ["up"]

# FFmpeg : archive téléchargée et contrôlée par son empreinte SHA-256 (construction refusée sinon), extraite
# dans une étape jetée (l'outil de décompression xz n'entre pas dans l'image finale). Seuls le programme
# `ffmpeg`, sa licence et l'adresse des sources sont copiés ; l'encodeur H.264 OpenH264 est vérifié.
FROM ${NODE_IMAGE} AS ffmpeg
ARG FFMPEG_URL
ARG FFMPEG_SHA256
ADD --checksum=sha256:${FFMPEG_SHA256} ${FFMPEG_URL} /tmp/ffmpeg.tar.xz
RUN apt-get update \
  && apt-get install -y --no-install-recommends xz-utils \
  && mkdir -p /tmp/ffmpeg /opt/ffmpeg/bin \
  && tar -xJf /tmp/ffmpeg.tar.xz --strip-components=1 -C /tmp/ffmpeg \
  && mv /tmp/ffmpeg/bin/ffmpeg /opt/ffmpeg/bin/ffmpeg \
  && mv /tmp/ffmpeg/LICENSE.txt /opt/ffmpeg/LICENSE.txt \
  && printf 'FFmpeg, build BtbN « lgpl » (licence : LICENSE.txt, décision D-063)\nArchive : %s\nSources : https://github.com/BtbN/FFmpeg-Builds et https://ffmpeg.org/download.html\n' "${FFMPEG_URL}" > /opt/ffmpeg/SOURCES.txt \
  && /opt/ffmpeg/bin/ffmpeg -hide_banner -encoders | grep -F libopenh264

# Sauvegardes (D-073) : image PostgreSQL 18.6 officielle (pg_dump, pg_restore et serveur jetable de l'exercice de
# restauration) + programme Node.js de l'image de l'API + API compilée. Jamais lancée en continu : tâche planifiée.
# Placée avant `runtime`, qui reste l'image construite par défaut.
FROM ${POSTGRES_IMAGE} AS backup
COPY --from=base /usr/local/bin/node /usr/local/bin/node
RUN groupadd --gid 1000 node && useradd --uid 1000 --gid node --no-create-home --shell /usr/sbin/nologin node   && node --version
ENV NODE_ENV=production
WORKDIR /app
COPY --from=runtime-deps /repo/node_modules ./node_modules
COPY --from=runtime-deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY apps/api/package.json ./apps/api/package.json
COPY apps/api/scripts/restore-drill-local.sh ./apps/api/scripts/
WORKDIR /app/apps/api
USER node
ENTRYPOINT []
CMD ["node", "dist/backup.js"]

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 VIDEO_FFMPEG_PATH=/opt/ffmpeg/bin/ffmpeg
COPY --from=ffmpeg /opt/ffmpeg /opt/ffmpeg
WORKDIR /app
COPY --from=runtime-deps /repo/node_modules ./node_modules
COPY --from=runtime-deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY apps/api/package.json ./apps/api/package.json
# Comptes du personnel : script TypeScript exécuté directement par Node.js ; il lit la configuration et le
# hachage des mots de passe dans `src/` (sources copiées pour ce script ; l'API exécute `dist/`).
COPY apps/api/db/staff.ts ./apps/api/db/
COPY apps/api/src ./apps/api/src
WORKDIR /app/apps/api
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
