import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { type CandidateIdentity, ownedByCandidate } from "../auth/candidate-ownership.js";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { summaryView } from "../candidate-jobs/candidate-jobs.service.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CompanyService } from "../recruiter/company.service.js";
import { RecruiterDiscoveryRepository } from "../recruiter/recruiter-discovery.repository.js";
import {
  interviewRoom,
  LIVE_PROVIDER,
  type LiveProvider,
} from "../speed-meetings/live-provider.js";
import type { LiveView } from "../speed-meetings/speed-meetings.schemas.js";
import {
  type CandidateInvitationRow,
  InvitationsRepository,
  type LiveTarget,
  type RecruiterInvitationRow,
} from "./invitations.repository.js";
import {
  type ApplyInvitationInput,
  canCancel,
  candidateActions,
  type CandidateInvitationsQuery,
  type CandidateInvitationView,
  CLOSED_APPLICATION_STATUSES,
  type InfoRequestInput,
  type InterviewInvitationInput,
  type InterviewMode,
  interviewScheduleIssue,
  type InvitationKind,
  type RecruiterInvitationsQuery,
  type RecruiterInvitationView,
} from "./invitations.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };

const iso = (value: Date | null) => (value === null ? null : value.toISOString());
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const issue = (status: HttpStatus, code: ErrorCode, path: string, errorCode: string) =>
  new ProblemException(status, code, { errors: [{ path, code: errorCode }] });
const conflict = (path: string, code: string) =>
  issue(HttpStatus.CONFLICT, ErrorCode.CONFLICT, path, code);
const invalid = (path: string, code: string) =>
  issue(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, path, code);
const alreadyInvited = (path: string) => conflict(path, "already_invited");

function interview(row: CandidateInvitationRow | RecruiterInvitationRow) {
  return row.interview_mode === null || row.interview_at === null
    ? null
    : {
        mode: row.interview_mode,
        scheduledAt: row.interview_at.toISOString(),
        details: row.interview_details,
      };
}

function dates(row: CandidateInvitationRow | RecruiterInvitationRow) {
  return {
    createdAt: row.created_at.toISOString(),
    respondedAt: iso(row.responded_at),
    cancelledAt: iso(row.cancelled_at),
    expiredAt: iso(row.expired_at),
  };
}

function candidateView(row: CandidateInvitationRow): CandidateInvitationView {
  const job = summaryView(row.job);
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    job,
    applicationId: row.application_id,
    message: row.message,
    interview: interview(row),
    answer: row.answer,
    ...candidateActions(row.kind, row.status),
    canApply:
      row.kind === "APPLY" &&
      row.status === "ACCEPTED" &&
      job.application === null &&
      job.availability === "OPEN",
    ...dates(row),
  };
}

function recruiterView(row: RecruiterInvitationRow): RecruiterInvitationView {
  const withdrawn = row.application_status === "WITHDRAWN";
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    job: { id: row.job_id, title: row.job_title },
    applicationId: row.application_id,
    applicationStatus: row.application_status,
    candidate: row.candidate_visible
      ? {
          firstName: row.first_name,
          lastName: row.last_name,
          headline: row.headline,
          videoCvId: row.video_cv_id,
        }
      : null,
    message: row.message,
    interview: interview(row),
    // Candidature retirée : plus aucune information du candidat (règle conservatrice O-041).
    answer: withdrawn ? null : row.answer,
    canCancel: canCancel(row.status),
    ...dates(row),
  };
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505" &&
    (error as { constraint?: unknown }).constraint === constraint
  );
}

/**
 * Invitations du recruteur vers le candidat (Lot 3.I, CDC §7.2 « inviter à postuler », §7.4 « invitation à un
 * entretien ou demande d'information »). Propriétaires TOUJOURS issus de la session : l'entreprise du recruteur
 * connecté (`company_members`) ou le candidat connecté ; aucun identifiant de compte n'est lu dans la requête.
 * Notifications et messages système : déclencheurs de la base (Lot 3.J) ; blocage : aucune invitation.
 */

/** Fenêtre de l'entretien vidéo privé autour de l'heure prévue. */
export const LIVE_INTERVIEW_EARLY_MS = 15 * 60 * 1000;
export const LIVE_INTERVIEW_LATE_MS = 2 * 60 * 60 * 1000;

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(InvitationsRepository) private readonly invitations: InvitationsRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
    @Inject(RecruiterDiscoveryRepository) private readonly discovery: RecruiterDiscoveryRepository,
    @Inject(LIVE_PROVIDER) private readonly live: LiveProvider,
  ) {}

  // Entretien vidéo privé (§9.3, D-064).

  /** Salle de l'entretien vidéo, côté entreprise. */
  async liveForCompany(recruiter: RecruiterIdentity, id: string): Promise<LiveView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const target = await this.invitations.liveTarget(id, { companyId });
    return this.liveRoom(target, `company_${recruiter.userId}`);
  }

  /** Salle de l'entretien vidéo, côté candidat. */
  async liveForCandidate(candidate: CandidateIdentity, id: string): Promise<LiveView> {
    const target = await this.invitations.liveTarget(id, { candidateUserId: candidate.userId });
    return this.liveRoom(target, `candidate_${candidate.userId}`);
  }

  /**
   * Ouverte aux deux participants d'une invitation à un entretien vidéo **acceptée**, de 15 minutes avant l'heure
   * prévue à 2 heures après ; jeton valable jusqu'à la fin de cette fenêtre (2 h au plus).
   */
  private async liveRoom(target: LiveTarget | undefined, identity: string): Promise<LiveView> {
    if (target === undefined) throw notFound();
    if (
      target.kind !== "INTERVIEW" ||
      target.interview_mode !== "VIDEO" ||
      target.interview_at === null
    ) {
      throw conflict("interview", "not_video");
    }
    if (target.status !== "ACCEPTED") throw conflict("status", "not_accepted");
    const now = Date.now();
    const opensAt = target.interview_at.getTime() - LIVE_INTERVIEW_EARLY_MS;
    const closesAt = target.interview_at.getTime() + LIVE_INTERVIEW_LATE_MS;
    if (now < opensAt || now > closesAt) throw conflict("interview", "not_open");
    const room = this.live.available
      ? await this.live.join(
          interviewRoom(target.id),
          identity,
          Math.floor((closesAt - now) / 1000),
        )
      : null;
    return { available: this.live.available, provider: this.live.name, room };
  }

  // Entreprise : envoi.

  /**
   * Invitation à postuler, depuis le fil ou le profil d'un candidat (désigné par son CV vidéo publié) : candidat
   * visible par l'entreprise (même règle que le fil, Lot 3.H), offre ouverte de l'entreprise, aucune candidature ni
   * invitation à postuler en cours pour cette offre.
   */
  async inviteToApply(
    recruiter: RecruiterIdentity,
    input: ApplyInvitationInput,
  ): Promise<RecruiterInvitationView> {
    const { companyId, id } = await this.invitations.transaction(async (db) => {
      const companyId = await this.begin(db, recruiter);
      const candidate = await this.discovery.find(companyId, recruiter.userId, input.videoCvId, db);
      if (candidate === undefined) throw invalid("videoCvId", "not_found");
      const job = await this.invitations.lockCompanyJob(db, companyId, input.jobOfferId);
      if (job === undefined) throw invalid("jobOfferId", "not_found");
      if (!job.open) throw conflict("jobOfferId", "job_unavailable");
      const candidateUserId = candidate.candidate_user_id;
      if (await this.invitations.hasApplication(db, candidateUserId, input.jobOfferId)) {
        throw conflict("jobOfferId", "already_applied");
      }
      if (await this.invitations.hasOpenApplyInvitation(db, candidateUserId, input.jobOfferId)) {
        throw alreadyInvited("jobOfferId");
      }
      await this.checkDailyLimit(db, recruiter);
      const id = await this.insert(db, "invitations_apply_open_key", "jobOfferId", {
        kind: "APPLY",
        companyId,
        recruiterUserId: recruiter.userId,
        candidateUserId,
        jobOfferId: input.jobOfferId,
        applicationId: null,
        message: input.message ?? null,
        interview: null,
      });
      return { companyId, id };
    });
    return this.companyView(companyId, id);
  }

  /** Invitation à un entretien (présentiel ou téléphone) sur une candidature reçue par l'entreprise. */
  async inviteToInterview(
    recruiter: RecruiterIdentity,
    applicationId: string,
    input: InterviewInvitationInput,
  ): Promise<RecruiterInvitationView> {
    const problem = interviewScheduleIssue(new Date(input.scheduledAt), new Date());
    if (problem !== null) throw invalid("scheduledAt", problem);
    return this.onApplication(recruiter, applicationId, "INTERVIEW", {
      message: input.message ?? null,
      interview: { mode: input.mode, at: input.scheduledAt, details: input.details ?? null },
    });
  }

  /** Demande d'information (une question) sur une candidature reçue par l'entreprise. */
  async requestInfo(
    recruiter: RecruiterIdentity,
    applicationId: string,
    input: InfoRequestInput,
  ): Promise<RecruiterInvitationView> {
    return this.onApplication(recruiter, applicationId, "INFO_REQUEST", {
      message: input.question,
      interview: null,
    });
  }

  // Entreprise : suivi.

  async listForCompany(
    recruiter: RecruiterIdentity,
    query: RecruiterInvitationsQuery,
  ): Promise<Page<RecruiterInvitationView>> {
    const companyId = await this.company.requireCompanyId(recruiter);
    await this.invitations.expire({ companyId });
    return toPage(
      await this.invitations.listForCompany(companyId, query),
      query.limit,
      recruiterView,
    );
  }

  async getForCompany(recruiter: RecruiterIdentity, id: string): Promise<RecruiterInvitationView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    await this.invitations.expire({ companyId });
    return this.companyView(companyId, id);
  }

  /** Annulation d'une invitation en attente ; idempotente si déjà annulée. */
  async cancel(recruiter: RecruiterIdentity, id: string): Promise<RecruiterInvitationView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    await this.invitations.transaction(async (db) => {
      await this.invitations.expire({ companyId }, db);
      const locked = await this.invitations.lockForCompany(db, companyId, id);
      if (locked === undefined) throw notFound();
      if (locked.status === "CANCELLED") return;
      if (!canCancel(locked.status)) throw conflict("status", "not_pending");
      await this.invitations.setStatus(db, id, "CANCELLED");
    });
    return this.companyView(companyId, id);
  }

  // Candidat.

  async listForCandidate(
    candidate: CandidateIdentity,
    query: CandidateInvitationsQuery,
  ): Promise<Page<CandidateInvitationView>> {
    await this.invitations.expire({ candidateUserId: candidate.userId });
    const rows = await this.invitations.listForCandidate(candidate.userId, query);
    return toPage(rows, query.limit, (row) =>
      candidateView(ownedByCandidate(row, candidate, (item) => item.candidate_user_id)),
    );
  }

  async getForCandidate(
    candidate: CandidateIdentity,
    id: string,
  ): Promise<CandidateInvitationView> {
    await this.invitations.expire({ candidateUserId: candidate.userId });
    return this.candidateViewOf(candidate, id);
  }

  /** Accepte une invitation à postuler ou à un entretien ; idempotent si déjà acceptée. */
  async accept(candidate: CandidateIdentity, id: string): Promise<CandidateInvitationView> {
    return this.respond(candidate, id, "ACCEPTED");
  }

  /** Refuse une invitation à postuler ou à un entretien ; idempotent si déjà refusée. */
  async decline(candidate: CandidateIdentity, id: string): Promise<CandidateInvitationView> {
    return this.respond(candidate, id, "DECLINED");
  }

  /** Réponse unique à une demande d'information (pas de conversation : une seule réponse). */
  async answer(
    candidate: CandidateIdentity,
    id: string,
    answer: string,
  ): Promise<CandidateInvitationView> {
    await this.invitations.transaction(async (db) => {
      await this.invitations.expire({ candidateUserId: candidate.userId }, db);
      const locked = await this.invitations.lockForCandidate(db, candidate.userId, id);
      if (locked === undefined) throw notFound();
      if (locked.kind !== "INFO_REQUEST") throw conflict("kind", "not_applicable");
      if (locked.status === "ACCEPTED") throw conflict("status", "already_answered");
      if (locked.status !== "PENDING") throw conflict("status", "not_pending");
      await this.invitations.setStatus(db, id, "ACCEPTED", answer);
    });
    return this.candidateViewOf(candidate, id);
  }

  // Outils.

  private async respond(
    candidate: CandidateIdentity,
    id: string,
    status: "ACCEPTED" | "DECLINED",
  ): Promise<CandidateInvitationView> {
    await this.invitations.transaction(async (db) => {
      await this.invitations.expire({ candidateUserId: candidate.userId }, db);
      const locked = await this.invitations.lockForCandidate(db, candidate.userId, id);
      if (locked === undefined) throw notFound();
      if (locked.kind === "INFO_REQUEST") throw conflict("kind", "not_applicable");
      if (locked.status === status) return;
      if (locked.status !== "PENDING") throw conflict("status", "not_pending");
      await this.invitations.setStatus(db, id, status);
    });
    return this.candidateViewOf(candidate, id);
  }

  /**
   * Début d'un envoi : entreprise du recruteur (ligne de membre verrouillée : les envois d'un même recruteur sont
   * sérialisés, la limite quotidienne est exacte) et expiration des invitations sans objet.
   */
  private async begin(db: pg.PoolClient, recruiter: RecruiterIdentity): Promise<string> {
    // Entreprise refusée ou restreinte par l'administration (Lot 3.K) : aucune invitation (403).
    const companyId = await this.company.requireActiveCompanyId(recruiter, db, true);
    await this.invitations.expire({ companyId }, db);
    return companyId;
  }

  private async onApplication(
    recruiter: RecruiterIdentity,
    applicationId: string,
    kind: Exclude<InvitationKind, "APPLY">,
    content: {
      message: string | null;
      interview: { mode: InterviewMode; at: string; details: string | null } | null;
    },
  ): Promise<RecruiterInvitationView> {
    const { companyId, id } = await this.invitations.transaction(async (db) => {
      const companyId = await this.begin(db, recruiter);
      const application = await this.invitations.lockCompanyApplication(
        db,
        companyId,
        applicationId,
      );
      if (application === undefined) throw notFound();
      if (CLOSED_APPLICATION_STATUSES.includes(application.status)) {
        throw conflict("application", "application_closed");
      }
      // Blocage (Lot 3.J) : plus aucune invitation entre ce candidat et cette entreprise.
      if (await this.invitations.isBlocked(db, application.user_id, companyId)) {
        throw conflict("application", "blocked");
      }
      if (await this.invitations.hasPendingForApplication(db, applicationId, kind)) {
        throw alreadyInvited("application");
      }
      await this.checkDailyLimit(db, recruiter);
      const id = await this.insert(db, "invitations_application_pending_key", "application", {
        kind,
        companyId,
        recruiterUserId: recruiter.userId,
        candidateUserId: application.user_id,
        jobOfferId: application.job_offer_id,
        applicationId,
        ...content,
      });
      return { companyId, id };
    });
    return this.companyView(companyId, id);
  }

  /** Limite anti-spam (O-046, valeur provisoire) : 429 au-delà, avec le délai avant une place libre. */
  private async checkDailyLimit(db: pg.PoolClient, recruiter: RecruiterIdentity): Promise<void> {
    const usage = await this.invitations.dailyUsage(db, recruiter.userId);
    if (usage.limit !== null && usage.used >= usage.limit) {
      throw new ProblemException(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.TOO_MANY_REQUESTS, {
        retryAfterSeconds: usage.retryAfterSeconds,
        errors: [{ path: "", code: "daily_invitation_limit" }],
      });
    }
  }

  /** Insertion ; deux envois simultanés : l'index unique tranche (`already_invited`). */
  private async insert(
    db: pg.PoolClient,
    constraint: string,
    path: string,
    invitation: Parameters<InvitationsRepository["insert"]>[1],
  ): Promise<string> {
    try {
      return await this.invitations.insert(db, invitation);
    } catch (error) {
      if (isUniqueViolation(error, constraint)) throw alreadyInvited(path);
      throw error;
    }
  }

  private async companyView(companyId: string, id: string): Promise<RecruiterInvitationView> {
    const row = await this.invitations.findForCompany(companyId, id);
    if (row === undefined) throw notFound();
    return recruiterView(row);
  }

  private async candidateViewOf(
    candidate: CandidateIdentity,
    id: string,
  ): Promise<CandidateInvitationView> {
    const row = await this.invitations.findForCandidate(candidate.userId, id);
    return candidateView(ownedByCandidate(row, candidate, (item) => item.candidate_user_id));
  }
}
