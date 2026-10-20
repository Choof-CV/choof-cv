#!/bin/sh
# Exercice de restauration sur le serveur (CDC §15 « Sauvegarde : une restauration de test est démontrée »), dans
# l'image de sauvegarde (Dockerfile, cible `backup`, D-073) : même contrôle que scripts/restore-drill.sh, mais le
# serveur PostgreSQL 18.6 NEUF et JETABLE est lancé dans le conteneur lui-même (dossier temporaire supprimé à la
# fin), sans Docker sur la machine. La restauration contrôle l'historique des migrations et le nombre de lignes de
# chaque table (manifeste) ; les fichiers sont vérifiés dans le stockage configuré, seuls les absents sont réécrits.
#
# Usage (serveur, docs/PREPRODUCTION-SCALEWAY.md) :
#   docker compose -f infra/preproduction/compose.yaml --profile outils run --rm backup \
#     sh scripts/restore-drill-local.sh /backups/choofcv-<date>
# Aucune base existante n'est modifiée. Mot de passe du serveur jetable : aléatoire, fichier temporaire supprimé.
set -eu
BACKUP="${1:?Usage : scripts/restore-drill-local.sh <dossier de sauvegarde>}"
PORT="${DRILL_PORT:-55432}"

umask 077
WORK="$(mktemp -d)"
cleanup() {
  pg_ctl -D "$WORK/data" -m fast stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT INT TERM

node dist/backup.js verify "$BACKUP"
head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$WORK/password"
initdb -D "$WORK/data" -U postgres --pwfile="$WORK/password" --auth=scram-sha-256 >/dev/null
pg_ctl -D "$WORK/data" -l "$WORK/server.log" -w \
  -o "-c listen_addresses=127.0.0.1 -p $PORT -k $WORK" start >/dev/null \
  || { cat "$WORK/server.log" >&2; exit 1; }

# Serveur local non chiffré : l'autorité TLS de l'hébergeur ne s'applique pas (DATABASE_SSL_CA_FILE retirée).
env -u DATABASE_SSL_CA_FILE \
  DATABASE_HOST=127.0.0.1 DATABASE_PORT="$PORT" DATABASE_USER=postgres DATABASE_NAME=postgres \
  DATABASE_PASSWORD_FILE="$WORK/password" DATABASE_SSL_MODE=disable \
  node dist/backup.js restore "$BACKUP" --database choofcv_restore_drill
echo "Exercice réussi ; serveur jetable supprimé."
