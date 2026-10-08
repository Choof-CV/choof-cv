import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { type CandidateIdentity, ownedByCandidate } from "../auth/candidate-ownership.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import {
  type ApplicationRow,
  CandidateApplicationsRepository,
} from "./candidate-applications.repository.js";
import {
  CandidateJobsRepository,
  type JobDetailRow,
  type JobSummaryRow,
} from "./candidate-jobs.repository.js";
import {
  type ApplicationDetailView,
  type ApplicationInput,
  type ApplicationView,
  canWithdraw,
  type FavoriteView,
  type JobDetail,
  type JobSearchQuery,
  type JobSummary,
  type PageQuery,
} from "./candidate-jobs.schemas.js";
import { toPage } from "./pagination.js";

const ownerOf = (row: { user_id: string }) => row.user_id;
type Page<T> = { items: T[]; nextCursor: string | null };

/** Date d'une ligne SQL (`Date`) ou d'un objet JSON construit par PostgreSQL (chaîne ISO). */
function iso(value: Date | string): string;
function iso(value: Date | string | null): string | null;
function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

export function summaryView(row: JobSummaryRow): JobSummary {
  return {
    id: row.id,
    title: row.title,
    company: row.company,
    city: row.city,
    contractType: row.contract_type,
    minExperienceYears: row.min_experience_years,
    remotePossible: row.remote_possible,
    requiresMobility: row.requires_mobility,
    publishedAt: iso(row.published_at),
    closesAt: iso(row.closes_at),
    availability: row.availability,
    isFavorite: row.is_favorite,
    application: row.application,
  };
}

function detailView(row: JobDetailRow): JobDetail {
  return {
    ...summaryView(row),
    description: row.description,
    missions: row.missions,
    occupation: row.occupation,
    sector: row.sector,
    startDate: row.starts_on,
    educationLevel: row.education_level,
    skills: row.skills,
    languages: row.languages,
  };
}

function applicationView(row: ApplicationRow): ApplicationView {
  return {
    id: row.id,
    status: row.status,
    job: summaryView(row.job),
    videoCv: { id: row.video_cv_id, title: row.video_title, durationMs: row.video_duration_ms },
    cv:
      row.cv_filename === null || row.cv_size_bytes === null
        ? null
        : { filename: row.cv_filename, sizeBytes: row.cv_size_bytes },
    canWithdraw: canWithdraw(row.status),
    statusChangedAt: iso(row.status_changed_at),
    withdrawnAt: iso(row.withdrawn_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function problem(status: HttpStatus, code: ErrorCode, errors: ValidationIssue[]): ProblemException {
  return new ProblemException(status, code, { errors });
}
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const profileRequired = () =>
  problem(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [{ path: "profile", code: "required" }]);
const jobUnavailable = () =>
  problem(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [
    { path: "jobOfferId", code: "job_unavailable" },
  ]);

/**
 * Recherche d'emploi, favoris et candidatures du candidat connecté (CDC §6.4). Propriétaire : TOUJOURS
 * `candidate.userId` (session) ; aucun identifiant de candidat n'est lu dans la requête.
 */
@Injectable()
export class CandidateJobsService {
  constructor(
    @Inject(CandidateJobsRepository) private readonly jobs: CandidateJobsRepository,
    @Inject(CandidateApplicationsRepository)
    private readonly applications: CandidateApplicationsRepository,
  ) {}

  // Offres.

  async search(candidate: CandidateIdentity, query: JobSearchQuery): Promise<Page<JobSummary>> {
    return toPage(await this.jobs.search(candidate.userId, query), query.limit, summaryView);
  }

  async detail(candidate: CandidateIdentity, jobId: string): Promise<JobDetail> {
    const row = await this.jobs.detail(candidate.userId, jobId);
    if (row === undefined) throw notFound();
    return detailView(row);
  }

  // Favoris.

  async favorites(candidate: CandidateIdentity, page: PageQuery): Promise<Page<FavoriteView>> {
    const rows = await this.jobs.favorites(candidate.userId, page);
    return toPage(rows, page.limit, (row) => ({
      job: summaryView(ownedByCandidate(row, candidate, ownerOf)),
      favoritedAt: iso(row.favorited_at),
    }));
  }

  /**
   * Enregistre une offre disponible. Idempotent : un favori existant est rendu tel quel (`created: false`),
   * même si l'offre n'est plus disponible depuis.
   */
  async addFavorite(
    candidate: CandidateIdentity,
    jobId: string,
  ): Promise<{ created: boolean; favorite: { jobOfferId: string; createdAt: string } }> {
    return this.jobs.transaction(async (db) => {
      const job = await this.jobs.jobState(db, jobId, true);
      if (job === undefined) throw notFound();
      if (!(await this.jobs.profileExists(db, candidate.userId, true))) throw profileRequired();
      const existing = await this.jobs.findFavorite(db, candidate.userId, jobId);
      if (existing !== undefined) {
        ownedByCandidate(existing, candidate, ownerOf);
        return {
          created: false,
          favorite: { jobOfferId: jobId, createdAt: iso(existing.created_at) },
        };
      }
      if (!job.open) throw jobUnavailable();
      const added = await this.jobs.addFavorite(db, candidate.userId, jobId);
      const createdAt = added?.created_at ?? new Date();
      return {
        created: added !== undefined,
        favorite: { jobOfferId: jobId, createdAt: iso(createdAt) },
      };
    });
  }

  /** Retire un favori du candidat connecté ; sans effet s'il n'existe pas (idempotent). */
  async removeFavorite(candidate: CandidateIdentity, jobId: string): Promise<void> {
    await this.jobs.removeFavorite(candidate.userId, jobId);
  }

  // Candidatures.

  async listApplications(
    candidate: CandidateIdentity,
    page: PageQuery,
  ): Promise<Page<ApplicationView>> {
    const rows = await this.applications.list(candidate.userId, page);
    return toPage(rows, page.limit, (row) =>
      applicationView(ownedByCandidate(row, candidate, ownerOf)),
    );
  }

  async getApplication(candidate: CandidateIdentity, id: string): Promise<ApplicationDetailView> {
    const row = ownedByCandidate(
      await this.applications.find(candidate.userId, id),
      candidate,
      ownerOf,
    );
    const history = await this.applications.history(candidate.userId, id);
    return {
      ...applicationView(row),
      history: history.map((entry) => ({
        from: entry.from_status,
        to: entry.to_status,
        at: iso(entry.changed_at),
      })),
    };
  }

  /**
   * Candidature (§6.4) : profil du candidat, CV vidéo choisi (le sien, publié) et, s'il le demande, son CV PDF.
   * Tout est vérifié et figé dans une transaction : l'offre, le profil et les médias sont verrouillés en
   * lecture, pour qu'aucun ne change ni ne disparaisse avant l'enregistrement.
   */
  async apply(
    candidate: CandidateIdentity,
    input: ApplicationInput,
  ): Promise<ApplicationDetailView> {
    const id = await this.jobs.transaction(async (db) => {
      if (!(await this.jobs.profileExists(db, candidate.userId, true))) throw profileRequired();
      const job = await this.jobs.jobState(db, input.jobOfferId, true);
      if (job === undefined) {
        throw problem(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, [
          { path: "jobOfferId", code: "not_found" },
        ]);
      }
      const existing = await this.applications.existing(db, candidate.userId, input.jobOfferId);
      if (existing !== undefined) throw alreadyApplied(existing.status);
      if (!job.open) throw jobUnavailable();

      // Médias : uniquement ceux du candidat connecté (un identifiant d'un autre candidat est « introuvable »).
      const video = await this.applications.lockVideoCv(db, candidate.userId, input.videoCvId);
      if (video === undefined) {
        throw problem(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, [
          { path: "videoCvId", code: "not_found" },
        ]);
      }
      if (video.status !== "PUBLISHED" || video.title === null) {
        throw problem(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [
          { path: "videoCvId", code: "not_published" },
        ]);
      }
      const cv = input.attachCv ? await this.applications.lockCv(db, candidate.userId) : null;
      if (cv === undefined) {
        throw problem(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [
          { path: "attachCv", code: "cv_missing" },
        ]);
      }
      // Invitation à postuler de l'entreprise (Lot 3.I) : rattachée à la candidature, et acceptée.
      const invitationId = await this.applications.claimApplyInvitation(
        db,
        candidate.userId,
        input.jobOfferId,
      );
      try {
        return await this.applications.insert(
          db,
          candidate.userId,
          input.jobOfferId,
          input.videoCvId,
          { ...video, title: video.title },
          cv,
          invitationId,
        );
      } catch (error) {
        // Deux envois simultanés : la contrainte d'unicité (candidat, offre) tranche.
        if (isUniqueViolation(error, "applications_candidate_job_key"))
          throw alreadyApplied("SENT");
        throw error;
      }
    });
    return this.getApplication(candidate, id);
  }

  /** Retrait par le candidat, tant qu'aucune décision finale n'est prise ; idempotent si déjà retirée. */
  async withdraw(candidate: CandidateIdentity, id: string): Promise<ApplicationDetailView> {
    await this.jobs.transaction(async (db) => {
      const locked = ownedByCandidate(
        await this.applications.lock(db, candidate.userId, id),
        candidate,
        ownerOf,
      );
      if (locked.status === "WITHDRAWN") return;
      if (!canWithdraw(locked.status)) {
        throw problem(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [
          { path: "status", code: "not_withdrawable" },
        ]);
      }
      await this.applications.withdraw(db, candidate.userId, id);
    });
    return this.getApplication(candidate, id);
  }
}

function alreadyApplied(status: string): ProblemException {
  return problem(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [
    { path: "jobOfferId", code: status === "WITHDRAWN" ? "withdrawn" : "already_applied" },
  ]);
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505" &&
    (error as { constraint?: unknown }).constraint === constraint
  );
}
