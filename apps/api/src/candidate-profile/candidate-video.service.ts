import { APP_CONFIG, type ApiConfig } from "../config/app-config.js";
import { redactText } from "../common/errors/redaction.js";
import { createHash, randomUUID } from "node:crypto";
import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { type CandidateIdentity, ownedByCandidate } from "../auth/candidate-ownership.js";
import { reportError } from "../common/errors/error-reporter.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import {
  inspectPhoto,
  type InspectionFailure,
  MEDIA_LIMITS,
  stripJpegMetadata,
} from "../media/file-inspection.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { StreamsService } from "../media/streams/streams.service.js";
import { inspectVideo, VIDEO_MAX_BYTES, type VideoFailure } from "../media/video-inspection.js";
import type { PackagedStream } from "../media/video-stream.js";
import {
  VIDEO_PROCESSOR,
  VideoProcessingError,
  type VideoProcessor,
} from "../media/video-processor.js";
import { CandidateMediaRepository } from "./candidate-media.repository.js";
import { CandidateMediaService, type UploadedMedia } from "./candidate-media.service.js";
import { CandidateProfileRepository } from "./candidate-profile.repository.js";
import { CandidateSectionsRepository } from "./candidate-sections.repository.js";
import {
  CandidateVideoRepository,
  type VideoCvMedia,
  type VideoCvRow,
} from "./candidate-video.repository.js";
import {
  PUBLIC_LISTING_TEXT_VERSION,
  type PublicListingInput,
  type VideoCvMetadata,
  type VideoCvSettings,
  type VideoCvSubtitles,
  type VideoCvView,
} from "./candidate-video.schemas.js";

/** Fichiers reçus : la vidéo et sa miniature (générée par l'appareil). */
export interface UploadedVideoCv {
  video?: UploadedMedia[];
  thumbnail?: UploadedMedia[];
}

const ownerOf = (row: { user_id: string }) => row.user_id;
/** Tentatives de traitement avant refus technique (échecs transitoires du stockage). */
const MAX_PROCESSING_ATTEMPTS = 3;
/** Délai avant reprise d'une vidéo restée en traitement (redémarrage, échec transitoire). */
const PROCESSING_RETRY_SECONDS = 60;

function missingForPublication(row: VideoCvRow): VideoCvView["missingForPublication"] {
  const missing: VideoCvView["missingForPublication"] = [];
  if (row.title === null) missing.push("title");
  if (row.occupation === null) missing.push("occupation");
  if (row.skills.length === 0) missing.push("skills");
  return missing;
}

function view(row: VideoCvRow): VideoCvView {
  return {
    id: row.id,
    status: row.status,
    title: row.title,
    occupation: row.occupation,
    skills: row.skills,
    durationMs: row.duration_ms,
    width: row.width,
    height: row.height,
    sizeBytes: Number(row.video_size_bytes),
    mimeType: row.video_mime,
    subtitles: row.subtitles,
    hasStream: row.has_stream,
    thumbnail: {
      mimeType: row.thumbnail_mime,
      width: row.thumbnail_width,
      height: row.thumbnail_height,
    },
    refusalReason: row.refusal_reason,
    // Motif d'un refus par la modération (Lot 3.K), communiqué au candidat.
    moderationReason: row.moderation_reason,
    publicListing: {
      enabled: row.public_listing,
      consentedAt: row.public_listing_consented_at?.toISOString() ?? null,
      textVersion: row.public_listing_text_version,
      blockedReason: row.public_listing_blocked_reason,
    },
    missingForPublication: missingForPublication(row),
    processedAt: row.processed_at?.toISOString() ?? null,
    publishedAt: row.published_at?.toISOString() ?? null,
    archivedAt: row.archived_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * CV vidéo du candidat connecté (CDC §6.3). Propriétaire : TOUJOURS `candidate.userId` (session).
 * Stockage : celui du Lot 3.D (privé), même file de suppression. Cohérence base / stockage : fichiers validés,
 * clés inscrites « en attente », objets écrits, référence enregistrée en transaction, puis seulement les
 * anciens objets supprimés. Traitement en arrière-plan : `VideoProcessor` (vérification en l'absence de
 * fournisseur vidéo, D-010).
 */
@Injectable()
export class CandidateVideoService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CandidateVideoService.name);
  private readonly running = new Map<string, Promise<void>>();
  private sweeper: NodeJS.Timeout | undefined;

  constructor(
    @Inject(APP_CONFIG) private readonly config: ApiConfig,
    @Inject(CandidateProfileRepository) private readonly profiles: CandidateProfileRepository,
    @Inject(CandidateSectionsRepository) private readonly sections: CandidateSectionsRepository,
    @Inject(CandidateMediaRepository) private readonly mediaRepository: CandidateMediaRepository,
    @Inject(CandidateMediaService) private readonly media: CandidateMediaService,
    @Inject(CandidateVideoRepository) private readonly videos: CandidateVideoRepository,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(VIDEO_PROCESSOR) private readonly processor: VideoProcessor | null,
    @Inject(StreamsService) private readonly streams: StreamsService,
  ) {}

  /** Reprise des traitements interrompus, puis vérification périodique (échecs transitoires). */
  onApplicationBootstrap(): void {
    if (this.processor === null || this.config.backgroundJobsEnabled === false) return;
    const sweep = () => {
      void this.processPending().catch((error: unknown) => {
        reportError(error, { source: "worker:video", step: "sweep" });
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

  async settings(): Promise<VideoCvSettings> {
    return { ...(await this.videos.settings()), maxSizeBytes: VIDEO_MAX_BYTES };
  }

  async list(candidate: CandidateIdentity): Promise<VideoCvView[]> {
    const rows = await this.videos.list(candidate.userId);
    return rows.map((row) => view(ownedByCandidate(row, candidate, ownerOf)));
  }

  async get(candidate: CandidateIdentity, id: string): Promise<VideoCvView> {
    return view(ownedByCandidate(await this.videos.find(candidate.userId, id), candidate, ownerOf));
  }

  // Création et remplacement.

  /** Nouveau CV vidéo (en traitement) ; un seul CV vidéo non archivé à la fois (409 `video_exists`). */
  async create(
    candidate: CandidateIdentity,
    files: UploadedVideoCv | undefined,
  ): Promise<VideoCvView> {
    const storage = this.requireStorage();
    if (!(await this.mediaRepository.profileExists(candidate.userId))) throw profileRequired();
    if ((await this.videos.list(candidate.userId)).some((row) => row.status !== "ARCHIVED")) {
      throw conflict([{ path: "", code: "video_exists" }]);
    }
    const media = await this.validate(files);
    const id = await this.store(storage, media, (db, stored) =>
      this.guardUnique(async () => {
        if (!(await this.sections.lockProfile(db, candidate.userId))) throw profileRequired();
        return this.videos.insert(db, candidate.userId, stored);
      }),
    );
    this.schedule(id);
    return this.get(candidate, id);
  }

  /** Nouvelle vidéo pour un CV existant (brouillon, publié ou refusé) : retour en traitement. */
  async replaceMedia(
    candidate: CandidateIdentity,
    id: string,
    files: UploadedVideoCv | undefined,
  ): Promise<VideoCvView> {
    const storage = this.requireStorage();
    const current = ownedByCandidate(
      await this.videos.find(candidate.userId, id),
      candidate,
      ownerOf,
    );
    requireStatus(current.status, ["DRAFT", "PUBLISHED", "REFUSED"]);
    const media = await this.validate(files);
    await this.store(storage, media, async (db, stored) => {
      const locked = ownedByCandidate(
        await this.videos.lock(db, candidate.userId, id),
        candidate,
        ownerOf,
      );
      requireStatus(locked.status, ["DRAFT", "PUBLISHED", "REFUSED"]);
      await this.videos.replaceMedia(db, candidate.userId, id, stored);
      return id;
    });
    await this.media.purgeReleased();
    this.schedule(id);
    return this.get(candidate, id);
  }

  // Métadonnées, publication, archivage, suppression.

  /**
   * Sous-titres saisis ou corrigés (§6.3) : vidéo traitée (durée connue), brouillon, publiée ou archivée. Une liste
   * vide les supprime. Remplacer la vidéo les supprime aussi (horodatage propre à la vidéo).
   */
  async updateSubtitles(
    candidate: CandidateIdentity,
    id: string,
    subtitles: VideoCvSubtitles,
  ): Promise<VideoCvView> {
    await this.profiles.transaction(async (db) => {
      const locked = ownedByCandidate(
        await this.videos.lock(db, candidate.userId, id),
        candidate,
        ownerOf,
      );
      requireStatus(locked.status, ["DRAFT", "PUBLISHED", "ARCHIVED"]);
      const last = subtitles.cues.at(-1);
      if (last !== undefined && last.endMs > locked.duration_ms) {
        throw invalid([
          { path: `cues.${String(subtitles.cues.length - 1)}.endMs`, code: "after_video_end" },
        ]);
      }
      await this.videos.updateSubtitles(
        db,
        candidate.userId,
        id,
        subtitles.cues.length === 0 ? null : subtitles,
      );
    });
    return this.get(candidate, id);
  }

  async updateMetadata(
    candidate: CandidateIdentity,
    id: string,
    metadata: VideoCvMetadata,
  ): Promise<VideoCvView> {
    await this.profiles.transaction(async (db) => {
      const locked = ownedByCandidate(
        await this.videos.lock(db, candidate.userId, id),
        candidate,
        ownerOf,
      );
      requireStatus(locked.status, ["DRAFT", "PROCESSING", "PUBLISHED", "REFUSED"]);
      const issues: ValidationIssue[] = [];
      if (
        metadata.occupationId !== null &&
        !(await this.videos.isSelectableOccupation(db, metadata.occupationId))
      ) {
        issues.push({ path: "occupationId", code: "unknown_or_inactive" });
      }
      for (const skillId of await this.videos.unselectableSkills(db, metadata.skillIds)) {
        issues.push({
          path: `skillIds.${String(metadata.skillIds.indexOf(skillId))}`,
          code: "unknown_or_inactive",
        });
      }
      if (issues.length > 0) throw invalid(issues);
      // Un CV publié reste complet : titre, catégorie et au moins une compétence.
      if (locked.status === "PUBLISHED") {
        const missing = [
          ...(metadata.title === null ? [{ path: "title", code: "required" }] : []),
          ...(metadata.occupationId === null ? [{ path: "occupationId", code: "required" }] : []),
          ...(metadata.skillIds.length === 0 ? [{ path: "skillIds", code: "required" }] : []),
        ];
        if (missing.length > 0) throw conflict(missing);
      }
      await this.videos.updateMetadata(
        db,
        candidate.userId,
        id,
        metadata.title,
        metadata.occupationId,
        metadata.skillIds,
      );
    });
    return this.get(candidate, id);
  }

  /**
   * Partage dans le fil public visible sans compte (opt-in, révocable à tout moment). Activation : brouillon ou
   * vidéo publiée, accord donné sur le texte d'explication en vigueur, jamais après un retrait par la modération.
   * La vidéo n'apparaît dans le fil que publiée, avec un profil visible et un compte actif (contrôle de lecture).
   */
  async updatePublicListing(
    candidate: CandidateIdentity,
    id: string,
    input: PublicListingInput,
  ): Promise<VideoCvView> {
    await this.profiles.transaction(async (db) => {
      const locked = ownedByCandidate(
        await this.videos.lock(db, candidate.userId, id),
        candidate,
        ownerOf,
      );
      if (!input.enabled) {
        await this.videos.setPublicListing(db, candidate.userId, id, null);
        return;
      }
      requireStatus(locked.status, ["DRAFT", "PUBLISHED"]);
      if (locked.public_listing_blocked_reason !== null) {
        throw conflict([{ path: "enabled", code: "public_listing_blocked" }]);
      }
      if (input.textVersion !== PUBLIC_LISTING_TEXT_VERSION) {
        throw conflict([{ path: "textVersion", code: "text_version_outdated" }]);
      }
      await this.videos.setPublicListing(db, candidate.userId, id, {
        textVersion: PUBLIC_LISTING_TEXT_VERSION,
      });
    });
    return this.get(candidate, id);
  }

  /** Publication d'un brouillon traité et complet (titre, catégorie, compétences, miniature). */
  async publish(candidate: CandidateIdentity, id: string): Promise<VideoCvView> {
    await this.profiles.transaction(async (db) => {
      const locked = ownedByCandidate(
        await this.videos.lock(db, candidate.userId, id),
        candidate,
        ownerOf,
      );
      requireStatus(locked.status, ["DRAFT"]);
      if (locked.width * 16 !== locked.height * 9)
        throw conflict([{ path: "video", code: "orientation" }]);
      const missing = [
        ...(locked.title === null ? [{ path: "title", code: "required" }] : []),
        ...(locked.occupation_id === null ? [{ path: "occupationId", code: "required" }] : []),
        ...((await this.videos.skillCount(db, id)) === 0
          ? [{ path: "skillIds", code: "required" }]
          : []),
      ];
      if (missing.length > 0) throw conflict(missing);
      await this.videos.setStatus(db, candidate.userId, id, "PUBLISHED");
    });
    return this.get(candidate, id);
  }

  /** Archivage (le CV n'est plus en cours ; un nouveau peut être créé). Fichiers conservés. */
  async archive(candidate: CandidateIdentity, id: string): Promise<VideoCvView> {
    await this.profiles.transaction(async (db) => {
      const locked = ownedByCandidate(
        await this.videos.lock(db, candidate.userId, id),
        candidate,
        ownerOf,
      );
      requireStatus(locked.status, ["DRAFT", "PUBLISHED", "REFUSED"]);
      await this.videos.setStatus(db, candidate.userId, id, "ARCHIVED");
    });
    return this.get(candidate, id);
  }

  /** Suppression définitive : référence retirée (clés mises en file), puis objets supprimés. */
  async remove(candidate: CandidateIdentity, id: string): Promise<void> {
    this.requireStorage();
    const removed = ownedByCandidate(
      await this.profiles.transaction((db) => this.videos.remove(db, candidate.userId, id)),
      candidate,
      ownerOf,
    );
    await this.media.discard(removed.video_key);
    await this.media.discard(removed.thumbnail_key);
    await this.media.purgeReleased();
  }

  // Lecture privée.

  async thumbnail(
    candidate: CandidateIdentity,
    id: string,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    const storage = this.requireStorage();
    const row = ownedByCandidate(await this.videos.find(candidate.userId, id), candidate, ownerOf);
    const bytes = await this.guard(() => storage.get(row.thumbnail_key));
    if (bytes === null) throw notFound();
    return { bytes, mimeType: row.thumbnail_mime };
  }

  /**
   * Vidéo du candidat, entière ou partielle (`Range: bytes=…`, lecture progressive des lecteurs vidéo).
   * `range` : plage déjà validée par rapport à la taille connue.
   */
  /** Streaming adaptatif de sa propre vidéo (aperçu) : liste principale HLS. */
  async stream(candidate: CandidateIdentity, id: string): Promise<string> {
    ownedByCandidate(await this.videos.find(candidate.userId, id), candidate, ownerOf);
    return this.streams.master({ table: "video_cvs", id });
  }

  async video(
    candidate: CandidateIdentity,
    id: string,
    rangeHeader: string | undefined,
  ): Promise<{
    bytes: Buffer;
    mimeType: string;
    size: number;
    range: { start: number; end: number } | null;
  }> {
    const storage = this.requireStorage();
    const row = ownedByCandidate(await this.videos.find(candidate.userId, id), candidate, ownerOf);
    const size = Number(row.video_size_bytes);
    const range = parseRange(rangeHeader, size);
    if (range === "unsatisfiable") {
      throw new ProblemException(416, ErrorCode.HTTP_ERROR, { size });
    }
    const bytes = await this.guard(() =>
      range === null
        ? storage.get(row.video_key)
        : storage.getRange(row.video_key, range.start, range.end),
    );
    if (bytes === null) throw notFound();
    return { bytes, mimeType: row.video_mime, size, range };
  }

  // Traitement en arrière-plan.

  /** Lance le traitement sans attendre (la réponse HTTP renvoie le statut « en traitement »). */
  schedule(id: string): void {
    if (
      this.processor === null ||
      this.config.backgroundJobsEnabled === false ||
      this.running.has(id)
    )
      return;
    const run = this.process(id)
      .catch((error: unknown) => {
        reportError(error, { source: "worker:video", step: "process" });
      })
      .finally(() => this.running.delete(id));
    this.running.set(id, run);
  }

  /** Traite les vidéos restées en traitement (reprise) ; attend aussi les traitements en cours. */
  async processPending(graceSeconds = PROCESSING_RETRY_SECONDS): Promise<void> {
    for (const id of await this.videos.pendingProcessing(20, graceSeconds)) this.schedule(id);
    await Promise.allSettled(this.running.values());
  }

  private async process(id: string): Promise<void> {
    if (this.processor === null) return;
    const row = await this.videos.forProcessing(id);
    if (row === undefined) return; // supprimée, remplacée ou déjà traitée
    try {
      const processed = await this.processor.process({ videoKey: row.video_key });
      if (processed.media === undefined) {
        await this.videos.markProcessed(id, row.video_key, processed);
      } else {
        const generated = processed.media;
        await this.store(
          this.requireStorage(),
          {
            video: generated.video,
            thumbnail: generated.thumbnail,
            ...(generated.stream === undefined ? {} : { stream: generated.stream }),
            info: {
              videoMime: "video/mp4",
              durationMs: processed.durationMs,
              width: processed.width,
              height: processed.height,
              thumbnailMime: "image/jpeg",
              thumbnailWidth: generated.thumbnailWidth,
              thumbnailHeight: generated.thumbnailHeight,
            },
          },
          async (db, media) => {
            if (!(await this.videos.replaceProcessed(db, row.user_id, id, row.video_key, media)))
              throw new Error("traitement devenu obsolète");
          },
        );
        await this.media.purgeReleased();
      }
    } catch (error) {
      const transient =
        (error instanceof VideoProcessingError && error.transient) ||
        (error instanceof ProblemException && error.getStatus() === HttpStatus.SERVICE_UNAVAILABLE);
      if (transient && row.processing_attempts + 1 < MAX_PROCESSING_ATTEMPTS) {
        this.logger.warn(
          `traitement vidéo reporté (${error instanceof Error ? redactText(error.message) : "stockage indisponible"})`,
        );
        await this.videos.recordAttempt(id, row.video_key);
        return;
      }
      this.logger.warn(
        `traitement vidéo en échec (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      await this.videos.markRefused(id, row.video_key);
    }
  }

  // Validation et écriture.

  private async validate(files: UploadedVideoCv | undefined): Promise<{
    video: Buffer;
    thumbnail: Buffer;
    info: Omit<
      VideoCvMedia,
      "videoKey" | "thumbnailKey" | "videoSha256" | "videoSizeBytes" | "thumbnailSizeBytes"
    >;
  }> {
    const video = files?.video?.[0];
    const thumbnail = files?.thumbnail?.[0];
    const absent: ValidationIssue[] = [
      ...(video === undefined ? [{ path: "video", code: "required" }] : []),
      ...(thumbnail === undefined ? [{ path: "thumbnail", code: "required" }] : []),
    ];
    if (video === undefined || thumbnail === undefined) throw invalid(absent);
    if (
      video.buffer.length > VIDEO_MAX_BYTES ||
      thumbnail.buffer.length > MEDIA_LIMITS.photoMaxBytes
    ) {
      throw new ProblemException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.PAYLOAD_TOO_LARGE);
    }
    const limits = await this.videos.settings();
    const inspectedVideo = inspectVideo(video.buffer, video.mimetype, video.originalname, limits);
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
    return {
      video: video.buffer,
      thumbnail: thumbnailBytes,
      info: {
        videoMime: inspectedVideo.value.mimeType,
        durationMs: inspectedVideo.value.durationMs,
        width: inspectedVideo.value.width,
        height: inspectedVideo.value.height,
        thumbnailMime: inspectedThumbnail.value.mimeType,
        thumbnailWidth: inspectedThumbnail.value.width,
        thumbnailHeight: inspectedThumbnail.value.height,
      },
    };
  }

  /**
   * Écrit la vidéo et la miniature (clés inscrites « en attente » avant l'écriture), puis enregistre la
   * référence en transaction. Tout échec retire les nouveaux objets ; l'éventuel ancien CV reste intact.
   */
  private async store<T>(
    storage: MediaStorage,
    validated: Awaited<ReturnType<CandidateVideoService["validate"]>> & { stream?: PackagedStream },
    reference: (
      db: Parameters<Parameters<CandidateProfileRepository["transaction"]>[0]>[0],
      media: VideoCvMedia,
    ) => Promise<T>,
  ): Promise<T> {
    const media: VideoCvMedia = {
      ...validated.info,
      videoKey: `candidate-media/${randomUUID()}`,
      thumbnailKey: `candidate-media/${randomUUID()}`,
      videoSizeBytes: validated.video.length,
      videoSha256: createHash("sha256").update(validated.video).digest("hex"),
      thumbnailSizeBytes: validated.thumbnail.length,
      ...(validated.stream === undefined
        ? {}
        : {
            stream: {
              key: `candidate-media/${randomUUID()}`,
              sizeBytes: validated.stream.bytes.length,
              sha256: createHash("sha256").update(validated.stream.bytes).digest("hex"),
              renditions: validated.stream.renditions,
            },
          }),
    };
    const keys = [
      media.videoKey,
      media.thumbnailKey,
      ...(media.stream === undefined ? [] : [media.stream.key]),
    ];
    for (const key of keys) await this.mediaRepository.markUploadPending(key);
    try {
      await storage.put(media.videoKey, validated.video, media.videoMime);
      await storage.put(media.thumbnailKey, validated.thumbnail, media.thumbnailMime);
      if (media.stream !== undefined && validated.stream !== undefined) {
        await storage.put(media.stream.key, validated.stream.bytes, "video/mp4");
      }
    } catch (error) {
      for (const key of keys) await this.media.discard(key);
      this.logger.error(
        `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      throw storageUnavailable();
    }
    try {
      return await this.profiles.transaction(async (db) => {
        const result = await reference(db, media);
        for (const key of keys) await this.mediaRepository.confirmUpload(db, key);
        return result;
      });
    } catch (error) {
      for (const key of keys) await this.media.discard(key);
      throw error;
    }
  }

  /** Deux créations simultanées : l'index unique « un CV vidéo en cours » tranche (409). */
  private async guardUnique<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        (error as { code?: unknown }).code === "23505"
      ) {
        throw conflict([{ path: "", code: "video_exists" }]);
      }
      throw error;
    }
  }

  private requireStorage(): MediaStorage {
    if (this.storage === null) throw storageUnavailable();
    return this.storage;
  }

  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      this.logger.error(
        `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      throw storageUnavailable();
    }
  }
}

/** Plage d'octets unique `bytes=a-b`, `bytes=a-` ou `bytes=-n` ; `null` sans en-tête ou si ignorée. */
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | null | "unsatisfiable" {
  if (header === undefined) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match === null || (match[1] === "" && match[2] === "")) return null;
  let start: number;
  let end: number;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (suffix === 0) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (start >= size || end < start) return "unsatisfiable";
  return { start, end };
}

function requireStatus(status: string, allowed: readonly string[]): void {
  if (!allowed.includes(status)) throw conflict([{ path: "status", code: "invalid_status" }]);
}

function invalid(errors: ValidationIssue[]): ProblemException {
  return new ProblemException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, { errors });
}

function conflict(errors: ValidationIssue[]): ProblemException {
  return new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, { errors });
}

function profileRequired(): ProblemException {
  return conflict([{ path: "profile", code: "required" }]);
}

function notFound(): ProblemException {
  return new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
}

function storageUnavailable(): ProblemException {
  return new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
    errors: [{ path: "", code: "storage_unavailable" }],
  });
}

/** Refus d'un fichier : vide (400), format non pris en charge (415), contenu, durée ou orientation (422). */
function rejected(
  path: "video" | "thumbnail",
  reason: VideoFailure | InspectionFailure,
): ProblemException {
  const errors = [{ path, code: reason }];
  if (reason === "empty") return invalid(errors);
  if (reason === "unsupported_format") {
    return new ProblemException(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      ErrorCode.UNSUPPORTED_MEDIA_TYPE,
      {
        errors,
      },
    );
  }
  return new ProblemException(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.UNPROCESSABLE_CONTENT, {
    errors,
  });
}
