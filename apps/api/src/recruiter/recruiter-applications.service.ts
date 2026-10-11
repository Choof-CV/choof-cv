import { redactText } from "../common/errors/redaction.js";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { CandidateMediaRepository } from "../candidate-profile/candidate-media.repository.js";
import { CandidateProfileRepository } from "../candidate-profile/candidate-profile.repository.js";
import { CandidateSectionsRepository } from "../candidate-profile/candidate-sections.repository.js";
import { parseRange } from "../candidate-profile/candidate-video.service.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { StreamsService } from "../media/streams/streams.service.js";
import { CompanyService } from "./company.service.js";
import {
  type ReceivedApplicationRow,
  RecruiterApplicationsRepository,
} from "./recruiter-applications.repository.js";
import {
  allowedRecruiterStatuses,
  type ReceivedApplicationDetailView,
  type ReceivedApplicationsQuery,
  type ReceivedApplicationView,
  type RecruiterStatus,
} from "./recruiter-applications.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };
/** Marque d'ordre des octets UTF-8 : les tableurs reconnaissent l'encodage. */
const BOM = String.fromCharCode(0xfeff);
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);

function summary(row: ReceivedApplicationRow): ReceivedApplicationView {
  const withdrawn = row.status === "WITHDRAWN";
  return {
    id: row.id,
    status: row.status,
    job: { id: row.job_id, title: row.job_title },
    candidate: withdrawn
      ? null
      : {
          firstName: row.first_name,
          lastName: row.last_name,
          headline: row.headline,
          city: row.city,
        },
    videoCv: { title: row.video_title, durationMs: row.video_duration_ms },
    hasCv: row.cv_key !== null,
    allowedStatuses: [...allowedRecruiterStatuses(row.status)],
    statusChangedAt: row.status_changed_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

/** Cellule CSV : guillemets doublés ; formule neutralisée (= + - @ en tête, injection dans les tableurs). */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * Candidatures reçues par l'entreprise du recruteur connecté (§7.4 « consulter les candidatures par offre et faire
 * évoluer leur statut », « notes internes », « exporter ») et fichiers envoyés par le candidat (lecture privée).
 * Seules les candidatures aux offres de SON entreprise sont accessibles ; toute autre est « introuvable » (404).
 * Une candidature retirée par le candidat ne donne plus accès à son profil ni à ses fichiers.
 */
@Injectable()
export class RecruiterApplicationsService {
  private readonly logger = new Logger(RecruiterApplicationsService.name);

  constructor(
    @Inject(RecruiterApplicationsRepository)
    private readonly applications: RecruiterApplicationsRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
    @Inject(CandidateProfileRepository) private readonly profiles: CandidateProfileRepository,
    @Inject(CandidateSectionsRepository) private readonly sections: CandidateSectionsRepository,
    @Inject(CandidateMediaRepository) private readonly media: CandidateMediaRepository,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(StreamsService) private readonly streams: StreamsService,
  ) {}

  async listForJob(
    recruiter: RecruiterIdentity,
    jobId: string,
    query: ReceivedApplicationsQuery,
  ): Promise<Page<ReceivedApplicationView>> {
    const companyId = await this.company.requireCompanyId(recruiter);
    if (!(await this.applications.ownsJob(companyId, jobId))) throw notFound();
    return toPage(
      await this.applications.listForJob(companyId, jobId, query),
      query.limit,
      summary,
    );
  }

  /**
   * Détail d'une candidature. Première ouverture par l'entreprise : « envoyée » devient « consultée » (§6.4), avec
   * l'entreprise pour auteur dans l'historique.
   */
  async get(
    recruiter: RecruiterIdentity,
    applicationId: string,
  ): Promise<ReceivedApplicationDetailView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    await this.applications.transaction(async (db) => {
      const locked = await this.applications.lock(db, companyId, applicationId);
      if (locked === undefined) throw notFound();
      if (locked.status === "SENT") {
        await this.applications.setStatus(db, applicationId, "VIEWED", recruiter.userId);
      }
    });
    return this.detail(recruiter, companyId, applicationId);
  }

  async changeStatus(
    recruiter: RecruiterIdentity,
    applicationId: string,
    status: RecruiterStatus,
  ): Promise<ReceivedApplicationDetailView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    await this.applications.transaction(async (db) => {
      const locked = await this.applications.lock(db, companyId, applicationId);
      if (locked === undefined) throw notFound();
      if (!allowedRecruiterStatuses(locked.status).includes(status)) {
        throw new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, {
          errors: [{ path: "status", code: "invalid_transition" }],
        });
      }
      await this.applications.setStatus(db, applicationId, status, recruiter.userId);
    });
    return this.detail(recruiter, companyId, applicationId);
  }

  /** Note interne (§7.4), jamais visible par le candidat. */
  async addNote(
    recruiter: RecruiterIdentity,
    applicationId: string,
    body: string,
  ): Promise<ReceivedApplicationDetailView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    await this.applications.transaction(async (db) => {
      if ((await this.applications.lock(db, companyId, applicationId)) === undefined)
        throw notFound();
      await this.applications.addNote(db, applicationId, recruiter.userId, body);
    });
    return this.detail(recruiter, companyId, applicationId);
  }

  /** Export CSV (UTF-8, séparateur virgule) des candidatures non retirées d'une offre (§7.4). */
  async exportCsv(recruiter: RecruiterIdentity, jobId: string): Promise<string> {
    const companyId = await this.company.requireCompanyId(recruiter);
    if (!(await this.applications.ownsJob(companyId, jobId))) throw notFound();
    const rows = await this.applications.exportForJob(companyId, jobId);
    const header = [
      "candidature",
      "prenom",
      "nom",
      "titre",
      "ville",
      "statut",
      "date_candidature",
      "cv_video",
      "cv_pdf",
    ];
    const lines = rows.map((row) =>
      [
        row.id,
        row.first_name,
        row.last_name,
        row.headline ?? "",
        row.city?.labelFr ?? "",
        row.status,
        row.created_at.toISOString(),
        row.video_title,
        row.cv_key === null ? "non" : "oui",
      ]
        .map(csvCell)
        .join(","),
    );
    return `${BOM}${[header.join(","), ...lines].join("\r\n")}\r\n`;
  }

  // Fichiers envoyés (figés à la candidature, Lot 3.F) et photo actuelle du candidat.

  async video(
    recruiter: RecruiterIdentity,
    applicationId: string,
    rangeHeader: string | undefined,
  ): Promise<{
    bytes: Buffer;
    mimeType: string;
    size: number;
    range: { start: number; end: number } | null;
  }> {
    const row = await this.readable(recruiter, applicationId);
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

  /** Streaming adaptatif de la vidéo figée : liste principale HLS, mêmes droits que la vidéo. */
  async stream(recruiter: RecruiterIdentity, applicationId: string): Promise<string> {
    await this.readable(recruiter, applicationId);
    return this.streams.master({ table: "applications", id: applicationId });
  }

  async thumbnail(
    recruiter: RecruiterIdentity,
    applicationId: string,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    const row = await this.readable(recruiter, applicationId);
    return { bytes: await this.object(row.thumbnail_key), mimeType: row.thumbnail_mime };
  }

  async cv(
    recruiter: RecruiterIdentity,
    applicationId: string,
  ): Promise<{ bytes: Buffer; filename: string }> {
    const row = await this.readable(recruiter, applicationId);
    if (row.cv_key === null) throw notFound();
    return { bytes: await this.object(row.cv_key), filename: row.cv_filename ?? "cv.pdf" };
  }

  async photo(
    recruiter: RecruiterIdentity,
    applicationId: string,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    const row = await this.readable(recruiter, applicationId);
    const photo = await this.media.find(row.candidate_user_id, "PROFILE_PHOTO");
    if (photo === undefined) throw notFound();
    return { bytes: await this.object(photo.storage_key), mimeType: photo.mime_type };
  }

  // Outils.

  private async detail(
    recruiter: RecruiterIdentity,
    companyId: string,
    applicationId: string,
  ): Promise<ReceivedApplicationDetailView> {
    const row = await this.applications.find(companyId, applicationId);
    if (row === undefined) throw notFound();
    const [history, notes] = await Promise.all([
      this.applications.history(companyId, applicationId),
      this.applications.notes(companyId, applicationId),
    ]);
    return {
      ...summary(row),
      profile: row.status === "WITHDRAWN" ? null : await this.profile(row.candidate_user_id),
      video: {
        title: row.video_title,
        durationMs: row.video_duration_ms,
        width: row.video_width,
        height: row.video_height,
        mimeType: row.video_mime,
        hasStream: row.has_stream,
        subtitles: row.subtitles,
      },
      cv:
        row.cv_filename === null || row.cv_size_bytes === null
          ? null
          : { filename: row.cv_filename, sizeBytes: row.cv_size_bytes },
      history: history.map((entry) => ({
        from: entry.from_status,
        to: entry.to_status,
        at: entry.changed_at.toISOString(),
        by: entry.by,
      })),
      notes: notes.map((note) => ({
        id: note.id,
        body: note.body,
        author:
          note.author_user_id === null
            ? null
            : { firstName: note.first_name, lastName: note.last_name },
        mine: note.author_user_id === recruiter.userId,
        createdAt: note.created_at.toISOString(),
      })),
    };
  }

  /** Profil Choof CV du candidat (§6.4 « candidature avec le profil ») : sans visibilité ni coordonnées. */
  private async profile(
    candidateUserId: string,
  ): Promise<NonNullable<ReceivedApplicationDetailView["profile"]>> {
    const [profile, experiences, educations, skills, languages, photo] = await Promise.all([
      this.profiles.findByOwner(candidateUserId),
      this.sections.listExperiences(candidateUserId),
      this.sections.listEducations(candidateUserId),
      this.sections.listSkills(candidateUserId),
      this.sections.listLanguages(candidateUserId),
      this.media.find(candidateUserId, "PROFILE_PHOTO"),
    ]);
    if (profile === null) throw notFound();
    return {
      profile: {
        firstName: profile.first_name,
        lastName: profile.last_name,
        headline: profile.headline,
        city: profile.city,
        mobilityRegions: profile.mobility_regions,
        availability: profile.availability,
        availableFrom: profile.available_from,
        workTypes: profile.work_types,
      },
      hasPhoto: photo !== undefined,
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
      skills: skills.map((item) => item.skill),
      languages: languages.map((item) => ({ language: item.language, level: item.level })),
    };
  }

  /** Candidature de l'entreprise, non retirée (fichiers et photo ne sont plus accessibles après un retrait). */
  private async readable(
    recruiter: RecruiterIdentity,
    applicationId: string,
  ): Promise<ReceivedApplicationRow> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const row = await this.applications.find(companyId, applicationId);
    if (row === undefined || row.status === "WITHDRAWN") throw notFound();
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
