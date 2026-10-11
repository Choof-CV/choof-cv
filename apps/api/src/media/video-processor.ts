import type { MediaStorage } from "./media-storage.js";
import { probeVideo } from "./video-inspection.js";
import type { PackagedStream } from "./video-stream.js";

/** Résultat du traitement d'une vidéo stockée. */
export interface ProcessedVideo {
  durationMs: number;
  width: number;
  height: number;
  /** Optional real encoded output. Verification-only adapters never manufacture these bytes. */
  media?: {
    video: Buffer;
    thumbnail: Buffer;
    thumbnailWidth: number;
    thumbnailHeight: number;
    /** Streaming adaptatif (HLS, plusieurs qualités regroupées), quand l'encodeur le produit. */
    stream?: PackagedStream;
  };
}

/** Échec du traitement : `transient` (stockage indisponible, nouvelle tentative) ou définitif. */
export class VideoProcessingError extends Error {
  override readonly name = "VideoProcessingError";
  constructor(
    readonly transient: boolean,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Traitement en arrière-plan d'un CV vidéo (§6.3 « compression automatique, contrôle du format et traitement
 * en arrière-plan »). Point d'extension : un adaptateur de fournisseur vidéo (D-010, O-003 : transcodage,
 * compression, rendus adaptatifs D-011) implémentera cette interface sans changer l'API ni le modèle.
 */
export interface VideoProcessor {
  process(input: { videoKey: string }): Promise<ProcessedVideo>;
}

export const VIDEO_PROCESSOR = Symbol("VIDEO_PROCESSOR");

/**
 * Traitement disponible sans fournisseur (MVP en cours) : l'objet stocké est relu et son conteneur
 * recontrôlé (structure, durée, dimensions). AUCUN transcodage ni compression côté serveur : la vidéo est
 * servie telle qu'envoyée (compression éventuelle faite par l'appareil).
 */
export class VerificationVideoProcessor implements VideoProcessor {
  constructor(private readonly storage: MediaStorage) {}

  async process({ videoKey }: { videoKey: string }): Promise<ProcessedVideo> {
    let bytes: Buffer | null;
    try {
      bytes = await this.storage.get(videoKey);
    } catch (error) {
      throw new VideoProcessingError(
        true,
        `stockage indisponible (${error instanceof Error ? error.name : "erreur"})`,
      );
    }
    if (bytes === null) throw new VideoProcessingError(false, "objet vidéo absent");
    const probed = probeVideo(bytes);
    if (!probed.ok) throw new VideoProcessingError(false, `vidéo invalide (${probed.reason})`);
    const { durationMs, width, height } = probed.value;
    if (width * 16 !== height * 9) throw new VideoProcessingError(false, "vidéo hors format 9:16");
    return { durationMs, width, height };
  }
}
