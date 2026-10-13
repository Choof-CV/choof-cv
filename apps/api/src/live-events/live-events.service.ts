import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { CandidateIdentity } from "../auth/candidate-ownership.js";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { ErrorCode, type ValidationIssue } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CompanyService } from "../recruiter/company.service.js";
import {
  LIVE_PROVIDER,
  LIVE_TOKEN_MAX_SECONDS,
  liveEventRoom,
  type LiveProvider,
} from "../speed-meetings/live-provider.js";
import type { LiveView } from "../speed-meetings/speed-meetings.schemas.js";
import {
  type LiveEventRow,
  LiveEventsRepository,
  type LiveMessageRow,
  type LiveViewer,
} from "./live-events.repository.js";
import {
  type AdminLiveEventView,
  LIVE_CHAT_INTERVAL_MS,
  LIVE_EVENT_EARLY_START_MS,
  LIVE_EVENT_HORIZON_DAYS,
  type LiveEventInput,
  type LiveEventStatus,
  type LiveEventView,
  type LiveMessageView,
} from "./live-events.schemas.js";

const issue = (status: HttpStatus, code: ErrorCode, errors: ValidationIssue[]) =>
  new ProblemException(status, code, { errors });
const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const conflict = (path: string, code: string) =>
  issue(HttpStatus.CONFLICT, ErrorCode.CONFLICT, [{ path, code }]);
const forbidden = (path: string, code: string) =>
  issue(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, [{ path, code }]);
const invalid = (path: string, code: string) =>
  issue(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, [{ path, code }]);
const iso = (value: Date | null) => (value === null ? null : value.toISOString());

export function liveEventView(row: LiveEventRow): LiveEventView {
  const pitch = row.host_kind === "CANDIDATE";
  return {
    id: row.id,
    kind: pitch ? "PITCH" : "EVENT",
    title: row.title,
    description: row.description,
    scheduledAt: row.scheduled_at.toISOString(),
    status: row.status,
    startedAt: iso(row.started_at),
    endedAt: iso(row.ended_at),
    host: {
      companyId: row.company_id,
      // Pitch : prénom et initiale du nom seulement (§5, l'entreprise découvre le profil complet ensuite).
      name: pitch
        ? `${row.first_name ?? ""} ${(row.last_name ?? "").slice(0, 1)}.`.trim()
        : (row.company_name ?? ""),
      headline: pitch ? row.headline : null,
    },
    isHost: row.is_host,
    banned: row.banned,
  };
}

function messageView(row: LiveMessageRow): LiveMessageView {
  return {
    id: row.id,
    author: row.author ?? "",
    fromHost: row.from_host,
    body: row.body,
    createdAt: row.created_at.toISOString(),
    hidden: row.hidden_at !== null,
  };
}

/** Transitions par le présentateur : démarrer, terminer, annuler. */
const TRANSITIONS: Record<
  "start" | "end" | "cancel",
  { from: LiveEventStatus; to: LiveEventStatus }
> = {
  start: { from: "SCHEDULED", to: "LIVE" },
  end: { from: "LIVE", to: "ENDED" },
  cancel: { from: "SCHEDULED", to: "CANCELLED" },
};
export type LiveTransition = keyof typeof TRANSITIONS;

/**
 * Directs (CDC §9.3) : programmation, démarrage, salle LiveKit (présentateur : caméra et micro ; public : réception
 * seule), questions écrites du public, masquage et exclusion par le présentateur, retrait par la modération.
 */
@Injectable()
export class LiveEventsService {
  constructor(
    @Inject(LiveEventsRepository) private readonly events: LiveEventsRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
    @Inject(LIVE_PROVIDER) private readonly live: LiveProvider,
  ) {}

  // Lecteurs.

  candidateViewer(candidate: CandidateIdentity): LiveViewer {
    return { side: "CANDIDATE", userId: candidate.userId };
  }

  async recruiterViewer(recruiter: RecruiterIdentity): Promise<LiveViewer> {
    const companyId = await this.company.requireCompanyId(recruiter);
    const status = await this.company.verificationStatus(companyId);
    return {
      side: "RECRUITER",
      userId: recruiter.userId,
      companyId,
      verified: status === "VERIFIED",
    };
  }

  // Programmation.

  /** Événement emploi : entreprise vérifiée (protection des candidats). */
  async createEvent(recruiter: RecruiterIdentity, input: LiveEventInput): Promise<LiveEventView> {
    const companyId = await this.company.requireActiveCompanyId(recruiter);
    if ((await this.company.verificationStatus(companyId)) !== "VERIFIED") {
      throw forbidden("company", "not_verified");
    }
    this.checkSchedule(input);
    const id = await this.events.create(
      { kind: "COMPANY", companyId, userId: recruiter.userId },
      input,
    );
    return this.get(await this.recruiterViewer(recruiter), id);
  }

  /** Pitch : un candidat qui a créé son profil. */
  async createPitch(candidate: CandidateIdentity, input: LiveEventInput): Promise<LiveEventView> {
    this.checkSchedule(input);
    let id: string;
    try {
      id = await this.events.create({ kind: "CANDIDATE", userId: candidate.userId }, input);
    } catch (error) {
      // Clé étrangère vers le profil : pas de profil candidat.
      if ((error as { code?: string }).code === "23503") throw conflict("profile", "required");
      throw error;
    }
    return this.get(this.candidateViewer(candidate), id);
  }

  private checkSchedule(input: LiveEventInput, now = Date.now()): void {
    const at = Date.parse(input.scheduledAt);
    if (at < now - 5 * 60 * 1000) throw invalid("scheduledAt", "past");
    if (at > now + LIVE_EVENT_HORIZON_DAYS * 24 * 60 * 60 * 1000)
      throw invalid("scheduledAt", "too_far");
  }

  // Lecture.

  async feed(viewer: LiveViewer): Promise<LiveEventView[]> {
    if (viewer.side === "RECRUITER" && !viewer.verified) throw forbidden("company", "not_verified");
    return (await this.events.feed(viewer)).map(liveEventView);
  }

  async mine(viewer: LiveViewer): Promise<LiveEventView[]> {
    return (await this.events.mine(viewer)).map(liveEventView);
  }

  async get(viewer: LiveViewer, id: string): Promise<LiveEventView> {
    const row = await this.events.find(viewer, id);
    if (row === undefined) throw notFound();
    return liveEventView(row);
  }

  // Présentateur.

  async transition(viewer: LiveViewer, id: string, action: LiveTransition): Promise<LiveEventView> {
    const row = await this.events.find(viewer, id);
    if (row === undefined) throw notFound();
    if (!row.is_host) throw forbidden("liveEvent", "not_host");
    const { from, to } = TRANSITIONS[action];
    await this.events.transaction(async (db) => {
      const locked = await this.events.lock(db, id);
      if (locked === undefined) throw notFound();
      if (locked.status !== from) throw conflict("status", "invalid_transition");
      if (
        action === "start" &&
        Date.now() < locked.scheduled_at.getTime() - LIVE_EVENT_EARLY_START_MS
      ) {
        throw conflict("scheduledAt", "too_early");
      }
      try {
        await this.events.setStatus(db, id, to);
      } catch (error) {
        // Un seul direct en cours par présentateur.
        if ((error as { code?: string }).code === "23505") throw conflict("status", "already_live");
        throw error;
      }
    });
    if (to === "ENDED")
      await this.live.removeParticipant(liveEventRoom(id), `host_${row.host_user_id}`);
    return this.get(viewer, id);
  }

  /**
   * Salle du direct en cours : le présentateur publie caméra et micro ; le public reçoit seulement. Exclu : refusé.
   */
  async room(viewer: LiveViewer, id: string): Promise<LiveView> {
    const row = await this.events.find(viewer, id);
    if (row === undefined) throw notFound();
    if (row.status !== "LIVE") throw conflict("status", "not_live");
    if (row.banned) throw forbidden("liveEvent", "banned");
    if (!row.is_host && viewer.side === "RECRUITER" && !viewer.verified) {
      throw forbidden("company", "not_verified");
    }
    const room = this.live.available
      ? await this.live.join(
          liveEventRoom(id),
          `${row.is_host ? "host" : "viewer"}_${viewer.userId}`,
          LIVE_TOKEN_MAX_SECONDS,
          { publish: row.is_host === true },
        )
      : null;
    return { available: this.live.available, provider: this.live.name, room };
  }

  // Chat.

  async messages(viewer: LiveViewer, id: string, after?: string): Promise<LiveMessageView[]> {
    const row = await this.events.find(viewer, id);
    if (row === undefined) throw notFound();
    return (await this.events.messages(id, { after, includeHidden: row.is_host })).map(messageView);
  }

  /** Question du public (ou réponse du présentateur), pendant le direct ; une toutes les 3 secondes au plus. */
  async post(viewer: LiveViewer, id: string, body: string): Promise<LiveMessageView[]> {
    const row = await this.events.find(viewer, id);
    if (row === undefined) throw notFound();
    if (row.status !== "LIVE") throw conflict("status", "not_live");
    if (row.banned) throw forbidden("liveEvent", "banned");
    await this.events.transaction(async (db) => {
      const last = await this.events.lastMessageAt(db, id, viewer.userId);
      if (last !== null && Date.now() - last.getTime() < LIVE_CHAT_INTERVAL_MS) {
        throw new ProblemException(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.TOO_MANY_REQUESTS, {
          retryAfterSeconds: Math.ceil(LIVE_CHAT_INTERVAL_MS / 1000),
        });
      }
      await this.events.addMessage(db, id, viewer.userId, body);
    });
    return this.messages(viewer, id);
  }

  async hide(viewer: LiveViewer, id: string, messageId: string): Promise<void> {
    const row = await this.hostOf(viewer, id);
    if ((await this.events.messageAuthor(row.id, messageId)) === undefined) throw notFound();
    await this.events.hideMessage(row.id, messageId);
  }

  /** Exclut l'auteur d'un message : plus de vidéo ni de chat, sortie immédiate de la salle. */
  async ban(viewer: LiveViewer, id: string, messageId: string): Promise<void> {
    const row = await this.hostOf(viewer, id);
    const author = await this.events.messageAuthor(row.id, messageId);
    if (author === undefined) throw notFound();
    if (author === viewer.userId || author === row.host_user_id) throw conflict("message", "own");
    await this.events.transaction((db) => this.events.ban(db, row.id, author));
    await this.live.removeParticipant(liveEventRoom(row.id), `viewer_${author}`);
  }

  private async hostOf(viewer: LiveViewer, id: string): Promise<LiveEventRow> {
    const row = await this.events.find(viewer, id);
    if (row === undefined) throw notFound();
    if (!row.is_host) throw forbidden("liveEvent", "not_host");
    return row;
  }

  // Administration (§10).

  async adminGet(id: string): Promise<AdminLiveEventView> {
    const [row] = await this.events.adminList(undefined, id);
    if (row === undefined) throw notFound();
    return {
      ...liveEventView(row),
      removalReason: row.removal_reason,
      openReports: row.open_reports,
      messages: row.message_count,
    };
  }

  async adminList(status?: LiveEventStatus): Promise<AdminLiveEventView[]> {
    return (await this.events.adminList(status)).map((row) => ({
      ...liveEventView(row),
      removalReason: row.removal_reason,
      openReports: row.open_reports,
      messages: row.message_count,
    }));
  }

  /** Retrait motivé : le direct s'arrête pour tous, journal des décisions en ajout seulement. */
  async remove(
    staff: { userId: string; role: "ADMIN" | "MODERATOR" },
    id: string,
    reason: string,
  ): Promise<AdminLiveEventView> {
    await this.events.transaction(async (db) => {
      const locked = await this.events.lock(db, id);
      if (locked === undefined) throw notFound();
      if (locked.status === "REMOVED") throw conflict("status", "invalid_transition");
      await this.events.remove(db, id, reason);
      await this.events.recordDecision(db, { id, reason, userId: staff.userId, role: staff.role });
    });
    const [row] = await this.events.adminList(undefined, id);
    if (row === undefined) throw notFound();
    await this.live.removeParticipant(liveEventRoom(id), `host_${row.host_user_id}`);
    return {
      ...liveEventView(row),
      removalReason: row.removal_reason,
      openReports: row.open_reports,
      messages: row.message_count,
    };
  }
}
