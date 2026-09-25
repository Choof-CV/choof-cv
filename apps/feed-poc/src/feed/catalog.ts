// Catalogue du feed : éléments synthétiques pointant vers les playlists HLS locales (tools/generate-hls.sh).
import type { VideoSource } from "expo-video";
import type { FeedPocConfig } from "../config";

export interface FeedItemData {
  /** Position dans le feed (clé des événements de mesure). */
  index: number;
  /** Numéro du clip (1 … clipCount) : les clips se répètent le long du feed. */
  clip: number;
  source: VideoSource;
}

/**
 * URL de la playlist maître d'un clip. Avec un run_id, le préfixe /r/<run_id>/ attribue au run les octets servis
 * (les URI relatives des playlists le conservent).
 */
export function clipUrl(config: FeedPocConfig, runId: string | null, clip: number): string {
  const path = `clip-${String(clip).padStart(2, "0")}/master.m3u8`;
  return runId === null
    ? `${config.serverOrigin}/${path}`
    : `${config.serverOrigin}/r/${runId}/${path}`;
}

export function buildCatalog(
  config: FeedPocConfig,
  runId: string | null,
  itemCount: number,
): FeedItemData[] {
  return Array.from({ length: itemCount }, (_, index) => {
    const clip = (index % config.clipCount) + 1;
    return {
      index,
      clip,
      // contentType explicite : sur iOS, les pistes vidéo HLS ne sont exposées que pour une URI .m3u8 ou
      // contentType « hls » (documentation expo-video 57.0.5).
      source: {
        uri: clipUrl(config, runId, clip),
        contentType: "hls",
        useCaching: config.useCaching,
      },
    };
  });
}
