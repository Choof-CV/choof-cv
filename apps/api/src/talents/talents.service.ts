import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { toPage } from "../candidate-jobs/pagination.js";
import type { VideoCvSubtitles } from "../candidate-profile/candidate-video.schemas.js";
import { parseRange } from "../candidate-profile/candidate-video.service.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { redactText } from "../common/errors/redaction.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { StreamsService } from "../media/streams/streams.service.js";
import { type PublicTalentRow, TalentsRepository } from "./talents.repository.js";
import type { PublicTalentView, TalentsQuery } from "./talents.schemas.js";

const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);

export function publicTalentView(row: PublicTalentRow): PublicTalentView {
  return {
    id: row.video_cv_id,
    video: {
      title: row.video_title,
      durationMs: row.duration_ms,
      width: row.width,
      height: row.height,
      hasStream: row.has_stream,
      hasSubtitles: row.has_subtitles,
      occupation: row.occupation,
      skills: row.video_skills,
      publishedAt: row.published_at.toISOString(),
    },
    candidate: {
      firstName: row.first_name,
      headline: row.headline,
      city: row.city,
      availability: row.availability,
      availableFrom: row.available_from,
      workTypes: row.work_types,
    },
  };
}

/**
 * Fil public des CV vidéo, visible sans compte (ajout du 08/10/2026 au CDC §5, opt-in du candidat). Chaque lecture
 * (fil, vidéo, miniature, sous-titres, liste HLS) revérifie que la vidéo est toujours partagée publiquement : un
 * retrait du partage, un masquage du profil, une suspension ou un refus par la modération la retirent aussitôt.
 * Les morceaux HLS restent servis par lien signé à durée limitée (`STREAM_LINK_TTL_SECONDS`).
 */
@Injectable()
export class TalentsService {
  private readonly logger = new Logger(TalentsService.name);

  constructor(
    @Inject(TalentsRepository) private readonly talents: TalentsRepository,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(StreamsService) private readonly streams: StreamsService,
  ) {}

  async search(
    query: TalentsQuery,
  ): Promise<{ items: PublicTalentView[]; nextCursor: string | null }> {
    return toPage(await this.talents.search(query), query.limit, publicTalentView);
  }

  async video(
    videoCvId: string,
    rangeHeader: string | undefined,
  ): Promise<{
    bytes: Buffer;
    mimeType: string;
    size: number;
    range: { start: number; end: number } | null;
  }> {
    const row = await this.listed(videoCvId);
    const storage = this.requireStorage();
    const size = Number(row.video_size_bytes);
    const range = parseRange(rangeHeader, size);
    if (range === "unsatisfiable") throw new ProblemException(416, ErrorCode.HTTP_ERROR, { size });
    const bytes = await this.guard(() =>
      range === null
        ? storage.get(row.video_key)
        : storage.getRange(row.video_key, range.start, range.end),
    );
    if (bytes === null) throw notFound();
    return { bytes, mimeType: row.video_mime, size, range };
  }

  async stream(videoCvId: string): Promise<string> {
    await this.listed(videoCvId);
    return this.streams.master({ table: "video_cvs", id: videoCvId });
  }

  async thumbnail(videoCvId: string): Promise<{ bytes: Buffer; mimeType: string }> {
    const row = await this.listed(videoCvId);
    const storage = this.requireStorage();
    const bytes = await this.guard(() => storage.get(row.thumbnail_key));
    if (bytes === null) throw notFound();
    return { bytes, mimeType: row.thumbnail_mime };
  }

  async subtitles(videoCvId: string): Promise<VideoCvSubtitles | null> {
    await this.listed(videoCvId);
    return this.talents.subtitles(videoCvId);
  }

  private async listed(videoCvId: string): Promise<PublicTalentRow> {
    const row = await this.talents.find(videoCvId);
    if (row === undefined) throw notFound();
    return row;
  }

  private requireStorage(): MediaStorage {
    if (this.storage === null) {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
    return this.storage;
  }

  private async guard<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      this.logger.error(
        `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
  }
}
