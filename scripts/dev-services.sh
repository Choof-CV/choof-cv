#!/usr/bin/env bash
# Services locaux du LOT 02 : PostgreSQL (compose.yaml), SeaweedFS (compose.s3.yaml), Mailpit (compose.mailpit.yaml).
# Usage (Ubuntu / WSL, depuis n'importe quel répertoire) : bash scripts/dev-services.sh <up|down|status>
#   up     : valide les trois configurations, puis démarre les services et attend qu'ils soient prêts ;
#   down   : arrête puis supprime conteneurs et réseaux ; les volumes (données) sont CONSERVÉS ;
#   status : état des conteneurs et sondes de santé.
# Variables requises : fichier .env à la racine du dépôt ou environnement (voir .env.example, docs/LOCAL-RUNBOOK.md).
# Ne jamais ajouter « -v » / « --volumes » à « down » : cela supprimerait les données locales.
set -euo pipefail
cd "$(dirname "$0")/.."

FILES=(compose.yaml compose.s3.yaml compose.mailpit.yaml)

fail() {
  echo "dev-services : $*" >&2
  exit 1
}

probe() {
  if "${@:2}" >/dev/null 2>&1; then echo "  $1 : OK"; else echo "  $1 : ÉCHEC"; fi
}

status() {
  for f in "${FILES[@]}"; do
    docker compose -f "$f" ps --all
  done
  echo "Sondes de santé :"
  probe "PostgreSQL (127.0.0.1:5432)" docker exec choofcv-postgres pg_isready -U choofcv_dev -d choofcv_dev
  probe "SeaweedFS S3 (http://127.0.0.1:8333/healthz)" curl -fsS -m 5 http://127.0.0.1:8333/healthz
  probe "Mailpit (http://127.0.0.1:8025/readyz)" curl -fsS -m 5 http://127.0.0.1:8025/readyz
}

command -v docker >/dev/null 2>&1 || fail "commande docker introuvable (installer Docker Engine dans Ubuntu : docs/LOCAL-RUNBOOK.md)."
docker info >/dev/null 2>&1 || fail "le démon Docker ne répond pas (service arrêté, ou utilisateur hors du groupe docker)."

action="${1:-}"
case "$action" in
  up | down | status) ;;
  *)
    echo "Usage : bash scripts/dev-services.sh <up|down|status>" >&2
    exit 2
    ;;
esac

# Toutes les configurations sont validées avant d'agir : une variable manquante arrête tout avec un message explicite.
for f in "${FILES[@]}"; do
  docker compose -f "$f" config --quiet || fail "configuration invalide ou variable manquante dans $f (voir .env.example)."
done

case "$action" in
  up)
    for f in "${FILES[@]}"; do
      docker compose -f "$f" up --detach --pull missing --wait --wait-timeout 120
    done
    status
    ;;
  down)
    for ((i = ${#FILES[@]} - 1; i >= 0; i--)); do
      docker compose -f "${FILES[$i]}" down
    done
    echo "Services arrêtés ; volumes conservés :"
    docker volume ls --filter name=choofcv- --format '  {{.Name}}'
    ;;
  status)
    status
    ;;
esac
