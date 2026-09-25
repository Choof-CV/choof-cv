#!/usr/bin/env bash
# Génère, HORS du dépôt, la configuration S3 locale de compose.s3.yaml (LOT 02, D-041).
#   - choofcv-admin : administration et tests (création/suppression de buckets, CORS) ;
#   - choofcv-app   : usage applicatif, limité au bucket choofcv-dev (Read, List, Write, Tagging).
# Aucun accès anonyme. Clés aléatoires, jamais affichées. N'écrase jamais une configuration existante.
# Usage (Ubuntu / WSL) : bash infra/docker/seaweedfs/generate-local-s3-config.sh [répertoire]
# Répertoire par défaut : ~/.choofcv/s3
set -euo pipefail

DIR="${1:-$HOME/.choofcv/s3}"
REPO_ID="$(stat -c '%d:%i' "$(dirname "$0")/../../..")"
TARGET="$(realpath -m "$DIR")"

# Refus, avant toute création, d'un répertoire situé dans le dépôt. Comparaison par identité
# (périphérique:inode) de chaque ancêtre existant : couvre les liens symboliques et la casse
# ignorée des chemins Windows (/mnt/c).
p="$TARGET"
while :; do
  if [ -e "$p" ] && [ "$(stat -c '%d:%i' "$p")" = "$REPO_ID" ]; then
    echo "Refus : le répertoire des secrets ne doit pas être dans le dépôt ($TARGET)." >&2
    exit 1
  fi
  [ "$p" = / ] && break
  p="$(dirname "$p")"
done
mkdir -p "$TARGET"

if [ -e "$TARGET/s3.json" ]; then
  echo "Configuration existante conservée : $TARGET/s3.json"
  exit 0
fi

rand() {
  local v
  v="$(head -c 1024 /dev/urandom | tr -dc "$1" | head -c "$2")" || true
  [ "${#v}" -eq "$2" ] || { echo "Échec de génération d'une clé aléatoire." >&2; exit 1; }
  printf '%s' "$v"
}

case "$TARGET/" in
  "$HOME/.choofcv/"*) install -d -m 700 "$HOME/.choofcv" ;;
esac
chmod 755 "$TARGET"
umask 022
rand 'A-Z0-9' 20 > "$TARGET/admin_access_key"
rand 'A-Za-z0-9' 40 > "$TARGET/admin_secret_key"
rand 'A-Z0-9' 20 > "$TARGET/app_access_key"
rand 'A-Za-z0-9' 40 > "$TARGET/app_secret_key"

cat > "$TARGET/s3.json" <<EOF
{
  "identities": [
    {
      "name": "choofcv-admin",
      "credentials": [
        { "accessKey": "$(cat "$TARGET/admin_access_key")", "secretKey": "$(cat "$TARGET/admin_secret_key")" }
      ],
      "actions": ["Admin", "Read", "List", "Tagging", "Write"]
    },
    {
      "name": "choofcv-app",
      "credentials": [
        { "accessKey": "$(cat "$TARGET/app_access_key")", "secretKey": "$(cat "$TARGET/app_secret_key")" }
      ],
      "actions": ["Read:choofcv-dev", "List:choofcv-dev", "Write:choofcv-dev", "Tagging:choofcv-dev"]
    }
  ]
}
EOF
chmod 644 "$TARGET"/s3.json "$TARGET"/*_key
echo "Configuration S3 locale créée dans $TARGET (clés non affichées)."
