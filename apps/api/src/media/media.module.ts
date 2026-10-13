import { Module } from "@nestjs/common";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";
import { MEDIA_STORAGE, type MediaStorage } from "./media-storage.js";
import { S3MediaStorage } from "./s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "./video-processor.js";
import { LocalVideoProcessor } from "./local-video-processor.js";

/**
 * Stockage des fichiers privés : S3 si configuré (`MEDIA_S3_*`), sinon `null` (routes de fichiers : 503).
 * Traitement des CV vidéo (Lot 3.E) : vérification sur ce même stockage ; fournisseur vidéo : D-010.
 */
@Module({
  providers: [
    {
      provide: MEDIA_STORAGE,
      inject: [APP_CONFIG],
      useFactory: (config: ApiConfig) =>
        config.media === undefined ? null : new S3MediaStorage(config.media),
    },
    {
      provide: VIDEO_PROCESSOR,
      inject: [MEDIA_STORAGE, APP_CONFIG],
      useFactory: (storage: MediaStorage | null, config: ApiConfig) =>
        storage === null
          ? null
          : config.videoFfmpegPath === undefined
            ? new VerificationVideoProcessor(storage)
            : new LocalVideoProcessor(storage, config.videoFfmpegPath),
    },
  ],
  exports: [MEDIA_STORAGE, VIDEO_PROCESSOR],
})
export class MediaModule {}
