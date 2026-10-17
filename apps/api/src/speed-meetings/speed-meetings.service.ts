import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import type { CandidateIdentity } from "../auth/candidate-ownership.js";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { computeMatch, MATCHING_ENGINE_VERSION } from "../matching/matching.engine.js";
import { MatchingRepository, weightsOf } from "../matching/matching.repository.js";
import { CompanyService } from "../recruiter/company.service.js";
import { LIVE_PROVIDER, type LiveProvider } from "./live-provider.js";
import {
  type CandidateMeetingRow,
  type LockedMeeting,
  type MeetingRow,
  type RecruiterRegistrationRow,
  SpeedMeetingsRepository,
} from "./speed-meetings.repository.js";
import {
  type AdminSpeedMeetingView,
  encodeRegistrationCursor,
  type RegistrationsQuery,
  type LiveView,
} from "./speed-meetings.schemas.js";
import type {
  CandidateListQuery,
  CandidateSpeedMeetingView,
  RecommendedSpeedMeetingView,
  RecruiterListQuery,
  RecruiterRegistrationView,
  RecruiterSpeedMeetingView,
  SpeedMeetingDecision,
  SpeedMeetingInput,
} from "./speed-meetings.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };

/** Ouverture de la salle d'attente permise au plus tôt 30 minutes avant le début (O-050, provisoire). */
export const OPEN_EARLY_MINUTES = 30;
/** Speed Meetings examinés (les plus proches) puis recommandés (les plus compatibles) au candidat. */
export const RECOMMENDABLE_MEETINGS = 50;
export const RECOMMENDED_MEETINGS = 10;

const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const issue = (status: HttpStatus, code: ErrorCode, errors: ValidationIssue[]) =>
  new ProblemException(status, code, { errors });
const conflict = (path: string, code: string) =>
  issue(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [{ path, code }]);
const forbidden = (path: string, code: string) =>
  issue(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, [{ path, code }]);
const iso = (value: Date | string | null) =>
  value === null ? null : (value instanceof Date ? value : new Date(value)).toISOString();

function schedule(row: MeetingRow) {
  return {
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    interviewMinutes: row.interview_minutes,
    places: row.places,
    placesLeft: Math.max(0, row.places - row.dashboard.confirmed),
  };
}

function common(row: MeetingRow) {
  return {
    id: row.id,
    status: row.status,
    title: row.title,
    description: row.description,
    city: row.city,
    mode: row.mode,
    address: row.address,
    access: row.access,
    urgent: row.urgent,
    ...schedule(row),
    criteria: {
      occupation: row.occupation,
      region: row.region,
      minExperienceYears: row.min_experience_years,
      skills: row.skills,
      availableByEvent: row.available_by_event,
    },
    cancelReason: row.cancel_reason,
  };
}

export function recruiterView(row: MeetingRow): RecruiterSpeedMeetingView {
  return {
    ...common(row),
    jobOffer: row.job_offer,
    visioUrl: row.visio_url,
    alertReach: row.alert_reach,
    alert:
      row.alerted_at === null || row.alerted_count === null
        ? null
        : { sentAt: row.alerted_at.toISOString(), count: row.alerted_count },
    dashboard: row.dashboard,
    removal:
      row.removed_at === null || row.removal_reason === null
        ? null
        : { reason: row.removal_reason, removedAt: row.removed_at.toISOString() },
    publishedAt: iso(row.published_at),
    openedAt: iso(row.opened_at),
    closedAt: iso(row.closed_at),
    cancelledAt: iso(row.cancelled_at),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function registrationView(row: RecruiterRegistrationRow): RecruiterRegistrationView {
  return {
    id: row.id,
    status: row.status,
    invited: row.invited_at !== null,
    slot:
      row.slot_index === null || row.slot_starts_at === null
        ? null
        : { index: row.slot_index, startsAt: row.slot_starts_at.toISOString() },
    waitlistPosition: row.waitlist_position,
    attendance: row.attendance,
    decision: row.decision,
    candidate: {
      firstName: row.first_name,
      lastName: row.last_name,
      headline: row.headline,
      city: row.city,
      experienceYears: row.experience_years,
      videoCvId: row.video_cv_id,
    },
    checkedInAt: iso(row.checked_in_at),
    calledAt: iso(row.called_at),
    finishedAt: iso(row.finished_at),
    decidedAt: iso(row.decided_at),
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Speed Meeting et recrutement urgent (CDC §9.4, §15) : création, diffusion, alerte ciblée avec consentement,
 * invitations, inscription avec éligibilité, liste d'attente et désinscription, rappels, salle d'attente et ordre de
 * passage, absences, décisions, tableau de bord. L'entreprise est celle de la session ; le candidat aussi.
 */
@Injectable()
export class SpeedMeetingsService {
  constructor(
    @Inject(SpeedMeetingsRepository) private readonly meetings: SpeedMeetingsRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
    @Inject(LIVE_PROVIDER) private readonly live: LiveProvider,
    @Inject(MatchingRepository) private readonly matching: MatchingRepository,
  ) {}

  // Entreprise.

  async list(
    recruiter: RecruiterIdentity,
    query: RecruiterListQuery,
  ): Promise<Page<RecruiterSpeedMeetingView>> {
    const companyId = await this.company.requireCompanyId(recruiter);
    return toPage(await this.meetings.list(companyId, query), query.limit, recruiterView);
  }

  async get(recruiter: RecruiterIdentity, id: string): Promise<RecruiterSpeedMeetingView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const row = await this.meetings.find(companyId, id);
    if (row === undefined) throw notFound();
    return recruiterView(row);
  }

  /** Création : toujours un brouillon ; entreprise refusée ou restreinte : 403. */
  async create(
    recruiter: RecruiterIdentity,
    input: SpeedMeetingInput,
  ): Promise<RecruiterSpeedMeetingView> {
    const id = await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireActiveCompanyId(recruiter, db);
      await this.checkReferences(db, companyId, input);
      return this.meetings.insert(db, companyId, recruiter.userId, input);
    });
    return this.get(recruiter, id);
  }

  /**
   * Modification : brouillon ou événement publié. Publié avec des inscriptions : horaires, durée et mode figés
   * (créneaux attribués) ; places jamais sous les créneaux attribués.
   */
  async update(
    recruiter: RecruiterIdentity,
    id: string,
    input: SpeedMeetingInput,
  ): Promise<RecruiterSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireActiveCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      if (meeting.status !== "DRAFT" && meeting.status !== "PUBLISHED") {
        throw conflict("status", "invalid_status");
      }
      await this.checkReferences(db, companyId, input);
      if (meeting.status === "PUBLISHED") {
        const next = await this.meetings.scheduleOf(db, input);
        if (next.starts_at.getTime() <= Date.now()) throw conflict("date", "past");
        const dashboard = (await this.meetings.find(companyId, id, db))?.dashboard;
        const engaged =
          dashboard !== undefined &&
          dashboard.confirmed + dashboard.waitlisted + dashboard.invited > 0;
        const moved =
          next.starts_at.getTime() !== meeting.starts_at.getTime() ||
          next.ends_at.getTime() !== meeting.ends_at.getTime() ||
          input.mode !== meeting.mode;
        if (engaged && moved) throw conflict("date", "has_registrations");
      }
      try {
        await this.meetings.update(db, id, input);
      } catch (error) {
        if (isCheckViolation(error)) throw conflict("places", "below_confirmed");
        throw error;
      }
    });
    return this.get(recruiter, id);
  }

  /**
   * Publication (§9.4 « Diffusion ») : annonce dans le fil des candidats ; événement urgent : alerte immédiate aux
   * candidats éligibles ayant consenti (entreprise vérifiée seulement, choix du 05/10/2026).
   */
  async publish(recruiter: RecruiterIdentity, id: string): Promise<RecruiterSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireActiveCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      if (meeting.status !== "DRAFT") throw conflict("status", "invalid_status");
      if (meeting.starts_at.getTime() <= Date.now()) throw conflict("date", "past");
      await this.meetings.setStatus(db, id, "PUBLISHED");
      if (meeting.urgent && meeting.access !== "INVITATION") await this.sendAlert(db, meeting);
    });
    return this.get(recruiter, id);
  }

  /** Relance de l'alerte urgente : candidats devenus éligibles ou consentants depuis, jamais deux fois le même. */
  async alert(recruiter: RecruiterIdentity, id: string): Promise<RecruiterSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireActiveCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      if (meeting.status !== "PUBLISHED" && meeting.status !== "LIVE") {
        throw conflict("status", "invalid_status");
      }
      if (!meeting.urgent || meeting.access === "INVITATION")
        throw conflict("urgent", "not_urgent");
      if ((await this.meetings.verificationStatus(db, companyId)) !== "VERIFIED") {
        throw forbidden("company", "not_verified");
      }
      await this.sendAlert(db, meeting);
    });
    return this.get(recruiter, id);
  }

  private async sendAlert(db: pg.PoolClient, meeting: LockedMeeting): Promise<void> {
    // Anti-spam : alerte ciblée réservée aux entreprises vérifiées (publication et invitations permises).
    if ((await this.meetings.verificationStatus(db, meeting.company_id)) !== "VERIFIED") return;
    const recipients = await this.meetings.alertRecipients(db, meeting.id, meeting.alert_reach);
    await this.meetings.notify(
      db,
      meeting.id,
      recipients.map((userId) => ({ userId, kind: "ALERT" as const })),
      true,
    );
    await this.meetings.recordAlert(db, meeting.id, recipients.length);
  }

  /**
   * Invitation individuelle ou collective (§9.4) de candidats du fil des talents visibles par l'entreprise ; un
   * candidat déjà inscrit, invité ou qui a refusé n'est pas réinvité.
   */
  async invite(
    recruiter: RecruiterIdentity,
    id: string,
    videoCvIds: string[],
  ): Promise<{ invited: number; skipped: { videoCvId: string; reason: string }[] }> {
    return this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireActiveCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      if (!isOpen(meeting)) throw conflict("status", "invalid_status");
      const skipped: { videoCvId: string; reason: string }[] = [];
      const invited: string[] = [];
      for (const videoCvId of videoCvIds) {
        const userId = await this.meetings.visibleCandidate(db, companyId, videoCvId);
        if (userId === undefined) {
          skipped.push({ videoCvId, reason: "not_visible" });
          continue;
        }
        const existing = await this.meetings.registrationOf(db, id, userId);
        if (existing === undefined) {
          await this.meetings.insertRegistration(db, id, userId, {
            status: "INVITED",
            slot: null,
            invited: true,
          });
        } else if (existing.status === "CANCELLED" && existing.invited_at === null) {
          await this.meetings.setRegistration(db, existing.id, {
            status: "INVITED",
            slot: null,
            invite: true,
          });
        } else {
          skipped.push({
            videoCvId,
            reason: existing.status === "DECLINED" ? "declined" : "already",
          });
          continue;
        }
        invited.push(userId);
      }
      await this.meetings.notify(
        db,
        id,
        invited.map((userId) => ({ userId, kind: "INVITATION" as const })),
        true,
      );
      return { invited: invited.length, skipped };
    });
  }

  /** Ouverture (salle d'attente) : au plus tôt 30 minutes avant le début. */
  async open(recruiter: RecruiterIdentity, id: string): Promise<RecruiterSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireActiveCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      if (meeting.status !== "PUBLISHED") throw conflict("status", "invalid_status");
      if (meeting.starts_at.getTime() - OPEN_EARLY_MINUTES * 60_000 > Date.now()) {
        throw conflict("status", "too_early");
      }
      if (meeting.ends_at.getTime() <= Date.now()) throw conflict("date", "past");
      await this.meetings.setStatus(db, id, "LIVE");
    });
    return this.get(recruiter, id);
  }

  /** Clôture : inscrits jamais arrivés → absents ; entretien en cours → terminé. */
  async close(recruiter: RecruiterIdentity, id: string): Promise<RecruiterSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      if (meeting.status !== "LIVE") throw conflict("status", "invalid_status");
      await this.meetings.closeAttendance(db, id);
      await this.meetings.setStatus(db, id, "ENDED");
    });
    return this.get(recruiter, id);
  }

  /** Annulation (motif obligatoire) : inscriptions closes, candidats notifiés. */
  async cancel(
    recruiter: RecruiterIdentity,
    id: string,
    reason: string,
  ): Promise<RecruiterSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      if (meeting.status !== "DRAFT" && meeting.status !== "PUBLISHED") {
        throw conflict("status", "invalid_status");
      }
      const active = await this.meetings.activeRegistrations(db, id);
      for (const registration of active) {
        await this.meetings.setRegistration(db, registration.id, {
          status: "CANCELLED",
          slot: null,
        });
      }
      await this.meetings.setStatus(db, id, "CANCELLED", reason);
      await this.meetings.notify(
        db,
        id,
        active.map((registration) => ({
          userId: registration.candidate_user_id,
          kind: "CANCELLED" as const,
        })),
        true,
      );
    });
    return this.get(recruiter, id);
  }

  /** Inscriptions paginées (SM-9) : ordre de passage, liste d'attente, invitations, autres. */
  async registrations(
    recruiter: RecruiterIdentity,
    id: string,
    query: RegistrationsQuery,
  ): Promise<Page<RecruiterRegistrationView>> {
    const companyId = await this.company.requireCompanyId(recruiter);
    if ((await this.meetings.find(companyId, id)) === undefined) throw notFound();
    const rows = await this.meetings.registrations(companyId, id, query);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(registrationView),
      nextCursor:
        rows.length > query.limit && last !== undefined
          ? encodeRegistrationCursor({ rank: last.cursor_rank, key: last.cursor_key, id: last.id })
          : null,
    };
  }

  /**
   * Déroulement (§9.4) : présence (arrivée), appel (ordre de passage, un seul entretien à la fois), fin de
   * l'entretien, absence ; pendant l'événement (absence : aussi après la clôture).
   */
  async attendance(
    recruiter: RecruiterIdentity,
    id: string,
    registrationId: string,
    action: "check-in" | "call" | "finish" | "no-show",
  ): Promise<RecruiterRegistrationView> {
    await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireActiveCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      const registration = await this.meetings.lockRegistration(db, id, registrationId);
      if (registration === undefined) throw notFound();
      const live = meeting.status === "LIVE";
      if (!live && !(action === "no-show" && meeting.status === "ENDED")) {
        throw conflict("status", "not_live");
      }
      if (registration.status !== "CONFIRMED") throw conflict("registration", "not_confirmed");
      const from = registration.attendance;
      const allowed: Record<typeof action, readonly string[]> = {
        "check-in": ["NONE"],
        call: ["CHECKED_IN"],
        finish: ["IN_INTERVIEW"],
        "no-show": ["NONE", "CHECKED_IN"],
      };
      if (!allowed[action].includes(from)) throw conflict("attendance", "invalid_transition");
      if (action === "call") {
        const next = await this.meetings.nextToCall(db, id);
        if (next.inProgress) throw conflict("attendance", "interview_in_progress");
        if (next.id !== registration.id) throw conflict("attendance", "not_next");
      }
      const to = (
        {
          "check-in": "CHECKED_IN",
          call: "IN_INTERVIEW",
          finish: "DONE",
          "no-show": "NO_SHOW",
        } as const
      )[action];
      try {
        await this.meetings.setAttendance(db, registration.id, to);
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict("attendance", "interview_in_progress");
        throw error;
      }
      if (to === "IN_INTERVIEW") {
        await this.meetings.notify(
          db,
          id,
          [{ userId: registration.candidate_user_id, kind: "CALLED" }],
          true,
        );
      }
    });
    return this.registrationOfCompany(recruiter, id, registrationId);
  }

  /** Décision après l'entretien (§9.4) : présélection, entretien complémentaire, retenu, refusé, à revoir. */
  async decide(
    recruiter: RecruiterIdentity,
    id: string,
    registrationId: string,
    decision: SpeedMeetingDecision,
  ): Promise<RecruiterRegistrationView> {
    await this.meetings.transaction(async (db) => {
      const companyId = await this.company.requireCompanyId(recruiter, db);
      const meeting = await this.meetings.lock(db, id, companyId);
      if (meeting === undefined) throw notFound();
      const registration = await this.meetings.lockRegistration(db, id, registrationId);
      if (registration === undefined) throw notFound();
      if (registration.attendance !== "DONE" && registration.attendance !== "NO_SHOW") {
        throw conflict("attendance", "not_interviewed");
      }
      await this.meetings.setDecision(db, registration.id, decision);
      // « À revoir » reste interne à l'entreprise ; les autres décisions sont notifiées (dans l'application).
      if (decision !== "TO_REVIEW") {
        await this.meetings.notify(
          db,
          id,
          [{ userId: registration.candidate_user_id, kind: "DECISION", decision }],
          false,
        );
      }
    });
    return this.registrationOfCompany(recruiter, id, registrationId);
  }

  /**
   * Visio intégrée côté entreprise (§9.4 « entretien vidéo court ») : salle de l'entretien en cours, seulement pour le
   * candidat appelé (présence « en entretien ») d'un événement en direct.
   */
  async recruiterLive(
    recruiter: RecruiterIdentity,
    id: string,
    registrationId: string,
  ): Promise<LiveView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const context = await this.meetings.liveContext(companyId, id, registrationId);
    if (context === undefined) throw notFound();
    if (context.status !== "LIVE" || context.attendance !== "IN_INTERVIEW") {
      throw conflict("attendance", "not_in_interview");
    }
    const room = this.live.available
      ? await this.live.roomFor(
          id,
          registrationId,
          "COMPANY",
          (context.interview_minutes + 10) * 60,
        )
      : null;
    return { available: this.live.available, provider: this.live.name, room };
  }

  private async registrationOfCompany(
    recruiter: RecruiterIdentity,
    id: string,
    registrationId: string,
  ): Promise<RecruiterRegistrationView> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const row = await this.meetings.registration(companyId, id, registrationId);
    if (row === undefined) throw notFound();
    return registrationView(row);
  }

  // Clôture automatique (SM-5).

  /**
   * Événements publiés ou en cours dont l'heure de fin est passée → terminés : inscrits confirmés jamais arrivés →
   * absents, entretien en cours → terminé (même règle que la clôture par l'entreprise) ; un événement jamais ouvert
   * est terminé sans date d'ouverture. Par lots verrouillés : une seule instance traite chaque événement.
   */
  async closeExpired(now: Date = new Date()): Promise<number> {
    return this.meetings.transaction(async (db) => {
      const expired = await this.meetings.expired(db, now, 100);
      for (const meeting of expired) {
        await this.meetings.closeAttendance(db, meeting.id);
        await this.meetings.setStatus(db, meeting.id, "ENDED");
      }
      return expired.length;
    });
  }

  // Modération (SM-10, §10).

  async adminGet(id: string): Promise<AdminSpeedMeetingView> {
    const row = await this.meetings.findAny(id);
    if (row === undefined) throw notFound();
    const [openReports, history] = await Promise.all([
      this.meetings.openReports(id),
      this.meetings.history(id),
    ]);
    return {
      ...recruiterView(row),
      company: row.company,
      openReports,
      history: history.map((item) => ({
        decision: item.decision,
        reason: item.reason,
        moderatorRole: item.moderator_role,
        createdAt: item.created_at.toISOString(),
      })),
    };
  }

  /**
   * Retrait d'un événement publié ou en cours par l'administration ou la modération : motif obligatoire, décision
   * consignée dans le journal en ajout seulement, inscriptions closes ; candidats et entreprise notifiés.
   */
  async remove(
    staff: { userId: string; role: "ADMIN" | "MODERATOR" },
    id: string,
    reason: string,
  ): Promise<AdminSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const meeting = await this.meetings.lock(db, id);
      if (meeting === undefined) throw notFound();
      if (meeting.status !== "PUBLISHED" && meeting.status !== "LIVE") {
        throw conflict("status", "invalid_status");
      }
      const active = await this.meetings.activeRegistrations(db, id);
      for (const registration of active) {
        await this.meetings.setRegistration(db, registration.id, {
          status: "CANCELLED",
          slot: null,
        });
      }
      await this.meetings.remove(db, id, staff.userId, reason);
      await this.meetings.recordDecision(db, {
        id,
        reason,
        userId: staff.userId,
        role: staff.role,
      });
      await this.meetings.notify(
        db,
        id,
        active.map((registration) => ({
          userId: registration.candidate_user_id,
          kind: "CANCELLED" as const,
        })),
        true,
      );
      const members = await this.meetings.companyMembers(db, meeting.company_id);
      await this.meetings.notify(
        db,
        id,
        members.map((userId) => ({ userId, kind: "REMOVED" as const })),
        false,
      );
    });
    return this.adminGet(id);
  }

  private async checkReferences(
    db: pg.PoolClient,
    companyId: string,
    input: SpeedMeetingInput,
  ): Promise<void> {
    const issues = await this.meetings.unselectable(db, companyId, input);
    if (issues.length > 0) {
      throw issue(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, issues);
    }
  }

  // Candidat (identité : session).

  async alertsConsent(candidate: CandidateIdentity): Promise<{ enabled: boolean }> {
    const enabled = await this.meetings.alertsConsent(candidate.userId);
    if (enabled === undefined) throw profileRequired();
    return { enabled };
  }

  async setAlertsConsent(
    candidate: CandidateIdentity,
    enabled: boolean,
  ): Promise<{ enabled: boolean }> {
    if (!(await this.meetings.setAlertsConsent(candidate.userId, enabled))) throw profileRequired();
    return { enabled };
  }

  /** Nombre de Speed Meetings en direct qui correspondent au candidat (0 sans profil). */
  async candidateLiveCount(candidate: CandidateIdentity): Promise<{ live: number }> {
    return { live: await this.meetings.candidateLiveCount(candidate.userId) };
  }

  /**
   * Speed Meetings recommandés au candidat (demande de Choof CV du 16/10/2026) : ceux qui lui sont ouverts,
   * classés par compatibilité avec son CV structuré (moteur explicable du §8 : métier, compétences, ville,
   * expérience, disponibilité), avec l'explication ; aucun point commun → non recommandé (règle des offres, O-049).
   * Ni vues ni popularité dans l'ordre.
   */
  async candidateRecommendations(
    candidate: CandidateIdentity,
  ): Promise<{ items: RecommendedSpeedMeetingView[] }> {
    await this.requireProfile(candidate.userId);
    const rows = await this.meetings.candidateRecommendable(
      candidate.userId,
      RECOMMENDABLE_MEETINGS,
    );
    if (rows.length === 0) return { items: [] };
    const [features, candidates, weights] = await Promise.all([
      this.meetings.matchingFeatures(rows.map((row) => row.id)),
      this.matching.candidateFeatures([candidate.userId]),
      this.matching.currentWeights(),
    ]);
    const me = candidates.get(candidate.userId);
    if (me === undefined) return { items: [] };
    const computedAt = new Date().toISOString();
    const scored = rows
      .flatMap((row, index) => {
        const meeting = features.get(row.id);
        return meeting === undefined
          ? []
          : [{ row, index, result: computeMatch(me, meeting, weightsOf(weights)) }];
      })
      .filter((item) => item.result.score >= 1)
      // Score décroissant, puis le plus proche dans le temps (ordre de lecture).
      .sort((a, b) => b.result.score - a.result.score || a.index - b.index)
      .slice(0, RECOMMENDED_MEETINGS);
    return {
      items: await Promise.all(
        scored.map(async ({ row, result }) => ({
          speedMeeting: await this.candidateView(row),
          match: {
            score: result.score,
            components: result.components,
            reasons: result.reasons,
            weightsVersion: weights.id,
            engineVersion: MATCHING_ENGINE_VERSION,
            computedAt,
          },
        })),
      ),
    };
  }

  async candidateList(
    candidate: CandidateIdentity,
    query: CandidateListQuery,
  ): Promise<Page<CandidateSpeedMeetingView>> {
    await this.requireProfile(candidate.userId);
    const rows = await this.meetings.candidateList(candidate.userId, query);
    const page = toPage(rows, query.limit, (row) => row);
    return {
      items: await Promise.all(page.items.map((row) => this.candidateView(row))),
      nextCursor: page.nextCursor,
    };
  }

  async candidateDetail(
    candidate: CandidateIdentity,
    id: string,
  ): Promise<CandidateSpeedMeetingView> {
    await this.requireProfile(candidate.userId);
    const row = await this.meetings.candidateDetail(candidate.userId, id);
    if (row === undefined) throw notFound();
    return this.candidateView(row);
  }

  /**
   * Inscription en un clic (§9.4) : confirmation d'une invitation, ou inscription (public : ouverte ; sur
   * inscription : critères vérifiés ; invités : invitation exigée). Créneau libre → confirmée ; sinon liste
   * d'attente. Événement verrouillé : jamais de surbooking, même en concurrence.
   */
  async register(candidate: CandidateIdentity, id: string): Promise<CandidateSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      if (!(await this.meetings.candidateExists(db, candidate.userId))) throw profileRequired();
      const meeting = await this.meetings.lock(db, id);
      if (meeting === undefined) throw notFound();
      if (!(await this.meetings.visibleToCandidate(db, id, candidate.userId))) throw notFound();
      if (!isOpen(meeting)) throw conflict("status", "invalid_status");
      const existing = await this.meetings.registrationOf(db, id, candidate.userId);
      if (
        existing !== undefined &&
        (existing.status === "CONFIRMED" || existing.status === "WAITLISTED")
      ) {
        return;
      }
      const invited = existing?.invited_at !== null && existing?.invited_at !== undefined;
      if (meeting.access === "INVITATION" && !invited)
        throw forbidden("speedMeeting", "invitation_required");
      if (!(await this.meetings.reachable(db, id, candidate.userId))) throw notFound();
      if (
        meeting.access === "REGISTRATION" &&
        !invited &&
        !(await this.meetings.eligible(db, id, candidate.userId))
      ) {
        throw conflict("criteria", "not_eligible");
      }
      const slot = await this.meetings.freeSlot(db, id, meeting.places);
      const state =
        slot === null
          ? { status: "WAITLISTED" as const, slot: null }
          : { status: "CONFIRMED" as const, slot };
      if (existing === undefined) {
        await this.meetings.insertRegistration(db, id, candidate.userId, {
          ...state,
          invited: false,
        });
      } else {
        await this.meetings.setRegistration(db, existing.id, state);
      }
    });
    return this.candidateDetail(candidate, id);
  }

  /** Refus d'une invitation. */
  async decline(candidate: CandidateIdentity, id: string): Promise<CandidateSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const registration = await this.meetings.registrationOf(db, id, candidate.userId);
      if (registration === undefined) throw notFound();
      if (registration.status !== "INVITED") throw conflict("registration", "not_invited");
      await this.meetings.setRegistration(db, registration.id, { status: "DECLINED", slot: null });
    });
    return this.candidateDetail(candidate, id);
  }

  /**
   * Désinscription (§9.4) : place libérée ; le premier de la liste d'attente l'obtient automatiquement et en est
   * notifié (choix du 05/10/2026). Impossible une fois l'entretien commencé.
   */
  async unregister(candidate: CandidateIdentity, id: string): Promise<CandidateSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const meeting = await this.meetings.lock(db, id);
      if (meeting === undefined) throw notFound();
      if (!isOpen(meeting)) throw conflict("status", "invalid_status");
      const registration = await this.meetings.registrationOf(db, id, candidate.userId);
      if (registration === undefined) throw notFound();
      if (registration.status !== "CONFIRMED" && registration.status !== "WAITLISTED") {
        throw conflict("registration", "not_registered");
      }
      if (registration.attendance !== "NONE" && registration.attendance !== "CHECKED_IN") {
        throw conflict("attendance", "already_interviewed");
      }
      await this.meetings.setRegistration(db, registration.id, { status: "CANCELLED", slot: null });
      if (registration.status === "CONFIRMED") await this.promote(db, meeting);
    });
    return this.candidateDetail(candidate, id);
  }

  private async promote(db: pg.PoolClient, meeting: LockedMeeting): Promise<void> {
    const next = await this.meetings.firstWaitlisted(db, meeting.id);
    if (next === undefined) return;
    const slot = await this.meetings.freeSlot(db, meeting.id, meeting.places);
    if (slot === null) return;
    await this.meetings.setRegistration(db, next.id, { status: "CONFIRMED", slot });
    await this.meetings.notify(
      db,
      meeting.id,
      [{ userId: next.candidate_user_id, kind: "PROMOTED" }],
      true,
    );
  }

  /** Arrivée en salle d'attente virtuelle (distanciel), pendant l'événement. */
  async checkIn(candidate: CandidateIdentity, id: string): Promise<CandidateSpeedMeetingView> {
    await this.meetings.transaction(async (db) => {
      const meeting = await this.meetings.lock(db, id);
      if (meeting === undefined) throw notFound();
      const registration = await this.meetings.registrationOf(db, id, candidate.userId);
      if (registration === undefined) throw notFound();
      if (meeting.status !== "LIVE") throw conflict("status", "not_live");
      if (meeting.mode !== "REMOTE") throw conflict("mode", "in_person");
      if (registration.status !== "CONFIRMED") throw conflict("registration", "not_confirmed");
      if (registration.attendance === "NONE") {
        await this.meetings.setAttendance(db, registration.id, "CHECKED_IN");
      } else if (registration.attendance !== "CHECKED_IN") {
        throw conflict("attendance", "invalid_transition");
      }
    });
    return this.candidateDetail(candidate, id);
  }

  private async candidateView(row: CandidateMeetingRow): Promise<CandidateSpeedMeetingView> {
    const registration = row.registration;
    const inInterview = registration?.attendance === "IN_INTERVIEW";
    const room =
      inInterview && registration !== null && this.live.available
        ? await this.live.roomFor(
            row.id,
            registration.id,
            "CANDIDATE",
            (row.interview_minutes + 10) * 60,
          )
        : null;
    return {
      ...common(row),
      company: { id: row.company.id, name: row.company.name },
      eligible: row.eligible,
      registration:
        registration === null
          ? null
          : {
              status: registration.status,
              invited: registration.invited_at !== null,
              slot:
                registration.slot_index === null || registration.slot_starts_at === null
                  ? null
                  : { index: registration.slot_index, startsAt: registration.slot_starts_at },
              waitlistPosition: registration.waitlist_position,
              attendance: registration.attendance,
              decision: registration.decision === "TO_REVIEW" ? null : registration.decision,
              queue:
                registration.attendance === "CHECKED_IN" && registration.queue_position !== null
                  ? {
                      position: registration.queue_position,
                      present: registration.present,
                      interviewInProgress: registration.interview_in_progress,
                    }
                  : null,
              // Lien de visio révélé au candidat appelé seulement (c'est son tour).
              session: inInterview
                ? {
                    visioUrl: row.visio_url,
                    live: { available: this.live.available, provider: this.live.name, room },
                  }
                : null,
            },
    };
  }

  private async requireProfile(userId: string): Promise<void> {
    if ((await this.meetings.alertsConsent(userId)) === undefined) throw profileRequired();
  }
}

/** Inscriptions et invitations ouvertes : événement publié ou en cours, non terminé. */
function isOpen(meeting: LockedMeeting): boolean {
  return (
    (meeting.status === "PUBLISHED" || meeting.status === "LIVE") &&
    meeting.ends_at.getTime() > Date.now()
  );
}

const profileRequired = () => conflict("profile", "required");

function isCheckViolation(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: string }).code === "23514"
  );
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: string }).code === "23505"
  );
}
