#!/usr/bin/env bash
# Validation du lancement du serveur (infra/preproduction/compose.yaml) avec les vraies images, sur un poste
# Ubuntu/WSL ou en CI : base PostgreSQL jetable (image épinglée de compose.yaml), migrations par le service
# « migrate », API, worker et relais Caddy en HTTP local (sans certificat), contrôles par le relais, puis sauvegarde
# et exercice de restauration par le service « backup ».
# Usage : bash infra/preproduction/validate.sh <image API> <image des migrations> <image du relais> <image de sauvegarde>
# Projet Compose temporaire préfixé « choofcv-validate » et supprimé à la fin (volumes compris).
set -euo pipefail
API_IMAGE="${1:?Usage : validate.sh <image API> <image des migrations> <image du relais> <image de sauvegarde>}"
MIGRATE_IMAGE="${2:?image des migrations manquante}"
PROXY_IMAGE="${3:?image du relais manquante}"
BACKUP_IMAGE="${4:?image de sauvegarde manquante}"
cd "$(dirname "$0")/../.."
PROJECT="choofcv-validate-$$"
PORT="${VALIDATE_PORT:-38180}"
WORK="$(mktemp -d)"
PG_IMAGE="$(awk '/^[[:space:]]*image:[[:space:]]*docker\.io\/library\/postgres/ {print $2; exit}' compose.yaml)"
API_HOST="api.choofcv.localhost"
ADMIN_HOST="admin.choofcv.localhost"

export CHOOFCV_API_IMAGE="$API_IMAGE" CHOOFCV_MIGRATE_IMAGE="$MIGRATE_IMAGE" CHOOFCV_PROXY_IMAGE="$PROXY_IMAGE"
export CHOOFCV_BACKUP_IMAGE="$BACKUP_IMAGE" CHOOFCV_BACKUP_DIR="$WORK/backups" CHOOFCV_BACKUP_KEEP=2
export CHOOFCV_ENV_FILE="$WORK/choofcv.env" CHOOFCV_SECRETS_DIR="$WORK/secrets"
export CHOOFCV_API_SITE="http://$API_HOST" CHOOFCV_ADMIN_SITE="http://$ADMIN_HOST"
export CHOOFCV_HTTP_PORT="127.0.0.1:$PORT" CHOOFCV_HTTPS_PORT="127.0.0.1:$((PORT + 1))"
export VALIDATE_PG_IMAGE="$PG_IMAGE"

compose() {
  docker compose -p "$PROJECT" -f infra/preproduction/compose.yaml -f "$WORK/compose.validate.yaml" "$@"
}

cleanup() {
  # Sauvegardes écrites par le compte « node » du conteneur (0700) : supprimées par ce même compte (le root du
  # conteneur, sans aucune capacité, ne le pourrait pas).
  if [ -d "$WORK/backups" ]; then
    compose run --rm --no-deps backup sh -c "rm -rf /backups/*" >/dev/null 2>&1 || true
  fi
  compose --profile outils down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
  echo "ÉCHEC : $*" >&2
  compose logs --tail 20 >&2 || true
  exit 1
}

[ -n "$PG_IMAGE" ] || fail "image PostgreSQL introuvable dans compose.yaml"

# Base jetable ajoutée au seul projet de validation (en préproduction : PostgreSQL géré de l'hébergeur).
cat > "$WORK/compose.validate.yaml" <<'YAML'
services:
  db:
    image: ${VALIDATE_PG_IMAGE}
    environment:
      POSTGRES_DB: choofcv_validate
      POSTGRES_USER: choofcv_validate
      POSTGRES_PASSWORD_FILE: /run/secrets/database-password
    volumes:
      - ${CHOOFCV_SECRETS_DIR}:/run/secrets:ro
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "choofcv_validate", "-d", "choofcv_validate"]
      interval: 2s
      retries: 60
  api:
    depends_on:
      db: { condition: service_healthy }
YAML

# Configuration au format de infra/preproduction.env.example, base locale non chiffrée (jetable).
mkdir -p "$WORK/secrets"
head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$WORK/secrets/database-password"
chmod 755 "$WORK/secrets"
chmod 644 "$WORK/secrets/database-password"
cat > "$CHOOFCV_ENV_FILE" <<'ENV'
NODE_ENV=production
LOG_LEVEL=info
OPENAPI_ENABLED=false
DATABASE_HOST=db
DATABASE_PORT=5432
DATABASE_NAME=choofcv_validate
DATABASE_USER=choofcv_validate
DATABASE_PASSWORD_FILE=/run/secrets/database-password
DATABASE_SSL_MODE=disable
ENV

echo "images : $API_IMAGE, $MIGRATE_IMAGE, $PROXY_IMAGE, $BACKUP_IMAGE"
compose config --quiet || fail "compose.yaml invalide"

compose up -d --wait db >/dev/null 2>&1 || fail "PostgreSQL de validation indisponible"
migrated="$(compose run --rm migrate up 2>&1)" || { tail -10 <<<"$migrated" >&2; fail "migrations en échec"; }
grep -q '^Appliquées : ' <<<"$migrated" || fail "migrations : sortie inattendue"
echo "migrations (service migrate) : OK"

compose up -d --wait --wait-timeout 120 api worker proxy >/dev/null 2>&1 || fail "démarrage des services en échec"
echo "services démarrés : api (sain), worker, proxy"

request() { curl -sS -o "$WORK/body" -D "$WORK/headers" -w '%{http_code}' -H "Host: $1" "http://127.0.0.1:$PORT$2"; }
header() { grep -i "^$1:" "$WORK/headers" | head -1 | cut -d: -f2- | tr -d '\r' | sed 's/^ //'; }

status="$(request "$API_HOST" /health)"
[ "$status" = 200 ] || fail "/health par le relais : $status"
[ "$(cat "$WORK/body")" = '{"status":"ok","checks":{"database":"up"}}' ] || fail "/health inattendu : $(cat "$WORK/body")"
[ "$(header Strict-Transport-Security)" = "max-age=31536000" ] || fail "en-tête HSTS absent"
[ "$(header X-Content-Type-Options)" = "nosniff" ] || fail "en-tête nosniff absent"
[ -z "$(header Server)" ] || fail "en-tête Server encore présent"
echo "API par le relais : GET /health 200, en-têtes de sécurité présents"

status="$(request "$ADMIN_HOST" /)"
[ "$status" = 200 ] || fail "console : GET / répond $status"
grep -q '<div id="root">' "$WORK/body" || fail "console : page d'accueil inattendue"
[ "$(header X-Frame-Options)" = "DENY" ] || fail "console : X-Frame-Options absent"
status="$(request "$ADMIN_HOST" /signalements/123)"
[ "$status" = 200 ] && grep -q '<div id="root">' "$WORK/body" || fail "console : adresse interne non servie ($status)"
status="$(request "$ADMIN_HOST" /v1/inconnu)"
[ "$status" = 404 ] && [[ "$(header Content-Type)" == application/problem+json* ]] \
  || fail "console : /v1 non relayé vers l'API ($status $(header Content-Type))"
echo "console par le relais : page, adresses internes et /v1 relayé vers l'API"

for service in api worker; do
  [ "$(compose exec -T "$service" id -u)" != 0 ] || fail "$service tourne en root"
  if compose exec -T "$service" sh -c 'touch /app/ecriture' >/dev/null 2>&1; then
    fail "$service : système de fichiers inscriptible"
  fi
done
compose exec -T worker sh -c 'touch /tmp/ecriture && rm /tmp/ecriture' || fail "worker : /tmp non inscriptible"
echo "api et worker : non root, système de fichiers en lecture seule, /tmp du worker inscriptible"

compose run --rm --no-deps api node db/staff.ts list >/dev/null 2>&1 || fail "comptes du personnel (db/staff.ts) en échec"
# Code 1 attendu ici (configuration de validation : ni TLS, ni S3, ni SMTP) ; 2 ou plus : outil inutilisable.
preflight=0
compose run --rm --no-deps api node dist/preflight.js >/dev/null 2>&1 || preflight=$?
[ "$preflight" -le 1 ] || fail "contrôle de préparation (dist/preflight.js) inutilisable (code $preflight)"
echo "outils d'exploitation dans le conteneur : comptes du personnel, contrôle de préparation"

sleep 5
[ "$(docker inspect -f '{{.State.Status}} {{.RestartCount}}' "$(compose ps -q worker)")" = "running 0" ] \
  || fail "worker arrêté ou redémarré"
echo "worker : actif, aucun redémarrage"

# Sauvegardes : trois de suite avec une conservation de 2, puis exercice de restauration sur la plus récente.
mkdir -p "$WORK/backups" && chmod 777 "$WORK/backups"
for _ in 1 2 3; do
  out="$(compose run --rm --no-deps backup 2>&1)" || { tail -10 <<<"$out" >&2; fail "sauvegarde en échec"; }
  sleep 1
done
grep -q "^Sauvegarde complète" <<<"$out" || fail "sauvegarde : sortie inattendue"
in_backup() { compose run --rm --no-deps backup sh -c "$1" 2>/dev/null | tr -d '\r'; }
count="$(in_backup 'ls -d /backups/choofcv-* | wc -l' | tr -d '[:space:]')"
[ "$count" = 2 ] || fail "conservation : 2 sauvegardes attendues, $count trouvées"
latest="$(in_backup 'ls -d /backups/choofcv-* | tail -1')"
echo "sauvegardes (service backup) : complètes, conservation des 2 plus récentes"
drill="$(compose run --rm --no-deps backup sh scripts/restore-drill-local.sh "$latest" 2>&1)" \
  || { tail -15 <<<"$drill" >&2; fail "exercice de restauration en échec"; }
grep -q "^Restauration terminée" <<<"$drill" || fail "exercice de restauration : sortie inattendue"
grep -q "^Exercice réussi" <<<"$drill" || fail "exercice de restauration : fin inattendue"
echo "exercice de restauration (serveur PostgreSQL jetable dans le conteneur) : $(grep -o "[0-9]* tables vérifiées" <<<"$drill")"
echo "VALIDATION DU LANCEMENT DU SERVEUR : OK"
