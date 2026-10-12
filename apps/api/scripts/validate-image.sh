#!/usr/bin/env bash
# Validation d'une image de l'API (CI et poste local Ubuntu/WSL) : utilisateur non root, démarrage,
# /health avec une vraie base PostgreSQL (image épinglée de compose.yaml), OpenAPI, erreur RFC 9457, FFmpeg
# (D-063) avec sa licence, comptes du personnel ; avec l'image d'outillage, migrations réelles avant le démarrage.
# Usage : bash apps/api/scripts/validate-image.sh <image> [<image des migrations>]
# Ressources temporaires préfixées « choofcv-api-validate » et supprimées à la fin ; aucune autre n'est touchée.
set -euo pipefail
IMAGE="${1:?Usage : validate-image.sh <image> [<image des migrations>]}"
MIGRATE_IMAGE="${2:-}"
cd "$(dirname "$0")/../../.."
PREFIX="choofcv-api-validate-$$"
NETWORK="$PREFIX-net"
DB="$PREFIX-db"
API="$PREFIX-api"
PORT="${VALIDATE_PORT:-38080}"
SECRETS="$(mktemp -d)"
PG_IMAGE="$(awk '/^[[:space:]]*image:[[:space:]]*docker\.io\/library\/postgres/ {print $2; exit}' compose.yaml)"

cleanup() {
  # -v : supprime aussi le volume anonyme déclaré par l'image PostgreSQL de ces seuls conteneurs temporaires.
  docker rm -f -v "$API" "$DB" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  rm -rf "$SECRETS"
}
trap cleanup EXIT

fail() {
  echo "ÉCHEC : $*" >&2
  docker logs "$API" 2>&1 | tail -20 >&2 || true
  exit 1
}

[ -n "$PG_IMAGE" ] || fail "image PostgreSQL introuvable dans compose.yaml"
echo "image testée : $IMAGE"
echo "base de test : $PG_IMAGE"

# Mot de passe éphémère, lisible par l'utilisateur « node » (uid 1000) du conteneur.
head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$SECRETS/db_password"
chmod 755 "$SECRETS"
chmod 644 "$SECRETS/db_password"

docker network create "$NETWORK" >/dev/null
docker run -d --name "$DB" --network "$NETWORK" \
  -e POSTGRES_DB=choofcv_it -e POSTGRES_USER=choofcv_it \
  -e POSTGRES_PASSWORD_FILE=/run/secrets/db_password \
  -v "$SECRETS/db_password:/run/secrets/db_password:ro" \
  "$PG_IMAGE" >/dev/null
for _ in $(seq 1 120); do
  docker exec "$DB" pg_isready -U choofcv_it -d choofcv_it >/dev/null 2>&1 && break
  sleep 1
done
if ! docker exec "$DB" pg_isready -U choofcv_it -d choofcv_it >/dev/null 2>&1; then
  docker logs "$DB" 2>&1 | tail -15 >&2 || true
  fail "PostgreSQL de test indisponible"
fi

migrate() {
  docker run --rm --network "$NETWORK" \
    -e DATABASE_HOST="$DB" -e DATABASE_NAME=choofcv_it -e DATABASE_USER=choofcv_it \
    -e DATABASE_PASSWORD_FILE=/run/secrets/db_password \
    -v "$SECRETS/db_password:/run/secrets/db_password:ro" \
    "$MIGRATE_IMAGE" "$@" 2>&1
}

if [ -n "$MIGRATE_IMAGE" ]; then
  migrated="$(migrate up)" || { tail -10 <<<"$migrated" >&2; fail "migrations en échec"; }
  applied="$(grep -o '^Appliquées : .*' <<<"$migrated")" || fail "migrations : sortie inattendue"
  echo "migrations : $(tr ',' '\n' <<<"$applied" | wc -l) appliquées"
  again="$(migrate up)" || fail "second passage des migrations en échec"
  grep -q '^Aucune migration à exécuter' <<<"$again" || fail "second passage : migrations encore en attente"
  echo "second passage des migrations : rien à faire"
fi

docker run -d --name "$API" --network "$NETWORK" -p "127.0.0.1:$PORT:3000" \
  -e DATABASE_HOST="$DB" -e DATABASE_NAME=choofcv_it -e DATABASE_USER=choofcv_it \
  -e DATABASE_PASSWORD_FILE=/run/secrets/db_password -e OPENAPI_ENABLED=true \
  -v "$SECRETS/db_password:/run/secrets/db_password:ro" \
  "$IMAGE" >/dev/null

user="$(docker exec "$API" id -u)"
[ "$user" != "0" ] || fail "le processus tourne en root"
echo "utilisateur du conteneur : uid $user ($(docker exec "$API" id -un))"

for _ in $(seq 1 60); do
  curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break
  sleep 1
done
health="$(curl -fsS "http://127.0.0.1:$PORT/health")" || fail "/health ne répond pas 200"
[ "$health" = '{"status":"ok","checks":{"database":"up"}}' ] || fail "/health inattendu : $health"
echo "GET /health : 200 $health"

openapi_version="$(curl -fsS "http://127.0.0.1:$PORT/openapi.json" | grep -o '"openapi":"3\.[0-9.]*"')" \
  || fail "/openapi.json indisponible"
echo "GET /openapi.json : 200 $openapi_version"

not_found="$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "http://127.0.0.1:$PORT/v1/inconnu")"
case "$not_found" in
  "404 application/problem+json"*) echo "GET /v1/inconnu : $not_found" ;;
  *) fail "404 attendu en application/problem+json, obtenu : $not_found" ;;
esac

logs="$(docker logs "$API" 2>&1)"
grep -q '"msg":"request completed"' <<<"$logs" || fail "logs JSON de requête absents"
grep -q '"requestId":' <<<"$logs" || fail "identifiant de corrélation absent des logs"
echo "logs JSON corrélés : OK"

# Sorties lues en entier avant le filtrage (avec pipefail, « grep -q » couperait la commande précédente).
ffmpeg_output="$(docker exec "$API" sh -c '"$VIDEO_FFMPEG_PATH" -hide_banner -version')" \
  || fail "FFmpeg absent ou non exécutable (VIDEO_FFMPEG_PATH)"
ffmpeg_version="${ffmpeg_output%%$'\n'*}"
encoders="$(docker exec "$API" sh -c '"$VIDEO_FFMPEG_PATH" -hide_banner -encoders')" \
  || fail "liste des encodeurs FFmpeg indisponible"
grep -qF libopenh264 <<<"$encoders" || fail "encodeur H.264 OpenH264 absent"
docker exec "$API" test -s /opt/ffmpeg/LICENSE.txt || fail "licence de FFmpeg absente de l'image"
docker exec "$API" test -s /opt/ffmpeg/SOURCES.txt || fail "adresse des sources de FFmpeg absente de l'image"
echo "FFmpeg : $ffmpeg_version (OpenH264, licence et sources présentes)"

if [ -n "$MIGRATE_IMAGE" ]; then
  docker exec "$API" node db/staff.ts list >/dev/null || fail "commande des comptes du personnel en échec"
  echo "comptes du personnel (node db/staff.ts list) : OK"
fi
echo "VALIDATION DE L'IMAGE : OK"
