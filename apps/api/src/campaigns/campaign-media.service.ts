import { randomUUID } from "node:crypto";
import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type pg from "pg";
import { CandidateMediaRepository } from "../candidate-profile/candidate-media.repository.js";
import {
  CandidateMediaService,
  type UploadedMedia,
} from "../candidate-profile/candidate-media.service.js";
import { parseRange } from "../candidate-profile/candidate-video.service.js";
import { reportError } from "../common/errors/error-reporter.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { redactText } from "../common/errors/redaction.js";
import { APP_CONFIG, type ApiConfig } from "../config/app-config.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { inspectPhoto, MEDIA_LIMITS, stripJpegMetadata } from "../media/file-inspection.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { StreamsService } from "../media/streams/streams.service.js";
import { inspectVideo, VIDEO_MAX_BYTES } from "../media/video-inspection.js";
import {
  VIDEO_PROCESSOR,
  VideoProcessingError,
  type VideoProcessor,
} from "../media/video-processor.js";
import { CANDIDATE_VISIBLE_CAMPAIGN, CAMPAIGN_SELECT } from "./campaigns.service.js";

/** Vidéo et miniature d'une annonce (multipart : `video`, `thumbnail`). */
export interface UploadedCampaignVideo {
  video?: UploadedMedia[];
  thumbnail?: UploadedMedia[];
}

/** Qui lit un média : le recruteur de l'entreprise, un candidat à qui l'annonce est montrée, l'administration. */
export type CampaignMediaReader =
  { kind: "owner"; userId: string } | { kind: "candidate"; userId: string } | { kind: "staff" };

export type CampaignMediaPart = "image" | "video" | "thumbnail";

interface MediaRow {
  id: string;
  status: string;
  image_key: string | null;
  image_mime: string | null;
  video_key: string | null;
  video_mime: string | null;
  video_size_bytes: string | null;
  thumbnail_key: string | null;
  thumbnail_mime: string | null;
  video_status: "PROCESSING" | "READY" | "FAILED" | null;
  video_processing_attempts: number;
}

const MAX_PROCESSING_ATTEMPTS = 3;
const PROCESSING_RETRY_SECONDS = 60;
/** Durée d'une vidéo d'annonce : au plus celle du CV vidéo (réglée par l'administration), sans minimum imposé. */
const MIN_CAMPAIGN_VIDEO_SECONDS = 1;

const missing = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const conflict = (path: string, code: string) =>
  new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, { errors: [{ path, code }] });
const invalid = (errors: ValidationIssue[]) =>
  new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, { errors });
const storageUnavailable = () =>
  new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE);
const tooLarge = () =>
  new ProblemException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.PAYLOAD_TOO_LARGE);

/** Motif de refus d'un fichier → réponse, mêmes codes que le CV vidéo et la photo (Lots 3.D, 3.E). */
function rejected(path: string, reason: string): ProblemException {
  if (reason === "empty") return invalid([{ path, code: reason }]);
  if (reason === "unsupported_format") {
    return new ProblemException(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      ErrorCode.UNSUPPORTED_MEDIA_TYPE,
      {
        errors: [{ path, code: reason }],
      },
    );
  }
  return new ProblemException(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.UNPROCESSABLE_CONTENT, {
    errors: [{ path, code: reason }],
  });
}

/**
 * Médias des annonces professionnelles (CDC §7.5) : une image et une vidéo verticale, chacune facultative.
 * Modifiables seulement en brouillon, par une entreprise non restreinte (mêmes règles que le texte de l'annonce).
 * Fichiers privés, lus par l'API : jamais d'adresse de stockage exposée. Vidéo : mêmes contrôles et même
 * traitement que le CV vidéo (9:16, taille, encodage) ; publication refusée tant que le traitement n'est pas fini.
 */
@Injectable()
export class CampaignMediaService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CampaignMediaService.name);
  private readonly running = new Map<string, Promise<void>>();
  private sweeper: NodeJS.Timeout | undefined;

  constructor(
    @Inject(APP_CONFIG) private readonly config: ApiConfig,
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(VIDEO_PROCESSOR) private readonly processor: VideoProcessor | null,
    @Inject(CandidateMediaRepository) private readonly mediaRepository: CandidateMediaRepository,
    @Inject(CandidateMediaService) private readonly media: CandidateMediaService,
    @Inject(StreamsService) private readonly streams: StreamsService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.processor === null || this.config.backgroundJobsEnabled === false) return;
    const sweep = () => {
      void this.processPending().catch((error: unknown) => {
        reportError(error, { source: "worker:campaign-video", step: "sweep" });
      });
    };
    this.sweeper = setInterval(sweep, PROCESSING_RETRY_SECONDS * 1000);
    this.sweeper.unref();
    sweep();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.sweeper !== undefined) clearInterval(this.sweeper);
    await Promise.allSettled(this.running.values());
  }

  // Image.

  async saveImage(userId: string, id: string, file: UploadedMedia | undefined): Promise<void> {
    const storage = this.requireStorage();
    if (file === undefined) throw invalid([{ path: "image", code: "required" }]);
    if (file.buffer.length === 0) throw invalid([{ path: "image", code: "empty" }]);
    if (file.buffer.length > MEDIA_LIMITS.photoMaxBytes) throw tooLarge();
    const inspected = inspectPhoto(file.buffer, file.mimetype, file.originalname);
    if (!inspected.ok) throw rejected("image", inspected.reason);
    const { mimeType, width, height } = inspected.value;
    const bytes = mimeType === "image/jpeg" ? stripJpegMetadata(file.buffer) : file.buffer;
    const key = `candidate-media/${randomUUID()}`;
    await this.write(storage, [{ key, bytes, mimeType }], async (db) => {
      await this.lockEditable(db, userId, id);
      await db.query(
        `UPDATE professional_campaigns SET image_key = $2, image_mime = $3, image_width = $4, image_height = $5,
           updated_at = now() WHERE id = $1`,
        [id, key, mimeType, width, height],
      );
      await this.history(db, id, userId, "IMAGE");
    });
  }

  async removeImage(userId: string, id: string): Promise<void> {
    this.requireStorage();
    const released = await this.transaction(async (db) => {
      const row = await this.lockEditable(db, userId, id);
      if (row.image_key === null) throw missing();
      await db.query(
        `UPDATE professional_campaigns SET image_key = NULL, image_mime = NULL, image_width = NULL,
           image_height = NULL, updated_at = now() WHERE id = $1`,
        [id],
      );
      await this.history(db, id, userId, "IMAGE_REMOVED");
      return row.image_key;
    });
    await this.media.discard(released);
    await this.media.purgeReleased();
  }

  // Vidéo.

  async saveVideo(
    userId: string,
    id: string,
    files: UploadedCampaignVideo | undefined,
  ): Promise<void> {
    const storage = this.requireStorage();
    const video = files?.video?.[0];
    const thumbnail = files?.thumbnail?.[0];
    if (video === undefined || thumbnail === undefined) {
      throw invalid([
        ...(video === undefined ? [{ path: "video", code: "required" }] : []),
        ...(thumbnail === undefined ? [{ path: "thumbnail", code: "required" }] : []),
      ]);
    }
    if (
      video.buffer.length > VIDEO_MAX_BYTES ||
      thumbnail.buffer.length > MEDIA_LIMITS.photoMaxBytes
    ) {
      throw tooLarge();
    }
    const inspectedVideo = inspectVideo(video.buffer, video.mimetype, video.originalname, {
      minDurationSeconds: MIN_CAMPAIGN_VIDEO_SECONDS,
      maxDurationSeconds: await this.maxDurationSeconds(),
    });
    if (!inspectedVideo.ok) throw rejected("video", inspectedVideo.reason);
    const inspectedThumbnail = inspectPhoto(
      thumbnail.buffer,
      thumbnail.mimetype,
      thumbnail.originalname,
    );
    if (!inspectedThumbnail.ok) throw rejected("thumbnail", inspectedThumbnail.reason);
    const thumbnailBytes =
      inspectedThumbnail.value.mimeType === "image/jpeg"
        ? stripJpegMetadata(thumbnail.buffer)
        : thumbnail.buffer;
    const videoKey = `candidate-media/${randomUUID()}`;
    const thumbnailKey = `candidate-media/${randomUUID()}`;
    const { mimeType, durationMs, width, height } = inspectedVideo.value;
    await this.write(
      storage,
      [
        { key: videoKey, bytes: video.buffer, mimeType },
        { key: thumbnailKey, bytes: thumbnailBytes, mimeType: inspectedThumbnail.value.mimeType },
      ],
      async (db) => {
        await this.lockEditable(db, userId, id);
        await db.query(
          `UPDATE professional_campaigns SET video_key = $2, video_mime = $3, video_size_bytes = $4,
             video_duration_ms = $5, video_width = $6, video_height = $7, thumbnail_key = $8, thumbnail_mime = $9,
             video_status = 'PROCESSING', video_processing_attempts = 0, video_uploaded_at = now(),
             stream_key = NULL, stream_size_bytes = NULL, stream_renditions = NULL, updated_at = now()
           WHERE id = $1`,
          [
            id,
            videoKey,
            mimeType,
            video.buffer.length,
            durationMs,
            width,
            height,
            thumbnailKey,
            inspectedThumbnail.value.mimeType,
          ],
        );
        await this.history(db, id, userId, "VIDEO");
      },
    );
    this.schedule(id);
  }

  async removeVideo(userId: string, id: string): Promise<void> {
    this.requireStorage();
    const released = await this.transaction(async (db) => {
      const row = await this.lockEditable(db, userId, id);
      if (row.video_key === null || row.thumbnail_key === null) throw missing();
      await db.query(
        `UPDATE professional_campaigns SET video_key = NULL, video_mime = NULL, video_size_bytes = NULL,
           video_duration_ms = NULL, video_width = NULL, video_height = NULL, thumbnail_key = NULL,
           thumbnail_mime = NULL, video_status = NULL, video_processing_attempts = 0, video_uploaded_at = NULL,
           stream_key = NULL, stream_size_bytes = NULL, stream_renditions = NULL, updated_at = now()
         WHERE id = $1`,
        [id],
      );
      await this.history(db, id, userId, "VIDEO_REMOVED");
      return [row.video_key, row.thumbnail_key];
    });
    for (const key of released) await this.media.discard(key);
    await this.media.purgeReleased();
  }

  // Lecture privée.

  /**
   * Fichier d'une annonce, entier ou par plage (`Range`, vidéo). Candidat : seulement une annonce qui lui est
   * montrée (mêmes règles que le fil) et une vidéo traitée. 404 dans tous les autres cas (aucune énumération).
   */
  async read(
    reader: CampaignMediaReader,
    id: string,
    part: CampaignMediaPart,
    rangeHeader?: string,
  ): Promise<{
    bytes: Buffer;
    mimeType: string;
    size: number;
    range: { start: number; end: number } | null;
  }> {
    const storage = this.requireStorage();
    const row = await this.readable(reader, id);
    if (reader.kind === "candidate" && part !== "image" && row.video_status !== "READY")
      throw missing();
    const key =
      part === "image" ? row.image_key : part === "video" ? row.video_key : row.thumbnail_key;
    const mimeType =
      part === "image" ? row.image_mime : part === "video" ? row.video_mime : row.thumbnail_mime;
    if (key === null || mimeType === null) throw missing();
    if (part !== "video") {
      const bytes = await this.guard(() => storage.get(key));
      if (bytes === null) throw missing();
      return { bytes, mimeType, size: bytes.length, range: null };
    }
    const size = Number(row.video_size_bytes);
    const range = parseRange(rangeHeader, size);
    if (range === "unsatisfiable") throw new ProblemException(416, ErrorCode.HTTP_ERROR, { size });
    const bytes = await this.guard(() =>
      range === null ? storage.get(key) : storage.getRange(key, range.start, range.end),
    );
    if (bytes === null) throw missing();
    return { bytes, mimeType, size, range };
  }

  /** Streaming adaptatif (HLS) de la vidéo : mêmes droits que la vidéo ; 404 sans streaming. */
  async stream(reader: CampaignMediaReader, id: string): Promise<string> {
    const row = await this.readable(reader, id);
    if (reader.kind === "candidate" && row.video_status !== "READY") throw missing();
    return this.streams.master({ table: "professional_campaigns", id });
  }

  // Traitement en arrière-plan (même processeur que le CV vidéo).

  schedule(id: string): void {
    if (
      this.processor === null ||
      this.config.backgroundJobsEnabled === false ||
      this.running.has(id)
    ) {
      return;
    }
    const run = this.process(id)
      .catch((error: unknown) => {
        reportError(error, { source: "worker:campaign-video", step: "process" });
      })
      .finally(() => this.running.delete(id));
    this.running.set(id, run);
  }

  async processPending(graceSeconds = PROCESSING_RETRY_SECONDS): Promise<void> {
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT id FROM professional_campaigns WHERE video_status = 'PROCESSING'
         AND video_uploaded_at <= now() - make_interval(secs => $1) ORDER BY video_uploaded_at LIMIT 20`,
      [graceSeconds],
    );
    for (const { id } of rows) this.schedule(id);
    await Promise.allSettled(this.running.values());
  }

  private async process(id: string): Promise<void> {
    if (this.processor === null) return;
    const { rows } = await this.pool.query<MediaRow>(
      `SELECT id, status, image_key, image_mime, video_key, video_mime, video_size_bytes, thumbnail_key,
         thumbnail_mime, video_status, video_processing_attempts
       FROM professional_campaigns WHERE id = $1 AND video_status = 'PROCESSING'`,
      [id],
    );
    const row = rows[0];
    if (row?.video_key == null) return; // retirée, remplacée ou déjà traitée
    const sourceKey = row.video_key;
    try {
      const processed = await this.processor.process({ videoKey: sourceKey });
      if (processed.media === undefined) {
        await this.pool.query(
          `UPDATE professional_campaigns SET video_status = 'READY', video_duration_ms = $3, video_width = $4,
             video_height = $5 WHERE id = $1 AND video_key = $2 AND video_status = 'PROCESSING'`,
          [id, sourceKey, processed.durationMs, processed.width, processed.height],
        );
        return;
      }
      const generated = processed.media;
      const videoKey = `candidate-media/${randomUUID()}`;
      const thumbnailKey = `candidate-media/${randomUUID()}`;
      // Streaming adaptatif (D-011), quand l'encodeur le produit.
      const stream =
        generated.stream === undefined
          ? null
          : { key: `candidate-media/${randomUUID()}`, ...generated.stream };
      await this.write(
        this.requireStorage(),
        [
          { key: videoKey, bytes: generated.video, mimeType: "video/mp4" },
          { key: thumbnailKey, bytes: generated.thumbnail, mimeType: "image/jpeg" },
          ...(stream === null
            ? []
            : [{ key: stream.key, bytes: stream.bytes, mimeType: "video/mp4" }]),
        ],
        async (db) => {
          const updated = await db.query(
            `UPDATE professional_campaigns SET video_key = $3, video_mime = 'video/mp4', video_size_bytes = $4,
               video_duration_ms = $5, video_width = $6, video_height = $7, thumbnail_key = $8,
               thumbnail_mime = 'image/jpeg', video_status = 'READY',
               stream_key = $9, stream_size_bytes = $10, stream_renditions = $11
             WHERE id = $1 AND video_key = $2 AND video_status = 'PROCESSING'`,
            [
              id,
              sourceKey,
              videoKey,
              generated.video.length,
              processed.durationMs,
              processed.width,
              processed.height,
              thumbnailKey,
              stream?.key ?? null,
              stream?.bytes.length ?? null,
              stream === null ? null : JSON.stringify(stream.renditions),
            ],
          );
          if (updated.rowCount !== 1) throw new Error("traitement devenu obsolète");
        },
      );
      await this.media.purgeReleased();
    } catch (error) {
      const transient =
        (error instanceof VideoProcessingError && error.transient) ||
        (error instanceof ProblemException && error.getStatus() === HttpStatus.SERVICE_UNAVAILABLE);
      const message = error instanceof Error ? redactText(error.message) : "erreur";
      if (transient && row.video_processing_attempts + 1 < MAX_PROCESSING_ATTEMPTS) {
        this.logger.warn(`traitement de la vidéo d'annonce reporté (${message})`);
        await this.pool.query(
          `UPDATE professional_campaigns SET video_processing_attempts = video_processing_attempts + 1,
             video_uploaded_at = now() WHERE id = $1 AND video_key = $2`,
          [id, sourceKey],
        );
        return;
      }
      this.logger.warn(`traitement de la vidéo d'annonce en échec (${message})`);
      await this.pool.query(
        "UPDATE professional_campaigns SET video_status = 'FAILED' WHERE id = $1 AND video_key = $2",
        [id, sourceKey],
      );
    }
  }

  // Outils.

  /** Annonce de l'entreprise du recruteur, verrouillée, modifiable : brouillon, entreprise non restreinte. */
  private async lockEditable(db: pg.PoolClient, userId: string, id: string): Promise<MediaRow> {
    const { rows } = await db.query<MediaRow & { verification_status: string }>(
      `SELECT m.id, m.status, m.image_key, m.image_mime, m.video_key, m.video_mime, m.video_size_bytes,
         m.thumbnail_key, m.thumbnail_mime, m.video_status, m.video_processing_attempts, c.verification_status
       FROM professional_campaigns m
       JOIN companies c ON c.id = m.company_id
       JOIN company_members cm ON cm.company_id = c.id
       WHERE cm.user_id = $1 AND m.id = $2
       FOR UPDATE OF m`,
      [userId, id],
    );
    const row = rows[0];
    if (row === undefined) throw missing();
    if (["REJECTED", "RESTRICTED"].includes(row.verification_status))
      throw conflict("company", "restricted");
    if (row.status !== "DRAFT") throw conflict("status", "edit_draft_only");
    return row;
  }

  private async readable(reader: CampaignMediaReader, id: string): Promise<MediaRow> {
    const columns = `m.id, m.status, m.image_key, m.image_mime, m.video_key, m.video_mime, m.video_size_bytes,
      m.thumbnail_key, m.thumbnail_mime, m.video_status, m.video_processing_attempts`;
    const select = CAMPAIGN_SELECT.replace("m.*", columns);
    const { rows } =
      reader.kind === "staff"
        ? await this.pool.query<MediaRow>(`${select} WHERE m.id = $1`, [id])
        : reader.kind === "owner"
          ? await this.pool.query<MediaRow>(
              `${select} JOIN company_members cm ON cm.company_id = m.company_id
               WHERE cm.user_id = $1 AND m.id = $2`,
              [reader.userId, id],
            )
          : await this.pool.query<MediaRow>(
              `${select} WHERE m.id = $2 AND ${CANDIDATE_VISIBLE_CAMPAIGN}`,
              [reader.userId, id],
            );
    const row = rows[0];
    if (row === undefined) throw missing();
    return row;
  }

  private async maxDurationSeconds(): Promise<number> {
    const { rows } = await this.pool.query<{ max_duration_seconds: number }>(
      "SELECT max_duration_seconds FROM video_cv_settings",
    );
    return rows[0]?.max_duration_seconds ?? 90;
  }

  /**
   * Même ordre que les Lots 3.D et 3.E : clés « en attente », objets écrits, référence en transaction, anciens
   * objets ensuite (mis en file par le déclencheur). Tout échec retire les nouveaux objets.
   */
  private async write(
    storage: MediaStorage,
    files: { key: string; bytes: Buffer; mimeType: string }[],
    reference: (db: pg.PoolClient) => Promise<void>,
  ): Promise<void> {
    for (const file of files) await this.mediaRepository.markUploadPending(file.key);
    try {
      for (const file of files) await storage.put(file.key, file.bytes, file.mimeType);
    } catch (error) {
      for (const file of files) await this.media.discard(file.key);
      this.logger.error(
        `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      throw storageUnavailable();
    }
    try {
      await this.transaction(async (db) => {
        await reference(db);
        for (const file of files) await this.mediaRepository.confirmUpload(db, file.key);
      });
    } catch (error) {
      for (const file of files) await this.media.discard(file.key);
      throw error;
    }
    await this.media.purgeReleased();
  }

  private async history(
    db: pg.PoolClient,
    id: string,
    userId: string,
    action: string,
  ): Promise<void> {
    await db.query(
      "INSERT INTO professional_campaign_history (campaign_id, actor_id, action) VALUES ($1, $2, $3)",
      [id, userId, action],
    );
  }

  private async transaction<T>(work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }

  private async guard<T>(read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      this.logger.error(
        `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      throw storageUnavailable();
    }
  }

  private requireStorage(): MediaStorage {
    if (this.storage === null) throw storageUnavailable();
    return this.storage;
  }
}
