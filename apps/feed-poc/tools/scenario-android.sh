#!/usr/bin/env bash
# Scénario de mesure Android du POC feed (LOT 05, contrat de mesure V1, branche poc/feed-perf uniquement).
#
# NE PAS EXÉCUTER tant que ne sont pas validés : Android SDK Platform-Tools (adb) et sa licence, l'appareil de
# test, le build release de l'application du POC. Script préparé à l'avance ; il n'a jamais été lancé.
# Il ne mesure rien par lui-même : il lance le run, collecte des sorties brutes (formats à confirmer sur
# l'appareil) que tools/parse-adb.mjs interprète ensuite.
#
# Usage : bash apps/feed-poc/tools/scenario-android.sh <package> <run_id>
# Variables :
#   PROFILE (wifi | mobile-avg, profil avec lequel tools/hls-server.mjs a été lancé ; obligatoire)
#   MEASURED_DOWN_KBPS, MEASURED_RTT_MS (mesurés avant la série ; vides si non mesurés)
#   REFRESH_HZ (fréquence d'affichage de l'appareil ; obligatoire, relevée par l'opérateur)
#   WARMUP (0 | 1, défaut 0), BUILD_TYPE (défaut release)
#   EXTERNAL (capacités collectées hors application, défaut process_liveness,memory,gfxinfo,server_bytes)
#   SWIPES (100), INTERVAL_S (3), CONTINUOUS_S (600), FEED_POC_PORT (8787), ADB (adb),
#   ANDROID_SERIAL (obligatoire si plusieurs appareils sont connectés).
#
# Un run = un run_id, transmis à tous :
#   - application : URL de lancement choofcvfeedpoc://run?run_id=…&git_sha=… (src/metrics/runConfig.ts) ;
#   - serveur HLS : l'application demande /r/<run_id>/… → runs/<run_id>.server.jsonl ;
#   - collectes adb : runs/<run_id>/ ; synthèse runs/<run_id>.adb.json ;
#   - mesures de l'application : POST /metrics → runs/<run_id>.jsonl (optionnel) et, toujours, journal de
#     l'application → runs/<run_id>/app-log.jsonl.
# Le SHA Git est celui de HEAD ; le build installé doit avoir été produit depuis ce même SHA
# (EXPO_PUBLIC_FEED_POC_GIT_SHA), sinon l'application refuse le run. apps/feed-poc doit être identique à HEAD
# (aucun fichier modifié ni non suivi hors runs/) : le POC doit donc être commité sur la branche avant tout run.
#
# Déroulé :
#   1. contrôles (adb, un seul appareil, run_id libre, arbre propre, paramètres) ;
#   2. adb reverse du port du serveur HLS ; informations de l'appareil (jamais de numéro de série) ;
#   3. journal JavaScript de l'application en continu (marqueurs de phase et export) ;
#   4. arrêt puis lancement de l'application par l'URL du run ; attente du marqueur phase_start « swipe » ;
#   5. phase swipe : point swipe-000 (mémoire + PID), reset gfxinfo, SWIPES swipes (points 020 / 050 / 100),
#      gfxinfo (phase swipe uniquement) ;
#   6. phase continuous_playback : aucune interaction ; au marqueur phase_end, point continuous-end ;
#   7. attente de l'export de l'application ; tampon crash et journal système filtré sur le package ;
#   8. reconstitution du JSONL depuis le journal, synthèse runs/<run_id>.adb.json.
# Limites : la vivacité du processus n'est relevée qu'aux points de collecte ; chaque commande adb ajoute sa
# latence (cadence ≈ INTERVAL_S + 0,3 s) ; dumpsys meminfo peut perturber les images pendant la phase swipe.
set -euo pipefail

cd "$(dirname "$0")/.."
PKG="${1:-}"
RUN_ID="${2:-}"
PROFILE="${PROFILE:-}"
MEASURED_DOWN_KBPS="${MEASURED_DOWN_KBPS:-}"
MEASURED_RTT_MS="${MEASURED_RTT_MS:-}"
REFRESH_HZ="${REFRESH_HZ:-}"
WARMUP="${WARMUP:-0}"
BUILD_TYPE="${BUILD_TYPE:-release}"
EXTERNAL="${EXTERNAL:-process_liveness,memory,gfxinfo,server_bytes}"
SWIPES="${SWIPES:-100}"
INTERVAL_S="${INTERVAL_S:-3}"
CONTINUOUS_S="${CONTINUOUS_S:-600}"
PORT="${FEED_POC_PORT:-8787}"
ADB="${ADB:-adb}"
POINTS=" 20 50 100 "

fail() { echo "$*" >&2; exit 2; }
[[ "$PKG" =~ ^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$ ]] || fail "Usage : $0 <package> <run_id>"
[[ "$RUN_ID" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || fail "run_id invalide : $RUN_ID"
shopt -s nocasematch
[[ "$RUN_ID" =~ ^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$) ]] && fail "run_id réservé : $RUN_ID"
shopt -u nocasematch
[[ "$PROFILE" == "wifi" || "$PROFILE" == "mobile-avg" ]] || fail "PROFILE : wifi ou mobile-avg attendu"
[[ "$REFRESH_HZ" =~ ^[0-9]+(\.[0-9]+)?$ ]] || fail "REFRESH_HZ obligatoire (ex. 60)"
[[ "$WARMUP" == "0" || "$WARMUP" == "1" ]] || fail "WARMUP : 0 ou 1"
for v in SWIPES INTERVAL_S CONTINUOUS_S PORT; do
  [[ "${!v}" =~ ^[0-9]+$ ]] || fail "$v doit être un entier : ${!v}"
done
for v in MEASURED_DOWN_KBPS MEASURED_RTT_MS; do
  [[ -z "${!v}" || "${!v}" =~ ^[0-9]+(\.[0-9]+)?$ ]] || fail "$v : nombre ou vide"
done

OUT="runs/$RUN_ID"
[ -e "$OUT" ] && fail "Refus : $OUT existe déjà (aucun écrasement)."
GIT_SHA=$(git rev-parse HEAD)
# Arbre propre (fichiers suivis ET non suivis, hors runs/) : sinon le code mesuré ne serait pas celui de HEAD.
[ -z "$(git status --porcelain -- . ':(exclude)runs')" ] ||
  fail "Refus : apps/feed-poc diffère de $GIT_SHA (fichiers modifiés ou non suivis) ; le build ne correspondrait pas au SHA."
command -v "$ADB" >/dev/null 2>&1 || fail "adb absent : installation soumise à validation."
if [ -z "${ANDROID_SERIAL:-}" ]; then
  count=$("$ADB" devices | awk 'NR > 1 && $2 == "device"' | wc -l)
  [ "$count" -eq 1 ] || fail "Un seul appareil autorisé attendu ($count trouvé(s)) ; sinon définir ANDROID_SERIAL."
fi
[ "$("$ADB" get-state | tr -d '\r')" = "device" ] || fail "Appareil non prêt."

mkdir -p "$OUT"
LOGCAT_PID=""
cleanup() {
  [ -n "$LOGCAT_PID" ] && kill "$LOGCAT_PID" >/dev/null 2>&1 || true
  "$ADB" reverse --remove "tcp:$PORT" >/dev/null 2>&1 || true
}
trap cleanup EXIT
"$ADB" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null

shell() { "$ADB" exec-out "$@"; }
urlencode() { node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$1"; }
MODEL=$(shell getprop ro.product.model | tr -d '\r')
OS_VERSION=$(shell getprop ro.build.version.release | tr -d '\r')
RAM_GB=$(shell cat /proc/meminfo | awk '/^MemTotal/ {printf "%.1f", $2 / 1048576}')
{
  echo "manufacturer=$(shell getprop ro.product.manufacturer)"
  echo "model=$MODEL"
  echo "android=$OS_VERSION"
  echo "sdk=$(shell getprop ro.build.version.sdk)"
  echo "ram_gb=$RAM_GB"
  echo "refresh_hz=$REFRESH_HZ"
  echo "app_version=$(shell dumpsys package "$PKG" | awk -F= '/versionName=/ {print $2; exit}')"
  echo "git_sha=$GIT_SHA"
} > "$OUT/device.txt"

size=$(shell wm size | awk -F': ' '/Override size/ {o = $2} /Physical size/ {p = $2} END {print (o != "" ? o : p)}' | tr -d '\r')
[[ "$size" =~ ^([0-9]+)x([0-9]+)$ ]] || fail "Taille d'écran illisible : $size"
x=$(( BASH_REMATCH[1] / 2 ))
y_from=$(( BASH_REMATCH[2] * 3 / 4 ))
y_to=$(( BASH_REMATCH[2] / 4 ))

RUN_URL="choofcvfeedpoc://run?run_id=$RUN_ID&git_sha=$GIT_SHA&build=$BUILD_TYPE&warmup=$WARMUP"
RUN_URL+="&swipes=$SWIPES&interval_ms=$(( INTERVAL_S * 1000 ))&continuous_s=$CONTINUOUS_S&profile=$PROFILE"
RUN_URL+="&measured_down_kbps=$MEASURED_DOWN_KBPS&measured_rtt_ms=$MEASURED_RTT_MS"
RUN_URL+="&model=$(urlencode "$MODEL")&os_version=$(urlencode "$OS_VERSION")&ram_gb=$RAM_GB"
RUN_URL+="&refresh_hz=$REFRESH_HZ&external=$EXTERNAL"
echo "$RUN_URL" > "$OUT/run-url.txt"

# Journal JavaScript de l'application en continu (le tampon logcat pourrait perdre des lignes de l'export) ;
# seules les lignes du run sont conservées à la fin.
start_time=$(shell date +'%m-%d %H:%M:%S.000' | tr -d '\r')
"$ADB" logcat -v raw -T "$start_time" -s ReactNativeJS:I > "$OUT/logcat-js.tmp" &
LOGCAT_PID=$!
wait_mark() {
  local what="$1" timeout="$2" waited=0
  until grep -qF "FEEDPOC_MARK|$RUN_ID|$what" "$OUT/logcat-js.tmp" 2>/dev/null; do
    sleep 1
    waited=$(( waited + 1 ))
    [ "$waited" -lt "$timeout" ] || fail "Marqueur « $what » absent après ${timeout} s (run refusé ? voir l'écran)."
  done
}
point() {
  shell dumpsys meminfo "$PKG" > "$OUT/meminfo-$1.txt"
  shell pidof "$PKG" > "$OUT/pid-$1.txt" || true
}

shell am force-stop "$PKG"
"$ADB" shell "am start -W -a android.intent.action.VIEW -d '$RUN_URL' $PKG" > "$OUT/am-start.txt"
wait_mark "phase_start|swipe" 60

# --- Phase swipe
point "swipe-000"
shell dumpsys gfxinfo "$PKG" reset >/dev/null
for i in $(seq 1 "$SWIPES"); do
  shell input swipe "$x" "$y_from" "$x" "$y_to" 150
  sleep "$INTERVAL_S"
  case "$POINTS" in *" $i "*) point "swipe-$(printf '%03d' "$i")" ;; esac
done
# gfxinfo couvre uniquement la phase swipe (depuis le reset).
shell dumpsys gfxinfo "$PKG" > "$OUT/gfxinfo.txt"
shell dumpsys gfxinfo "$PKG" framestats > "$OUT/gfxinfo-framestats.txt"

# --- Phase continuous_playback (défilement manuel verrouillé par l'application)
wait_mark "phase_start|continuous_playback" 60
echo "Lecture continue : ${CONTINUOUS_S} s (ne pas toucher l'appareil)."
wait_mark "phase_end|continuous_playback" $(( CONTINUOUS_S + 120 ))
point "continuous-end"
wait_mark "export|" 120

# --- Crashs et journal système. Collecte en échec : fichier absent, donc « missing » (jamais 0 par défaut).
if "$ADB" logcat -b crash -d -T "$start_time" > "$OUT/crash.tmp"; then
  mv "$OUT/crash.tmp" "$OUT/crash.txt"
else
  mv "$OUT/crash.tmp" "$OUT/crash-collect-failed.txt"
  echo "Attention : tampon crash non collecté ; critère no_crash à vérifier manuellement." >&2
fi
set +o pipefail
"$ADB" logcat -d -b main,system,events -T "$start_time" | grep -F -- "$PKG" > "$OUT/process-log.tmp"
status=("${PIPESTATUS[@]}")
set -o pipefail
if [ "${status[0]}" -eq 0 ] && [ "${status[1]}" -le 1 ]; then
  mv "$OUT/process-log.tmp" "$OUT/process-log.txt"
else
  mv "$OUT/process-log.tmp" "$OUT/process-log-collect-failed.txt"
  echo "Attention : journal système non collecté ; ANR et kills mémoire à vérifier manuellement." >&2
fi

# --- Mesures de l'application : journal du run seulement, puis JSONL reconstitué (toujours).
kill "$LOGCAT_PID" >/dev/null 2>&1 || true
LOGCAT_PID=""
grep -F "|$RUN_ID|" "$OUT/logcat-js.tmp" > "$OUT/app-log.txt" || true
rm -f "$OUT/logcat-js.tmp"
node tools/parse-adb.mjs logcat-jsonl "$OUT/app-log.txt" --run-id "$RUN_ID" --out "$OUT/app-log.jsonl"
if [ ! -e "runs/$RUN_ID.jsonl" ]; then
  cp "$OUT/app-log.jsonl" "runs/$RUN_ID.jsonl"
  echo "POST /metrics non reçu : runs/$RUN_ID.jsonl reconstitué depuis le journal de l'application."
elif ! cmp -s "$OUT/app-log.jsonl" "runs/$RUN_ID.jsonl"; then
  echo "Attention : runs/$RUN_ID.jsonl (POST /metrics) diffère du journal de l'application." >&2
fi

node tools/parse-adb.mjs bundle "$OUT" --package "$PKG" --out "runs/$RUN_ID.adb.json"
echo "Données brutes : $OUT ; synthèse : runs/$RUN_ID.adb.json"
echo "Analyse : node apps/feed-poc/tools/analyze.mjs apps/feed-poc/runs/$RUN_ID.jsonl"
