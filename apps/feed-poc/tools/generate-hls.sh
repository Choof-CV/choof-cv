#!/usr/bin/env bash
# Génération des vidéos HLS SYNTHÉTIQUES du POC feed (LOT 05, branche poc/feed-perf uniquement).
#
# NE PAS EXÉCUTER tant que ffmpeg et sa licence (LGPL/GPL selon la compilation) ne sont pas validés.
# Script préparé à l'avance ; il n'a jamais été lancé.
#
# Sources : mire de test ffmpeg (testsrc2) et son sinusoïdal (sine), générées par ffmpeg lui-même.
# Aucune vidéo réelle, aucune personne, aucun fichier téléchargé, aucune police de caractères.
#
# Sortie : apps/feed-poc/media/hls/ (non versionné, reproductible par ce script)
#   clip-NN/master.m3u8                      playlist maître (renditions de la plus basse à la plus haute)
#   clip-NN/<rendition>/index.m3u8           playlist de la rendition
#   clip-NN/<rendition>/seg-NNN.ts           segments MPEG-TS de SEGMENT_S secondes
#   catalog.json                             liste des playlists maîtres (référence locale, non servie par
#                                            hls-server.mjs, qui ne sert que .m3u8/.ts/.m4s/.mp4)
#   GENERATION.txt                           version de ffmpeg, paramètres et empreintes SHA-256
#
# Paramètres (variables d'environnement) : CLIPS (20), ENCODER (libx264).
# LICENCE — AUCUNE DÉCISION PRISE, À VALIDER AVANT TOUTE GÉNÉRATION :
# - ENCODER=libx264 suppose une compilation de ffmpeg configurée en GPL (--enable-gpl --enable-libx264) ;
# - alternative : ENCODER=libopenh264 (code source BSD-2-Clause ; conditions de brevet H.264 À VÉRIFIER),
#   si la compilation installée la fournit ;
# - dans les deux cas ffmpeg reste un outil local ; les vidéos générées restent dans apps/feed-poc/media/
#   (non versionné), ne sont jamais distribuées ni intégrées à l'application produit.
set -euo pipefail

cd "$(dirname "$0")/.."
OUT="media/hls"
CLIPS="${CLIPS:-20}"
ENCODER="${ENCODER:-libx264}"
DURATION_S=15
FPS=30
SEGMENT_S=2
GOP=$((FPS * SEGMENT_S))
# Échelle proposée (non validée) : nom, largeur, hauteur (9:16, dimensions paires), débit vidéo en kbit/s.
LADDER=(
  "240p 240 426 300"
  "360p 360 640 600"
  "540p 540 960 1200"
  "720p 720 1280 2000"
)
AUDIO_KBPS=64

command -v ffmpeg >/dev/null 2>&1 || { echo "ffmpeg absent : installation soumise à validation." >&2; exit 1; }
[[ "$CLIPS" =~ ^[0-9]+$ ]] && [ "$CLIPS" -ge 1 ] && [ "$CLIPS" -le 99 ] || { echo "CLIPS invalide : $CLIPS" >&2; exit 1; }
if [ -d "$OUT" ] && [ -n "$(ls -A "$OUT")" ]; then
  echo "Refus : $OUT n'est pas vide (aucune suppression automatique)." >&2
  exit 1
fi
mkdir -p "$OUT"

n=${#LADDER[@]}
for c in $(seq 1 "$CLIPS"); do
  clip=$(printf 'clip-%02d' "$c")
  hue=$(( (c - 1) * 360 / CLIPS ))
  freq=$(( 220 + c * 20 ))
  split_outputs=""
  scales=""
  maps=()
  codecs=()
  stream_map=""
  for i in $(seq 0 $((n - 1))); do
    read -r name width height kbps <<<"${LADDER[$i]}"
    split_outputs+="[s$i]"
    scales+=";[s$i]scale=${width}:${height}:flags=bicubic,setsar=1[v$i]"
    maps+=(-map "[v$i]")
    codecs+=("-b:v:$i" "${kbps}k" "-maxrate:v:$i" "$((kbps * 11 / 10))k" "-bufsize:v:$i" "$((kbps * 2))k")
    stream_map+="v:$i,a:$i,name:$name "
  done
  for i in $(seq 0 $((n - 1))); do maps+=(-map 1:a); done
  mkdir -p "$OUT/$clip"
  ffmpeg -nostdin -hide_banner -loglevel warning -n \
    -f lavfi -i "testsrc2=size=720x1280:rate=${FPS}:duration=${DURATION_S}" \
    -f lavfi -i "sine=frequency=${freq}:sample_rate=48000:duration=${DURATION_S}" \
    -filter_complex "[0:v]hue=h=${hue},split=${n}${split_outputs}${scales}" \
    "${maps[@]}" \
    -c:v "$ENCODER" -pix_fmt yuv420p -r "$FPS" -g "$GOP" -keyint_min "$GOP" \
    -force_key_frames "expr:gte(t,n_forced*${SEGMENT_S})" "${codecs[@]}" \
    -c:a aac -b:a "${AUDIO_KBPS}k" -ac 1 -ar 48000 \
    -f hls -hls_time "$SEGMENT_S" -hls_playlist_type vod -hls_segment_type mpegts \
    -hls_flags independent_segments -master_pl_name master.m3u8 \
    -var_stream_map "${stream_map% }" \
    -hls_segment_filename "$OUT/$clip/%v/seg-%03d.ts" "$OUT/$clip/%v/index.m3u8"
  echo "$clip généré"
done

{
  printf '{\n  "clips": [\n'
  for c in $(seq 1 "$CLIPS"); do
    sep=","; [ "$c" -eq "$CLIPS" ] && sep=""
    printf '    "clip-%02d/master.m3u8"%s\n' "$c" "$sep"
  done
  printf '  ]\n}\n'
} > "$OUT/catalog.json"

{
  echo "Génération : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "ffmpeg : $(ffmpeg -hide_banner -version | head -1)"
  echo "Paramètres : CLIPS=$CLIPS ENCODER=$ENCODER DURATION_S=$DURATION_S FPS=$FPS SEGMENT_S=$SEGMENT_S AUDIO_KBPS=$AUDIO_KBPS"
  printf 'Échelle : %s\n' "${LADDER[@]}"
  echo "Empreintes SHA-256 :"
  (cd "$OUT" && find . -type f ! -name GENERATION.txt | LC_ALL=C sort | xargs sha256sum)
} > "$OUT/GENERATION.txt"
echo "Terminé : $OUT ($CLIPS clips)"
