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
import { APP_CONFIG, type ApiConfig } from "../config/app-config.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CandidateMediaRepository } from "../candidate-profile/candidate-media.repository.js";
import {
  CandidateMediaService,
  type UploadedMedia,
} from "../candidate-profile/candidate-media.service.js";
import { parseRange } from "../candidate-profile/candidate-video.service.js";
import {
  detectImageType,
  inspectPhoto,
  MEDIA_LIMITS,
  stripJpegMetadata,
} from "../media/file-inspection.js";
import { inspectVideo, VIDEO_MAX_BYTES } from "../media/video-inspection.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import {
  VIDEO_PROCESSOR,
  VideoProcessingError,
  type VideoProcessor,
} from "../media/video-processor.js";
import { CampaignsService, CANDIDATE_VISIBLE_CAMPAIGN } from "./campaigns.service.js";

export type UploadedCampaignMedia = { file?: UploadedMedia[]; thumbnail?: UploadedMedia[] };
export type CampaignMediaViewer =
  { role: "RECRUITER" | "CANDIDATE"; userId: string } | { role: "STAFF" };
export interface CampaignMediaContent {
  bytes: Buffer;
  mimeType: string;
  size: number;
  range: { start: number; end: number } | null;
}
interface MediaRow {
  campaign_id: string;
  kind: "IMAGE" | "VIDEO";
  status: "PROCESSING" | "READY" | "FAILED";
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  width: number;
  height: number;
  duration_ms: number | null;
  thumbnail_key: string | null;
  thumbnail_mime: string | null;
  thumbnail_size_bytes: number | null;
  processing_attempts: number;
  processing_token: string | null;
}
interface ValidatedMedia {
  kind: "IMAGE" | "VIDEO";
  bytes: Buffer;
  mimeType: string;
  width: number;
  height: number;
  durationMs: number | null;
  thumbnail: { bytes: Buffer; mimeType: string } | null;
}
const missing = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const issue = (path: string, code: string, status = HttpStatus.UNPROCESSABLE_ENTITY) =>
  new ProblemException(
    status,
    status === HttpStatus.CONFLICT ? ErrorCode.CONFLICT : ErrorCode.VALIDATION_FAILED,
    {
      errors: [{ path, code }],
    },
  );
const unavailable = () =>
  new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
    errors: [{ path: "media", code: "storage_unavailable" }],
  });
const MAX_ATTEMPTS = 3;
const RETRY_SECONDS = 60;

/** Private campaign assets. A durable row/lease survives restarts and serializes processing replicas. */
@Injectable()
export class CampaignMediaService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CampaignMediaService.name);
  private timer?: ReturnType<typeof setInterval>;
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(CampaignsService) private readonly campaigns: CampaignsService,
    @Inject(CandidateMediaRepository) private readonly references: CandidateMediaRepository,
    @Inject(CandidateMediaService) private readonly cleanup: CandidateMediaService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(VIDEO_PROCESSOR) private readonly processor: VideoProcessor | null,
    @Inject(APP_CONFIG) private readonly config: ApiConfig,
  ) {}

  onApplicationBootstrap() {
    if (!this.processor || this.config.backgroundJobsEnabled === false) return;
    this.timer = setInterval(() => {
      void this.processPending().catch(() => this.logger.error("Campaign media queue unavailable"));
    }, RETRY_SECONDS * 1000);
    this.timer.unref();
  }
  async onApplicationShutdown() {
    clearInterval(this.timer);
    await Promise.allSettled(this.running.values());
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
  private requireStorage() {
    if (!this.storage) throw unavailable();
    return this.storage;
  }
  private async draft(db: pg.Pool | pg.PoolClient, user: string, id: string, lock = false) {
    const { rows } = await db.query<{ status: string; verification_status: string }>(
      `SELECT m.status,c.verification_status FROM professional_campaigns m JOIN companies c ON c.id=m.company_id
       JOIN company_members cm ON cm.company_id=c.id WHERE cm.user_id=$1 AND m.id=$2 ${lock ? "FOR UPDATE OF c,m" : ""}`,
      [user, id],
    );
    const row = rows[0];
    if (!row) throw missing();
    if (["REJECTED", "RESTRICTED"].includes(row.verification_status))
      throw issue("company", "restricted", HttpStatus.CONFLICT);
    if (row.status !== "DRAFT") throw issue("status", "edit_draft_only", HttpStatus.CONFLICT);
  }

  private image(file: UploadedMedia, path: string) {
    if (file.buffer.length > MEDIA_LIMITS.photoMaxBytes)
      throw issue(path, "too_large", HttpStatus.PAYLOAD_TOO_LARGE);
    const result = inspectPhoto(file.buffer, file.mimetype, file.originalname);
    if (!result.ok)
      throw issue(
        path,
        result.reason,
        result.reason === "unsupported_format"
          ? HttpStatus.UNSUPPORTED_MEDIA_TYPE
          : HttpStatus.UNPROCESSABLE_ENTITY,
      );
    if (result.value.mimeType !== "image/jpeg" && result.value.mimeType !== "image/png")
      throw issue(path, "unsupported_format", HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    return {
      bytes: result.value.mimeType === "image/jpeg" ? stripJpegMetadata(file.buffer) : file.buffer,
      mimeType: result.value.mimeType,
      width: result.value.width,
      height: result.value.height,
    };
  }
  private validate(files: UploadedCampaignMedia | undefined): ValidatedMedia {
    const file = files?.file?.[0];
    if (!file) throw issue("file", "required", HttpStatus.BAD_REQUEST);
    if (file.buffer.length === 0) throw issue("file", "empty", HttpStatus.BAD_REQUEST);
    const declared = file.mimetype.toLowerCase().split(";")[0]?.trim() ?? "";
    if (
      ![
        "",
        "application/octet-stream",
        "binary/octet-stream",
        "image/jpeg",
        "image/png",
        "video/mp4",
        "video/quicktime",
        "video/x-m4v",
        "video/mov",
      ].includes(declared)
    )
      throw issue("file", "unsupported_format", HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    if (detectImageType(file.buffer)) {
      if (files?.thumbnail?.length) throw issue("thumbnail", "video_only", HttpStatus.BAD_REQUEST);
      return { kind: "IMAGE", ...this.image(file, "file"), durationMs: null, thumbnail: null };
    }
    if (file.buffer.length > VIDEO_MAX_BYTES)
      throw issue("file", "too_large", HttpStatus.PAYLOAD_TOO_LARGE);
    const inspected = inspectVideo(file.buffer, file.mimetype, file.originalname, {
      minDurationSeconds: 1,
      maxDurationSeconds: 90,
    });
    if (!inspected.ok)
      throw issue(
        "file",
        inspected.reason,
        inspected.reason === "unsupported_format"
          ? HttpStatus.UNSUPPORTED_MEDIA_TYPE
          : HttpStatus.UNPROCESSABLE_ENTITY,
      );
    if (Math.abs(inspected.value.width / inspected.value.height - 9 / 16) > 0.02)
      throw issue("file", "vertical_required");
    if (!this.processor) throw unavailable();
    const thumbnailFile = files?.thumbnail?.[0];
    if (!thumbnailFile && !this.config.videoFfmpegPath)
      throw issue("thumbnail", "required", HttpStatus.BAD_REQUEST);
    return {
      kind: "VIDEO",
      bytes: file.buffer,
      mimeType: inspected.value.mimeType,
      width: inspected.value.width,
      height: inspected.value.height,
      durationMs: inspected.value.durationMs,
      thumbnail: thumbnailFile ? this.image(thumbnailFile, "thumbnail") : null,
    };
  }

  /** Pending keys precede PUT; references and confirmations commit together. Old media survives any failure. */
  private async store<T>(
    media: ValidatedMedia,
    reference: (db: pg.PoolClient, key: string, thumbnailKey: string | null) => Promise<T>,
  ) {
    const storage = this.requireStorage();
    const key = `candidate-media/${randomUUID()}`;
    const thumbnailKey = media.thumbnail ? `candidate-media/${randomUUID()}` : null;
    const keys = thumbnailKey ? [key, thumbnailKey] : [key];
    try {
      for (const pending of keys) await this.references.markUploadPending(pending);
      await storage.put(key, media.bytes, media.mimeType);
      if (thumbnailKey && media.thumbnail)
        await storage.put(thumbnailKey, media.thumbnail.bytes, media.thumbnail.mimeType);
    } catch {
      for (const pending of keys) await this.cleanup.discard(pending);
      throw unavailable();
    }
    try {
      return await this.transaction(async (db) => {
        const result = await reference(db, key, thumbnailKey);
        for (const pending of keys) await this.references.confirmUpload(db, pending);
        return result;
      });
    } catch (error) {
      for (const pending of keys) await this.cleanup.discard(pending);
      throw error;
    }
  }

  async replace(user: string, id: string, files: UploadedCampaignMedia | undefined) {
    await this.draft(this.pool, user, id);
    this.requireStorage();
    const media = this.validate(files);
    await this.store(media, async (db, key, thumbnailKey) => {
      await this.draft(db, user, id, true);
      await db.query(
        `INSERT INTO professional_campaign_media(campaign_id,kind,status,storage_key,mime_type,size_bytes,width,height,duration_ms,thumbnail_key,thumbnail_mime,thumbnail_size_bytes)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT(campaign_id) DO UPDATE SET kind=$2,status=$3,storage_key=$4,mime_type=$5,size_bytes=$6,width=$7,height=$8,duration_ms=$9,
           thumbnail_key=$10,thumbnail_mime=$11,thumbnail_size_bytes=$12,processing_attempts=0,processing_token=NULL,processing_claimed_until=NULL,next_attempt_at=now(),updated_at=now()`,
        [
          id,
          media.kind,
          media.kind === "IMAGE" ? "READY" : "PROCESSING",
          key,
          media.mimeType,
          media.bytes.length,
          media.width,
          media.height,
          media.durationMs,
          thumbnailKey,
          media.thumbnail?.mimeType ?? null,
          media.thumbnail?.bytes.length ?? null,
        ],
      );
      await db.query("UPDATE professional_campaigns SET updated_at=now() WHERE id=$1", [id]);
      await db.query(
        "INSERT INTO professional_campaign_history(campaign_id,actor_id,action)VALUES($1,$2,'MEDIA_REPLACED')",
        [id, user],
      );
    });
    const campaign = await this.campaigns.getOwned(user, id);
    await this.cleanup.purgeReleased();
    if (media.kind === "VIDEO" && this.config.backgroundJobsEnabled !== false) this.schedule(id);
    return campaign;
  }
  async remove(user: string, id: string) {
    await this.transaction(async (db) => {
      await this.draft(db, user, id, true);
      await db.query("DELETE FROM professional_campaign_media WHERE campaign_id=$1", [id]);
      await db.query("UPDATE professional_campaigns SET updated_at=now() WHERE id=$1", [id]);
      await db.query(
        "INSERT INTO professional_campaign_history(campaign_id,actor_id,action)VALUES($1,$2,'MEDIA_REMOVED')",
        [id, user],
      );
    });
    await this.cleanup.purgeReleased();
    return this.campaigns.getOwned(user, id);
  }

  async content(
    viewer: CampaignMediaViewer,
    id: string,
    thumbnail = false,
    rangeHeader?: string,
  ): Promise<CampaignMediaContent> {
    const where =
      viewer.role === "STAFF"
        ? "m.id=$1"
        : viewer.role === "CANDIDATE"
          ? `m.id=$2 AND ${CANDIDATE_VISIBLE_CAMPAIGN}`
          : "m.id=$2 AND EXISTS(SELECT 1 FROM company_members cm WHERE cm.company_id=m.company_id AND cm.user_id=$1)";
    const { rows } = await this.pool.query<MediaRow>(
      `SELECT x.* FROM professional_campaign_media x JOIN professional_campaigns m ON m.id=x.campaign_id
       JOIN companies c ON c.id=m.company_id WHERE ${where}`,
      viewer.role === "STAFF" ? [id] : [viewer.userId, id],
    );
    const media = rows[0];
    if (!media) throw missing();
    const key = thumbnail ? media.thumbnail_key : media.storage_key;
    const mimeType = thumbnail ? media.thumbnail_mime : media.mime_type;
    const size = thumbnail ? media.thumbnail_size_bytes : media.size_bytes;
    if (!key || !mimeType || size === null) throw missing();
    const range = !thumbnail && media.kind === "VIDEO" ? parseRange(rangeHeader, size) : null;
    if (range === "unsatisfiable") throw new ProblemException(416, ErrorCode.HTTP_ERROR, { size });
    let bytes: Buffer | null;
    try {
      const storage = this.requireStorage();
      bytes = range ? await storage.getRange(key, range.start, range.end) : await storage.get(key);
    } catch {
      throw unavailable();
    }
    if (!bytes) throw missing();
    return { bytes, mimeType, size, range };
  }

  private schedule(id: string) {
    if (!this.processor || this.running.has(id)) return;
    const work = this.process(id)
      .catch(() => this.logger.error("Campaign video processing unavailable"))
      .finally(() => this.running.delete(id));
    this.running.set(id, work);
  }
  /** Explicit manual drain also works with automatic background jobs disabled (preproduction/tests). */
  async processPending(graceSeconds = RETRY_SECONDS): Promise<void> {
    if (!this.processor) return;
    await this.pool.query(
      `UPDATE professional_campaign_media SET status='FAILED',processing_token=NULL,processing_claimed_until=NULL,updated_at=now()
      WHERE status='PROCESSING' AND processing_attempts >= $1 AND (processing_claimed_until IS NULL OR processing_claimed_until<=now())`,
      [MAX_ATTEMPTS],
    );
    const { rows } = await this.pool.query<{ campaign_id: string }>(
      `SELECT campaign_id FROM professional_campaign_media WHERE status='PROCESSING' AND next_attempt_at<=now()
       AND updated_at<=now()-($1::double precision * interval '1 second')
       AND (processing_claimed_until IS NULL OR processing_claimed_until<=now()) ORDER BY next_attempt_at LIMIT 20`,
      [Math.max(0, graceSeconds)],
    );
    for (const row of rows) this.schedule(row.campaign_id);
    await Promise.allSettled(this.running.values());
    await this.cleanup.purgeReleased();
  }
  private async process(id: string) {
    if (!this.processor) return;
    const token = randomUUID();
    const { rows } = await this.pool.query<MediaRow>(
      `UPDATE professional_campaign_media SET processing_token=$2,processing_claimed_until=now()+interval '10 minutes',processing_attempts=processing_attempts+1
       WHERE campaign_id=$1 AND status='PROCESSING' AND next_attempt_at<=now() AND processing_attempts<$3
        AND (processing_claimed_until IS NULL OR processing_claimed_until<=now()) RETURNING *`,
      [id, token, MAX_ATTEMPTS],
    );
    const row = rows[0];
    if (!row) return;
    try {
      const processed = await this.processor.process({ videoKey: row.storage_key });
      if (processed.media) {
        const generated = this.validate({
          file: [
            {
              buffer: processed.media.video,
              size: processed.media.video.length,
              mimetype: "video/mp4",
              originalname: "encoded.mp4",
            },
          ],
          thumbnail: [
            {
              buffer: processed.media.thumbnail,
              size: processed.media.thumbnail.length,
              mimetype: "image/jpeg",
              originalname: "thumbnail.jpg",
            },
          ],
        });
        await this.store(generated, async (db, key, thumbnailKey) => {
          const updated = await db.query(
            `UPDATE professional_campaign_media SET status='READY',storage_key=$4,mime_type=$5,size_bytes=$6,width=$7,height=$8,duration_ms=$9,
             thumbnail_key=$10,thumbnail_mime=$11,thumbnail_size_bytes=$12,processing_token=NULL,processing_claimed_until=NULL,updated_at=now()
             WHERE campaign_id=$1 AND storage_key=$2 AND processing_token=$3 AND status='PROCESSING' RETURNING campaign_id`,
            [
              id,
              row.storage_key,
              token,
              key,
              generated.mimeType,
              generated.bytes.length,
              generated.width,
              generated.height,
              generated.durationMs,
              thumbnailKey,
              generated.thumbnail?.mimeType ?? null,
              generated.thumbnail?.bytes.length ?? null,
            ],
          );
          if (!updated.rowCount) throw new Error("Obsolete campaign video processing");
        });
        await this.cleanup.purgeReleased();
      } else {
        if (!row.thumbnail_key)
          throw new VideoProcessingError(false, "Campaign video thumbnail missing");
        await this.pool.query(
          `UPDATE professional_campaign_media SET status='READY',processing_token=NULL,processing_claimed_until=NULL,updated_at=now()
           WHERE campaign_id=$1 AND storage_key=$2 AND processing_token=$3 AND status='PROCESSING'`,
          [id, row.storage_key, token],
        );
      }
    } catch (error) {
      const transient =
        (error instanceof VideoProcessingError && error.transient) ||
        (error instanceof ProblemException && error.getStatus() === HttpStatus.SERVICE_UNAVAILABLE);
      const retry = transient && row.processing_attempts < MAX_ATTEMPTS;
      await this.pool.query(
        `UPDATE professional_campaign_media SET status=$4,processing_token=NULL,processing_claimed_until=NULL,
         next_attempt_at=now()+interval '60 seconds',updated_at=now()
         WHERE campaign_id=$1 AND storage_key=$2 AND processing_token=$3 AND status='PROCESSING'`,
        [id, row.storage_key, token, retry ? "PROCESSING" : "FAILED"],
      );
      this.logger.warn(
        retry ? "Campaign media retry scheduled" : "Campaign media processing failed",
      );
    }
  }
}
