#!/bin/sh
# Exercice de restauration (CDC §15 « Sauvegarde : une restauration de test est démontrée ») : la sauvegarde donnée
# est vérifiée puis restaurée sur un serveur PostgreSQL 18.6 NEUF et JETABLE (conteneur supprimé à la fin). La
# restauration contrôle l'historique des migrations et le nombre de lignes de chaque table (manifeste).
# Les fichiers sont seulement vérifiés dans le stockage configuré (aucun fichier existant n'est remplacé).
#
# Usage, depuis apps/api, API compilée :
#   ENV_FILE=/chemin/.env scripts/restore-drill.sh <dossier de sauvegarde>
# Aucune base existante n'est modifiée. Mot de passe du serveur jetable : aléatoire, fichier temporaire supprimé.
set -eu
BACKUP="${1:?Usage : ENV_FILE=… scripts/restore-drill.sh <dossier de sauvegarde>}"
ENV_FILE="${ENV_FILE:?ENV_FILE : fichier de configuration de l'API}"
HERE="$(cd "$(dirname "$0")" && pwd)"
IMAGE=docker.io/library/postgres:18.6-trixie@sha256:0377e72c5289ed2f98cf61b1a9c2db9eb9d300317fe14244492fbc94343b3d04
PORT="${DRILL_PORT:-55432}"
NAME="choofcv-restore-drill-$$"

umask 077
PASSWORD_FILE="$(mktemp)"
head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$PASSWORD_FILE"
trap 'docker stop "$NAME" >/dev/null 2>&1 || true; rm -f "$PASSWORD_FILE"' EXIT INT TERM

node dist/backup.js verify "$BACKUP"
docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD="$(cat "$PASSWORD_FILE")" \
  -p "127.0.0.1:$PORT:5432" "$IMAGE" >/dev/null
i=0
until docker exec "$NAME" pg_isready -U postgres -h 127.0.0.1 -q 2>/dev/null; do
  i=$((i + 1))
  [ "$i" -lt 60 ] || { echo "serveur jetable indisponible" >&2; exit 1; }
  sleep 1
done

DATABASE_HOST=127.0.0.1 DATABASE_PORT="$PORT" DATABASE_USER=postgres DATABASE_NAME=postgres \
  DATABASE_PASSWORD_FILE="$PASSWORD_FILE" BACKUP_PG_WRAPPER="${BACKUP_PG_WRAPPER:-$HERE/pg-client-docker.sh}" \
  node --env-file="$ENV_FILE" dist/backup.js restore "$BACKUP" --database choofcv_restore_drill
echo "Exercice réussi ; serveur jetable supprimé."
