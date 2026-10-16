import { redactText } from "../common/errors/redaction.js";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import type { AuthenticatedSession } from "../auth/auth.service.js";
import type { StaffRole } from "../auth/auth.constants.js";
import { parseRange } from "../candidate-profile/candidate-video.service.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import {
  AdminRepository,
  type CompanyRow,
  type DecisionRow,
  type ReportRow,
  type UserRow,
  type VideoRow,
} from "./admin.repository.js";
import type {
  AdminCompanyDetailView,
  AdminCompanyView,
  AdminReportDetailView,
  AdminReportView,
  AdminUserDetailView,
  AdminUserView,
  AdminVideoDetailView,
  AdminVideoView,
  CompaniesQuery,
  DecisionView,
  ReportsQuery,
  UsersQuery,
  VideosQuery,
} from "./admin.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };

/** Compte d'administration auteur de la décision : TOUJOURS celui de la session. */
export interface Staff {
  userId: string;
  role: StaffRole;
}

export function staffOf(session: AuthenticatedSession): Staff {
  const role = session.user.role;
  if (role !== "ADMIN" && role !== "MODERATOR") {
    throw new ProblemException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN);
  }
  return { userId: session.user.id, role };
}

const iso = (value: Date | null) => (value === null ? null : value.toISOString());
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const conflict = (path: string, code: string) =>
  new ProblemException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, { errors: [{ path, code }] });

const decisionView = (row: DecisionRow): DecisionView => ({
  id: row.id,
  decision: row.decision,
  reason: row.reason,
  moderatorRole: row.moderator_role,
  moderatorId: row.moderator_user_id,
  createdAt: row.created_at.toISOString(),
});

function userView(row: UserRow): AdminUserView {
  return {
    id: row.id,
    role: row.role,
    status: row.status,
    email: row.email,
    phone: row.phone,
    name: row.name,
    company:
      row.company_id === null || row.company_name === null
        ? null
        : { id: row.company_id, name: row.company_name },
    suspendedAt: iso(row.suspended_at),
    suspensionReason: row.suspension_reason,
    verifiedAt: iso(row.verified_at),
    createdAt: row.created_at.toISOString(),
  };
}

function companyView(row: CompanyRow): AdminCompanyView {
  return {
    id: row.id,
    name: row.name,
    verificationStatus: row.verification_status,
    verificationReason: row.verification_reason,
    verifiedAt: iso(row.verified_at),
    decidedAt: iso(row.verification_decided_at),
    sector: row.sector,
    city: row.city,
    sizeRange: row.size_range,
    description: row.description,
    websiteUrl: row.website_url,
    socialUrls: row.social_urls,
    representative: row.representative,
    offers: { published: row.published_offers, total: row.total_offers },
    createdAt: row.created_at.toISOString(),
  };
}

function reportView(row: ReportRow): AdminReportView {
  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    category: row.category,
    urgency: row.urgency,
    status: row.status,
    description: row.description,
    reporter:
      row.reporter_user_id === null
        ? null
        : { id: row.reporter_user_id, role: row.reporter_role, email: row.reporter_email },
    decision: row.decision,
    decisionReason: row.decision_reason,
    handledAt: iso(row.handled_at),
    createdAt: row.created_at.toISOString(),
  };
}

/** Comptes concernés d'après la preuve figée (conversation, message ou CV vidéo signalé). */
function concernedBy(row: ReportRow): AdminReportDetailView["concerned"] {
  const evidence = row.evidence;
  const conversation = (evidence["conversation"] ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  return {
    candidateUserId: text(evidence["candidateUserId"]) ?? text(conversation["candidateUserId"]),
    companyId: text(evidence["companyId"]) ?? text(conversation["companyId"]),
    videoCvId: row.target_type === "VIDEO_CV" ? row.target_id : null,
  };
}

function videoView(row: VideoRow): AdminVideoView {
  return {
    id: row.id,
    status: row.status,
    title: row.title,
    candidate: { userId: row.user_id, firstName: row.first_name, lastName: row.last_name },
    durationMs: row.duration_ms,
    mimeType: row.video_mime,
    publishedAt: iso(row.published_at),
    reviewedAt: iso(row.reviewed_at),
    pendingReview: row.pending_review,
    openReports: row.open_reports,
    refusalReason: row.refusal_reason,
    moderationReason: row.moderation_reason,
    publicListing: {
      enabled: row.public_listing,
      blockedReason: row.public_listing_blocked_reason,
    },
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Administration et modération (Lot 3.K, CDC §10, §11). Auteur de chaque décision : le compte d'administration de
 * la session ; chaque décision est inscrite au journal (`moderation_decisions`) dans la même transaction que son
 * effet, et notifiée à la personne concernée quand elle peut la recevoir (entreprise, candidat, auteur d'un
 * signalement ; un compte suspendu n'a plus d'accès : e-mail ou SMS, §9.2, hors lot).
 */
@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @Inject(AdminRepository) private readonly repository: AdminRepository,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
  ) {}

  // Comptes (§10 « rechercher, vérifier, suspendre, réactiver et consulter l'historique »).

  async users(query: UsersQuery): Promise<Page<AdminUserView>> {
    return toPage(await this.repository.users(query), query.limit, userView);
  }

  async user(id: string): Promise<AdminUserDetailView> {
    const row = await this.repository.user(id);
    if (row === undefined) throw notFound();
    const [activity, history] = await Promise.all([
      this.repository.userActivity(id, row.company_id),
      this.repository.history("USER", id),
    ]);
    return {
      ...userView(row),
      activity: {
        applications: activity.applications,
        videoCvs: activity.video_cvs,
        reportsFiled: activity.reports_filed,
        reportsReceived: activity.reports_received,
      },
      history: history.map(decisionView),
    };
  }

  /** Suspension (motif obligatoire) : sessions révoquées, connexion refusée, absent du fil des recruteurs. */
  async suspend(staff: Staff, id: string, reason: string): Promise<AdminUserDetailView> {
    if (id === staff.userId) throw conflict("id", "self");
    await this.repository.transaction(async (db) => {
      const user = await this.repository.lockUser(db, id);
      if (user === undefined) throw notFound();
      if (user.role === "ADMIN") throw conflict("id", "admin_account");
      if (user.status !== "ACTIVE") throw conflict("status", "invalid_status");
      await this.repository.suspend(db, id, reason);
      await this.repository.record(db, {
        objectType: "USER",
        objectId: id,
        decision: "SUSPEND",
        reason,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
    });
    return this.user(id);
  }

  async reinstate(staff: Staff, id: string, reason: string | null): Promise<AdminUserDetailView> {
    await this.repository.transaction(async (db) => {
      const user = await this.repository.lockUser(db, id);
      if (user === undefined) throw notFound();
      if (user.status !== "SUSPENDED") throw conflict("status", "invalid_status");
      await this.repository.reinstate(db, id);
      await this.repository.record(db, {
        objectType: "USER",
        objectId: id,
        decision: "REINSTATE",
        reason,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
    });
    return this.user(id);
  }

  // Entreprises (§7.1, §10 « vérification, validation, restrictions »).

  async companies(query: CompaniesQuery): Promise<Page<AdminCompanyView>> {
    return toPage(await this.repository.companies(query), query.limit, companyView);
  }

  async company(id: string): Promise<AdminCompanyDetailView> {
    const row = await this.repository.company(id);
    if (row === undefined) throw notFound();
    return {
      ...companyView(row),
      history: (await this.repository.history("COMPANY", id)).map(decisionView),
    };
  }

  /**
   * Décision de vérification : vérifiée (publication sans plafond), refusée ou restreinte (motif obligatoire,
   * actions sortantes bloquées par l'API, offres publiées mises en pause). Entreprise notifiée.
   */
  async decideCompany(
    staff: Staff,
    id: string,
    status: "VERIFIED" | "REJECTED" | "RESTRICTED",
    reason: string | null,
  ): Promise<AdminCompanyDetailView> {
    await this.repository.transaction(async (db) => {
      if (!(await this.repository.lockCompany(db, id))) throw notFound();
      await this.repository.setVerification(db, id, status, reason);
      if (status !== "VERIFIED") await this.repository.pauseOpenOffers(db, id);
      await this.repository.record(db, {
        objectType: "COMPANY",
        objectId: id,
        decision: status === "VERIFIED" ? "VERIFY" : status === "REJECTED" ? "REJECT" : "RESTRICT",
        reason,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
      await this.repository.notifyCompany(db, id, status);
    });
    return this.company(id);
  }

  // Signalements (§10 « catégorie, urgence, pièces, traitement, décision et notification »).

  async reports(query: ReportsQuery): Promise<Page<AdminReportView>> {
    return toPage(await this.repository.reports(query), query.limit, reportView);
  }

  async report(id: string): Promise<AdminReportDetailView> {
    const row = await this.repository.report(id);
    if (row === undefined) throw notFound();
    return {
      ...reportView(row),
      evidence: row.evidence,
      concerned: concernedBy(row),
      history: (await this.repository.history("REPORT", id)).map(decisionView),
    };
  }

  /** Prise en charge : OPEN → IN_REVIEW (idempotent si déjà en cours). */
  async reviewReport(staff: Staff, id: string): Promise<AdminReportDetailView> {
    await this.repository.transaction(async (db) => {
      const report = await this.repository.lockReport(db, id);
      if (report === undefined) throw notFound();
      if (report.status === "IN_REVIEW") return;
      if (report.status !== "OPEN") throw conflict("status", "already_handled");
      await this.repository.setReportInReview(db, id);
      await this.repository.record(db, {
        objectType: "REPORT",
        objectId: id,
        decision: "REVIEW",
        reason: null,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
    });
    return this.report(id);
  }

  /** Traitement : résolu (mesure prise ou non) ou classé ; motif obligatoire ; auteur du signalement notifié. */
  async closeReport(
    staff: Staff,
    id: string,
    closing: {
      status: "RESOLVED" | "DISMISSED";
      decision: "ACTION_TAKEN" | "NO_ACTION";
      reason: string;
    },
  ): Promise<AdminReportDetailView> {
    await this.repository.transaction(async (db) => {
      const report = await this.repository.lockReport(db, id);
      if (report === undefined) throw notFound();
      if (report.status === "RESOLVED" || report.status === "DISMISSED") {
        throw conflict("status", "already_handled");
      }
      await this.repository.closeReport(db, id, { ...closing, by: staff.userId });
      await this.repository.record(db, {
        objectType: "REPORT",
        objectId: id,
        decision: closing.status === "RESOLVED" ? "RESOLVE" : "DISMISS",
        reason: closing.reason,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
      if (report.reporter_user_id !== null) {
        await this.repository.notifyReporter(db, id, report.reporter_user_id, closing.status);
      }
    });
    return this.report(id);
  }

  // CV vidéo (§10 « file de modération, motif de refus, retrait et journal » ; après publication, A7).

  async videos(query: VideosQuery): Promise<Page<AdminVideoView>> {
    return toPage(await this.repository.videos(query), query.limit, videoView);
  }

  async video(id: string): Promise<AdminVideoDetailView> {
    const row = await this.repository.video(id);
    if (row === undefined) throw notFound();
    const [reports, history] = await Promise.all([
      this.repository.reportsOn("VIDEO_CV", id),
      this.repository.history("VIDEO_CV", id),
    ]);
    return {
      ...videoView(row),
      subtitles: row.subtitles,
      reports: reports.map(reportView),
      history: history.map(decisionView),
    };
  }

  /** Validation d'une vidéo publiée : sort de la file (jusqu'à une nouvelle publication). */
  async approveVideo(
    staff: Staff,
    id: string,
    reason: string | null,
  ): Promise<AdminVideoDetailView> {
    await this.repository.transaction(async (db) => {
      const video = await this.repository.lockVideo(db, id);
      if (video === undefined) throw notFound();
      if (video.status !== "PUBLISHED") throw conflict("status", "invalid_status");
      await this.repository.approveVideo(db, id);
      await this.repository.record(db, {
        objectType: "VIDEO_CV",
        objectId: id,
        decision: "APPROVE",
        reason,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
    });
    return this.video(id);
  }

  /**
   * Refus d'une vidéo publiée : retirée du fil (statut REFUSED, motif MODERATION), JAMAIS supprimée ; le candidat
   * est notifié et voit le motif ; il peut la remplacer.
   */
  async refuseVideo(staff: Staff, id: string, reason: string): Promise<AdminVideoDetailView> {
    await this.repository.transaction(async (db) => {
      const video = await this.repository.lockVideo(db, id);
      if (video === undefined) throw notFound();
      if (video.status !== "PUBLISHED") throw conflict("status", "invalid_status");
      await this.repository.refuseVideo(db, id, reason);
      await this.repository.record(db, {
        objectType: "VIDEO_CV",
        objectId: id,
        decision: "REMOVE",
        reason,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
      await this.repository.notifyCandidate(db, id, video.user_id);
    });
    return this.video(id);
  }

  /**
   * Retrait du fil public visible sans compte (motif obligatoire, journalisé, candidat notifié) : la vidéo reste
   * publiée pour les recruteurs ; le candidat ne peut plus la partager publiquement tant que le retrait dure.
   */
  async removeFromPublicFeed(
    staff: Staff,
    id: string,
    reason: string,
  ): Promise<AdminVideoDetailView> {
    await this.repository.transaction(async (db) => {
      const video = await this.repository.lockVideo(db, id);
      if (video === undefined) throw notFound();
      await this.repository.setPublicListingBlock(db, id, reason);
      await this.repository.record(db, {
        objectType: "VIDEO_CV",
        objectId: id,
        decision: "RESTRICT",
        reason,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
      await this.repository.notifyCandidate(db, id, video.user_id, "PUBLIC_LISTING_REMOVED");
    });
    return this.video(id);
  }

  /** Levée du retrait : le candidat peut de nouveau choisir de partager la vidéo (jamais réactivée d'office). */
  async restorePublicFeed(
    staff: Staff,
    id: string,
    reason: string | null,
  ): Promise<AdminVideoDetailView> {
    await this.repository.transaction(async (db) => {
      const video = await this.repository.lockVideo(db, id);
      if (video === undefined) throw notFound();
      await this.repository.setPublicListingBlock(db, id, null);
      await this.repository.record(db, {
        objectType: "VIDEO_CV",
        objectId: id,
        decision: "REINSTATE",
        reason,
        moderatorUserId: staff.userId,
        moderatorRole: staff.role,
      });
    });
    return this.video(id);
  }

  /** Lecture de la vidéo par la modération : entière ou par plage (Range), quel que soit son statut. */
  async videoContent(
    id: string,
    rangeHeader: string | undefined,
  ): Promise<{
    bytes: Buffer;
    mimeType: string;
    size: number;
    range: { start: number; end: number } | null;
  }> {
    const row = await this.repository.video(id);
    if (row === undefined) throw notFound();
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

  async thumbnail(id: string): Promise<{ bytes: Buffer; mimeType: string }> {
    const row = await this.repository.video(id);
    if (row === undefined) throw notFound();
    const storage = this.requireStorage();
    const bytes = await this.guard(() => storage.get(row.thumbnail_key));
    if (bytes === null) throw notFound();
    return { bytes, mimeType: row.thumbnail_mime };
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
