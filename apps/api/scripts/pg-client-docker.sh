#!/bin/sh
# Outils clients PostgreSQL 18.6 (pg_dump, pg_restore…) depuis l'image épinglée de compose.yaml, pour un poste
# sans paquet postgresql-client. Usage : BACKUP_PG_WRAPPER=apps/api/scripts/pg-client-docker.sh.
# Connexion par les variables PG* héritées (mot de passe : PGPASSWORD, jamais dans les arguments). Réseau de
# l'hôte : le serveur est joint à la même adresse que depuis l'hôte (ex. 127.0.0.1:5432).
set -eu
exec docker run --rm -i --network host \
  -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE \
  docker.io/library/postgres:18.6-trixie@sha256:0377e72c5289ed2f98cf61b1a9c2db9eb9d300317fe14244492fbc94343b3d04 \
  "$@"
