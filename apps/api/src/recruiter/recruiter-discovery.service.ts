import { redactText } from "../common/errors/redaction.js";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import type { PageQuery } from "../candidate-jobs/candidate-jobs.schemas.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { CandidateSectionsRepository } from "../candidate-profile/candidate-sections.repository.js";
import { parseRange } from "../candidate-profile/candidate-video.service.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import type { VideoCvSubtitles } from "../candidate-profile/candidate-video.schemas.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { StreamsService } from "../media/streams/streams.service.js";
import { CompanyService } from "./company.service.js";
import {
  type DiscoveryRow,
  RecruiterDiscoveryRepository,
} from "./recruiter-discovery.repository.js";
import type {
  CandidateFavoriteView,
  DiscoveryCandidateDetailView,
  DiscoveryCandidateView,
  DiscoveryQuery,
} from "./recruiter-discovery.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);

/** Vue d'un candidat du fil (partagée avec le tri par pertinence, Lot 8). */
export function view(row: DiscoveryRow): DiscoveryCandidateView {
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
      lastName: row.last_name,
      headline: row.headline,
      city: row.city,
      mobilityRegions: row.mobility_regions,
      availability: row.availability,
      availableFrom: row.available_from,
      workTypes: row.work_types,
      experienceYears: row.experience_years,
      skills: row.skills,
      languages: row.languages,
      hasPhoto: row.has_photo,
    },
    isFavorite: row.is_favorite,
  };
}

/**
 * Fil de découverte des candidats (CDC §7.2, §7.3) pour le recruteur connecté : CV vidéo PUBLIÉS de candidats
 * visibles par son entreprise, recherche, filtres, favoris, lecture privée des fichiers. Aucune coordonnée du
 * candidat. Tri : publications les plus récentes d'abord ; le score de pertinence du §8 relève d'un lot dédié.
 */
@Injectable()
export class RecruiterDiscoveryService {
  private readonly logger = new Logger(RecruiterDiscoveryService.name);

  constructor(
    @Inject(RecruiterDiscoveryRepository) private readonly discovery: RecruiterDiscoveryRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
    @Inject(CandidateSectionsRepository) private readonly sections: CandidateSectionsRepository,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(StreamsService) private readonly streams: StreamsService,
  ) {}

  async search(
    recruiter: RecruiterIdentity,
    query: DiscoveryQuery,
  ): Promise<Page<DiscoveryCandidateView>> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    return toPage(
      await this.discovery.search(companyId, recruiter.userId, query),
      query.limit,
      view,
    );
  }

  async detail(
    recruiter: RecruiterIdentity,
    videoCvId: string,
  ): Promise<DiscoveryCandidateDetailView> {
    const row = await this.visible(recruiter, videoCvId);
    const [experiences, educations] = await Promise.all([
      this.sections.listExperiences(row.candidate_user_id),
      this.sections.listEducations(row.candidate_user_id),
    ]);
    return {
      ...view(row),
      experiences: experiences.map((item) => ({
        jobTitle: item.job_title,
        companyName: item.company_name,
        startMonth: item.start_month,
        endMonth: item.end_month,
        isCurrent: item.is_current,
        description: item.description,
      })),
      educations: educations.map((item) => ({
        kind: item.kind,
        title: item.title,
        institution: item.institution,
        educationLevel: item.education_level,
        startYear: item.start_year,
        endYear: item.end_year,
      })),
    };
  }

  // Favoris (§7.2 « enregistrer ») : propres au recruteur connecté.

  /** Enregistre un candidat visible ; idempotent (`created: false` s'il l'était déjà). */
  async addFavorite(
    recruiter: RecruiterIdentity,
    videoCvId: string,
  ): Promise<{ created: boolean; favorite: { videoCvId: string; createdAt: string } }> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    const row = await this.discovery.find(companyId, recruiter.userId, videoCvId);
    if (row === undefined) throw notFound();
    const added = await this.discovery.addFavorite(
      companyId,
      recruiter.userId,
      row.candidate_user_id,
    );
    const existing =
      added ?? (await this.discovery.findFavorite(recruiter.userId, row.candidate_user_id));
    return {
      created: added !== undefined,
      favorite: {
        videoCvId,
        createdAt: (existing?.created_at ?? new Date()).toISOString(),
      },
    };
  }

  /** « Ignorer » (§7.2) : le candidat sort du fil du recruteur ; idempotent ; rétablissable. */
  async dismiss(recruiter: RecruiterIdentity, videoCvId: string): Promise<void> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    const row = await this.discovery.find(companyId, recruiter.userId, videoCvId);
    if (row === undefined) throw notFound();
    await this.discovery.dismiss(companyId, recruiter.userId, row.candidate_user_id);
  }

  async undismiss(recruiter: RecruiterIdentity, videoCvId: string): Promise<void> {
    await this.company.requireActiveCompanyId(recruiter);
    await this.discovery.undismiss(recruiter.userId, videoCvId);
  }

  async dismissals(
    recruiter: RecruiterIdentity,
    page: PageQuery,
  ): Promise<Page<{ candidate: DiscoveryCandidateView; dismissedAt: string }>> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    const rows = await this.discovery.dismissals(companyId, recruiter.userId, page);
    return toPage(rows, page.limit, (row) => ({
      candidate: view(row),
      dismissedAt: row.dismissed_at.toISOString(),
    }));
  }

  /** Vue d'un CV vidéo visible dans le fil (anti-répétition, O-051). */
  async recordView(recruiter: RecruiterIdentity, videoCvId: string): Promise<void> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const row = await this.discovery.find(companyId, recruiter.userId, videoCvId);
    if (row === undefined) throw notFound();
    await this.discovery.recordView(recruiter.userId, videoCvId);
  }

  /** Retire un favori du recruteur connecté ; sans effet s'il n'existe pas (idempotent). */
  async removeFavorite(recruiter: RecruiterIdentity, videoCvId: string): Promise<void> {
    await this.company.requireActiveCompanyId(recruiter);
    await this.discovery.removeFavorite(recruiter.userId, videoCvId);
  }

  async favorites(
    recruiter: RecruiterIdentity,
    page: PageQuery,
  ): Promise<Page<CandidateFavoriteView>> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    const rows = await this.discovery.favorites(companyId, recruiter.userId, page);
    return toPage(rows, page.limit, (row) => ({
      candidate: view(row),
      favoritedAt: row.favorited_at.toISOString(),
    }));
  }

  // Fichiers : uniquement pour un candidat visible par l'entreprise, CV vidéo publié.

  async video(
    recruiter: RecruiterIdentity,
    videoCvId: string,
    rangeHeader: string | undefined,
  ): Promise<{
    bytes: Buffer;
    mimeType: string;
    size: number;
    range: { start: number; end: number } | null;
  }> {
    const row = await this.visible(recruiter, videoCvId);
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

  /** Sous-titres du CV vidéo publié (§6.3), mêmes droits que la vidéo. */
  async subtitles(
    recruiter: RecruiterIdentity,
    videoCvId: string,
  ): Promise<VideoCvSubtitles | null> {
    await this.visible(recruiter, videoCvId);
    return this.discovery.subtitles(videoCvId);
  }

  /** Streaming adaptatif : liste principale HLS, mêmes droits que la vidéo. */
  async stream(recruiter: RecruiterIdentity, videoCvId: string): Promise<string> {
    await this.visible(recruiter, videoCvId);
    return this.streams.master({ table: "video_cvs", id: videoCvId });
  }

  async thumbnail(
    recruiter: RecruiterIdentity,
    videoCvId: string,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    const row = await this.visible(recruiter, videoCvId);
    return { bytes: await this.object(row.thumbnail_key), mimeType: row.thumbnail_mime };
  }

  async photo(
    recruiter: RecruiterIdentity,
    videoCvId: string,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    const row = await this.visible(recruiter, videoCvId);
    const photo = await this.discovery.photo(row.candidate_user_id);
    if (photo === undefined) throw notFound();
    return { bytes: await this.object(photo.storage_key), mimeType: photo.mime_type };
  }

  private async visible(recruiter: RecruiterIdentity, videoCvId: string): Promise<DiscoveryRow> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    const row = await this.discovery.find(companyId, recruiter.userId, videoCvId);
    if (row === undefined) throw notFound();
    return row;
  }

  private async object(key: string): Promise<Buffer> {
    const storage = this.requireStorage();
    const bytes = await this.guard(() => storage.get(key));
    if (bytes === null) throw notFound();
    return bytes;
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
