import { redactText } from "../common/errors/redaction.js";
import { createHash, randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import type pg from "pg";
import type { CandidateIdentity } from "../auth/candidate-ownership.js";
import type { RecruiterIdentity } from "../auth/recruiter-identity.js";
import { CandidateMediaRepository } from "../candidate-profile/candidate-media.repository.js";
import { CandidateMediaService } from "../candidate-profile/candidate-media.service.js";
import type { ApplicationStatus } from "../candidate-jobs/candidate-jobs.schemas.js";
import { toPage } from "../candidate-jobs/pagination.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import type { InvitationKind, InvitationStatus } from "../invitations/invitations.schemas.js";
import { MEDIA_STORAGE, type MediaStorage } from "../media/media-storage.js";
import { LiveEventsRepository, type LiveViewer } from "../live-events/live-events.repository.js";
import { CompanyService } from "../recruiter/company.service.js";
import { RecruiterDiscoveryRepository } from "../recruiter/recruiter-discovery.repository.js";
import { checkAttachment, type UploadedAttachment } from "./attachments.js";
import {
  type ConversationRow,
  type MessageRow,
  MessagingRepository,
  type Party,
} from "./messaging.repository.js";
import {
  type ATTACHMENT_TYPES,
  closedReason,
  type ConversationsQuery,
  type ConversationView,
  type MessagesQuery,
  type MessageView,
  type RecruiterOpenInput,
  type ReportInput,
  type ReportView,
  type Side,
} from "./messaging.schemas.js";

type Page<T> = { items: T[]; nextCursor: string | null };
type AttachmentType = (typeof ATTACHMENT_TYPES)[number];

/** Messages figés dans la preuve d'un signalement de conversation. */
const EVIDENCE_MESSAGES = 50;

const notFound = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const issue = (status: HttpStatus, code: ErrorCode, path: string, errorCode: string, extra = {}) =>
  new ProblemException(status, code, { errors: [{ path, code: errorCode }], ...extra });
const conflict = (path: string, code: string) =>
  issue(HttpStatus.CONFLICT, ErrorCode.CONFLICT, path, code);
const invalid = (path: string, code: string) =>
  issue(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, path, code);
const tooMany = (code: string, retryAfterSeconds: number) =>
  issue(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.TOO_MANY_REQUESTS, "", code, { retryAfterSeconds });

/** Raison de fermeture → erreur d'envoi (409), sans révéler un blocage par l'autre partie. */
const CLOSED_CODES = {
  BLOCKED: "blocked",
  UNAVAILABLE: "unavailable",
  WITHDRAWN: "application_withdrawn",
  INVITATION_CLOSED: "invitation_closed",
} as const;

function isUniqueViolation(error: unknown, constraint: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505" &&
    (error as { constraint?: unknown }).constraint === constraint
  );
}

function stateOf(row: ConversationRow) {
  return closedReason({
    blockedByMe: row.blocked_by_me,
    blockedByOther: row.blocked_by_other,
    applicationStatus: row.application_status,
    invitationStatus: row.invitation_status,
  });
}

export function conversationView(row: ConversationRow, party: Party): ConversationView {
  const reason = stateOf(row);
  const withdrawn = row.application_status === "WITHDRAWN";
  const counterpart =
    party.side === "CANDIDATE"
      ? { side: "COMPANY" as const, name: row.company_name, headline: null }
      : {
          side: "CANDIDATE" as const,
          // Candidature retirée : plus d'information du candidat pour l'entreprise (règle prudente O-041).
          name: withdrawn ? null : `${row.first_name} ${row.last_name}`,
          headline: withdrawn ? null : row.headline,
        };
  const last = row.last_message;
  return {
    id: row.id,
    job: { id: row.job_offer_id, title: row.job_title },
    counterpart,
    applicationId: row.application_id,
    applicationStatus: row.application_status,
    invitationId: row.invitation_id,
    openedBy: row.opened_by,
    lastMessage:
      last === null
        ? null
        : {
            kind: last.kind,
            mine: last.sender_side === party.side,
            excerpt: last.kind === "TEXT" ? last.excerpt : null,
            attachmentFilename: last.attachment_filename,
            systemEvent: last.system_event,
            createdAt: new Date(last.created_at).toISOString(),
          },
    unreadCount: row.unread_count,
    archived: row.archived,
    blockedByMe: row.blocked_by_me,
    canSend: reason === null,
    closedReason: reason,
    lastActivityAt: row.last_activity_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

export function messageView(row: MessageRow, side: Side): MessageView {
  const data = row.system_data ?? {};
  return {
    id: row.id,
    kind: row.kind,
    senderSide: row.sender_side,
    mine: row.sender_side === side,
    body: row.body,
    system:
      row.system_event === null
        ? null
        : {
            event: row.system_event,
            status:
              row.system_event === "APPLICATION_STATUS"
                ? ((data.status ?? null) as ApplicationStatus | null)
                : null,
            invitationKind:
              row.system_event === "APPLICATION_STATUS"
                ? null
                : ((data.kind ?? null) as InvitationKind | null),
            invitationStatus:
              row.system_event === "INVITATION_RESPONSE"
                ? ((data.status ?? null) as InvitationStatus | null)
                : null,
          },
    attachment:
      row.attachment_key === null || row.attachment_mime === null
        ? null
        : {
            filename: row.attachment_filename ?? "piece-jointe",
            mimeType: row.attachment_mime as AttachmentType,
            sizeBytes: row.attachment_size_bytes ?? 0,
          },
    createdAt: row.created_at.toISOString(),
  };
}

/** Message tel qu'il est figé dans la preuve d'un signalement (contenu et métadonnées, jamais de fichier). */
function evidenceOf(row: MessageRow) {
  return {
    id: row.id,
    kind: row.kind,
    senderSide: row.sender_side,
    body: row.body,
    systemEvent: row.system_event,
    attachment:
      row.attachment_key === null
        ? null
        : {
            filename: row.attachment_filename,
            mimeType: row.attachment_mime,
            sizeBytes: row.attachment_size_bytes,
          },
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Messagerie entre candidats et entreprises (Lot 3.J, CDC §9.1). Parties TOUJOURS issues de la session : le compte
 * du candidat, ou l'entreprise du recruteur connecté. Une conversation n'existe qu'après une relation légitime
 * (candidature, invitation envoyée par l'entreprise), contrôlée ici ; blocage, archivage, limites anti-spam
 * (O-047, valeurs provisoires) et signalement avec preuve figée. Notifications : déclencheurs de la base.
 */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(
    @Inject(MessagingRepository) private readonly repository: MessagingRepository,
    @Inject(CompanyService) private readonly company: CompanyService,
    @Inject(RecruiterDiscoveryRepository) private readonly discovery: RecruiterDiscoveryRepository,
    @Inject(CandidateMediaRepository) private readonly media: CandidateMediaRepository,
    @Inject(CandidateMediaService) private readonly mediaService: CandidateMediaService,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage | null,
    @Inject(LiveEventsRepository) private readonly liveEvents: LiveEventsRepository,
  ) {}

  // Parties.

  candidateParty(candidate: CandidateIdentity): Party {
    return { side: "CANDIDATE", userId: candidate.userId };
  }

  async companyParty(recruiter: RecruiterIdentity): Promise<Party> {
    return {
      side: "COMPANY",
      userId: recruiter.userId,
      companyId: await this.company.requireCompanyId(recruiter),
    };
  }

  // Ouverture (§9.1 « après candidature, invitation ou action autorisée »).

  /** Le candidat ouvre (ou retrouve) la conversation de SA candidature. */
  async openForCandidate(
    candidate: CandidateIdentity,
    applicationId: string,
  ): Promise<{ conversation: ConversationView; created: boolean }> {
    const party = this.candidateParty(candidate);
    const result = await this.repository.transaction(async (db) => {
      const application = await this.repository.candidateApplication(
        db,
        candidate.userId,
        applicationId,
      );
      if (application === undefined) throw notFound();
      if (application.status === "WITHDRAWN")
        throw conflict("applicationId", "application_withdrawn");
      return this.open(db, party, {
        companyId: application.company_id,
        candidateUserId: candidate.userId,
        jobOfferId: application.job_offer_id,
        applicationId: application.id,
        invitationId: null,
      });
    });
    return { conversation: await this.view(party, result.id), created: result.created };
  }

  /** L'entreprise ouvre (ou retrouve) la conversation d'une candidature reçue ou d'une invitation envoyée. */
  async openForCompany(
    recruiter: RecruiterIdentity,
    input: RecruiterOpenInput,
  ): Promise<{ conversation: ConversationView; created: boolean }> {
    const party = await this.companyParty(recruiter);
    if (party.side !== "COMPANY") throw notFound();
    const result = await this.repository.transaction(async (db) => {
      if ("applicationId" in input) {
        const application = await this.repository.companyApplication(
          db,
          party.companyId,
          input.applicationId,
        );
        if (application === undefined) throw notFound();
        if (application.status === "WITHDRAWN")
          throw conflict("applicationId", "application_withdrawn");
        return this.open(db, party, {
          companyId: party.companyId,
          candidateUserId: application.user_id,
          jobOfferId: application.job_offer_id,
          applicationId: application.id,
          invitationId: null,
        });
      }
      const invitation = await this.repository.companyInvitation(
        db,
        party.companyId,
        input.invitationId,
      );
      if (invitation === undefined) throw notFound();
      if (invitation.application_status === "WITHDRAWN") {
        throw conflict("invitationId", "application_withdrawn");
      }
      if (
        invitation.application_status === null &&
        invitation.status !== "PENDING" &&
        invitation.status !== "ACCEPTED"
      ) {
        throw conflict("invitationId", "invitation_closed");
      }
      return this.open(db, party, {
        companyId: party.companyId,
        candidateUserId: invitation.candidate_user_id,
        jobOfferId: invitation.job_offer_id,
        applicationId: invitation.application_id,
        invitationId: invitation.id,
      });
    });
    return { conversation: await this.view(party, result.id), created: result.created };
  }

  private async open(
    db: pg.PoolClient,
    party: Party,
    thread: {
      companyId: string;
      candidateUserId: string;
      jobOfferId: string;
      applicationId: string | null;
      invitationId: string | null;
    },
  ): Promise<{ id: string; created: boolean }> {
    // Entreprise refusée ou restreinte (Lot 3.K) : aucune ouverture de conversation de son côté (403).
    if (party.side === "COMPANY") await this.company.assertNotRestricted(party.companyId, db);
    const blocks = await this.repository.blockState(
      db,
      thread.candidateUserId,
      thread.companyId,
      party.side,
    );
    if (blocks.byMe) throw conflict("conversation", CLOSED_CODES.BLOCKED);
    if (blocks.byOther) throw conflict("conversation", CLOSED_CODES.UNAVAILABLE);
    const existing = await this.repository.findThread(db, thread);
    if (existing !== undefined) {
      await this.repository.attachOrigin(db, existing, thread);
      await this.repository.ensureParticipant(db, existing, party.userId);
      return { id: existing, created: false };
    }
    const settings = await this.repository.settings(db);
    const limit = settings.max_new_conversations_per_day;
    if (limit !== null) {
      const usage = await this.repository.usage(db, "conversations", party.userId, "24 hours");
      if (usage.used >= limit) throw tooMany("conversation_daily_limit", usage.retryAfterSeconds);
    }
    let id: string;
    try {
      id = await this.repository.insert(db, {
        ...thread,
        openedBy: party.side,
        openedByUserId: party.userId,
      });
    } catch (error) {
      // Ouverture simultanée par les deux parties : la conversation existe déjà.
      if (isUniqueViolation(error, "conversations_thread_key")) {
        throw conflict("conversation", "already_open");
      }
      throw error;
    }
    await this.repository.ensureParticipant(db, id, party.userId);
    return { id, created: true };
  }

  // Lecture.

  async list(party: Party, query: ConversationsQuery): Promise<Page<ConversationView>> {
    return toPage(await this.repository.list(party, query), query.limit, (row) =>
      conversationView(row, party),
    );
  }

  async get(party: Party, id: string): Promise<ConversationView> {
    return this.view(party, id);
  }

  async messages(party: Party, id: string, query: MessagesQuery): Promise<Page<MessageView>> {
    await this.mustFind(party, id);
    return toPage(await this.repository.messages(id, query), query.limit, (row) =>
      messageView(row, party.side),
    );
  }

  // Envoi.

  async sendText(party: Party, id: string, body: string): Promise<MessageView> {
    const messageId = await this.repository.transaction(async (db) => {
      await this.checkCanSend(db, party, id);
      const inserted = await this.repository.insertMessage(db, {
        conversationId: id,
        side: party.side,
        userId: party.userId,
        body,
        attachment: null,
      });
      await this.repository.markRead(db, id, party.userId);
      return inserted;
    });
    return this.messageOf(party, id, messageId);
  }

  /**
   * Pièce jointe : fichier vérifié, puis écrit dans le stockage privé (clé « en attente »), puis référencé par le
   * message dans une transaction. Échec à toute étape : l'objet est retiré, rien n'est référencé (Lot 3.D).
   */
  async sendAttachment(
    party: Party,
    id: string,
    file: UploadedAttachment | undefined,
  ): Promise<MessageView> {
    const storage = this.requireStorage();
    // Contrôles d'envoi avant tout transfert vers le stockage (conversation fermée, limites).
    await this.repository.transaction((db) => this.checkCanSend(db, party, id));
    const checked = checkAttachment(file);
    const key = `candidate-media/${randomUUID()}`;
    await this.media.markUploadPending(key);
    try {
      await storage.put(key, checked.bytes, checked.mimeType);
    } catch (error) {
      await this.mediaService.discard(key);
      this.logger.error(
        `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
    let messageId: string;
    try {
      messageId = await this.repository.transaction(async (db) => {
        await this.checkCanSend(db, party, id);
        const inserted = await this.repository.insertMessage(db, {
          conversationId: id,
          side: party.side,
          userId: party.userId,
          body: null,
          attachment: {
            key,
            mimeType: checked.mimeType,
            sizeBytes: checked.bytes.length,
            filename: checked.filename,
            sha256: createHash("sha256").update(checked.bytes).digest("hex"),
          },
        });
        await this.media.confirmUpload(db, key);
        await this.repository.markRead(db, id, party.userId);
        return inserted;
      });
    } catch (error) {
      await this.mediaService.discard(key);
      throw error;
    }
    return this.messageOf(party, id, messageId);
  }

  /** Contenu d'une pièce jointe : participants de la conversation uniquement. */
  async attachment(
    party: Party,
    id: string,
    messageId: string,
  ): Promise<{ bytes: Buffer; mimeType: string; filename: string }> {
    const storage = this.requireStorage();
    await this.mustFind(party, id);
    const row = await this.repository.message(id, messageId);
    if (row === undefined || row.attachment_key === null || row.attachment_mime === null)
      throw notFound();
    let bytes: Buffer | null;
    try {
      bytes = await storage.get(row.attachment_key);
    } catch (error) {
      this.logger.error(
        `stockage indisponible (${error instanceof Error ? redactText(error.message) : "erreur"})`,
      );
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
    if (bytes === null) {
      this.logger.error("objet de stockage absent pour une pièce jointe");
      throw notFound();
    }
    return {
      bytes,
      mimeType: row.attachment_mime,
      filename: row.attachment_filename ?? "piece-jointe",
    };
  }

  // État propre au compte.

  async markRead(party: Party, id: string): Promise<ConversationView> {
    await this.mustFind(party, id);
    await this.repository.transaction((db) => this.repository.markRead(db, id, party.userId));
    return this.view(party, id);
  }

  async setArchived(party: Party, id: string, archived: boolean): Promise<ConversationView> {
    await this.mustFind(party, id);
    await this.repository.transaction((db) =>
      this.repository.setArchived(db, id, party.userId, archived),
    );
    return this.view(party, id);
  }

  // Blocage (§9.1) : effet côté serveur (envoi, ouverture, invitations, fil de l'entreprise).

  async block(party: Party, id: string): Promise<ConversationView> {
    const row = await this.mustFind(party, id);
    await this.repository.transaction((db) =>
      this.repository.block(db, {
        candidateUserId: row.candidate_user_id,
        companyId: row.company_id,
        side: party.side,
        userId: party.userId,
      }),
    );
    return this.view(party, id);
  }

  async unblock(party: Party, id: string): Promise<ConversationView> {
    const row = await this.mustFind(party, id);
    await this.repository.transaction((db) =>
      this.repository.unblock(db, row.candidate_user_id, row.company_id, party.side),
    );
    return this.view(party, id);
  }

  // Signalement (§9.1, §10) : preuve figée à la création ; traitement : lot administration.

  async report(party: Party, input: ReportInput): Promise<ReportView> {
    const row = await this.repository.transaction(async (db) => {
      if (await this.repository.hasOpenReport(db, party.userId, input.targetType, input.targetId)) {
        throw conflict("targetId", "already_reported");
      }
      const limit = (await this.repository.settings(db)).max_reports_per_day;
      if (limit !== null) {
        const usage = await this.repository.usage(db, "reports", party.userId, "24 hours");
        if (usage.used >= limit) throw tooMany("report_daily_limit", usage.retryAfterSeconds);
      }
      const evidence = await this.evidence(db, party, input);
      return this.repository.insertReport(db, {
        userId: party.userId,
        role: party.side === "CANDIDATE" ? "CANDIDATE" : "RECRUITER",
        targetType: input.targetType,
        targetId: input.targetId,
        category: input.category,
        description: input.description,
        evidence,
      });
    });
    return {
      id: row.id,
      targetType: input.targetType,
      targetId: input.targetId,
      category: input.category,
      status: row.status as ReportView["status"],
      createdAt: row.created_at.toISOString(),
    };
  }

  private async evidence(
    db: pg.PoolClient,
    party: Party,
    input: ReportInput,
  ): Promise<Record<string, unknown>> {
    const capturedAt = new Date().toISOString();
    switch (input.targetType) {
      case "CONVERSATION": {
        const conversation = await this.repository.find(party, input.targetId, db);
        if (conversation === undefined) throw notFound();
        const messages = await this.repository.recentMessages(
          db,
          conversation.id,
          EVIDENCE_MESSAGES,
        );
        return {
          capturedAt,
          conversation: {
            id: conversation.id,
            companyId: conversation.company_id,
            candidateUserId: conversation.candidate_user_id,
            jobOfferId: conversation.job_offer_id,
          },
          messages: messages.map(evidenceOf),
        };
      }
      case "MESSAGE": {
        const message = await this.repository.messageOfParty(db, party, input.targetId);
        if (message === undefined) throw notFound();
        if (message.sender_side === party.side || message.kind === "SYSTEM") {
          throw invalid("targetId", "not_reportable");
        }
        return {
          capturedAt,
          conversation: {
            id: message.conversation_id,
            companyId: message.company_id,
            candidateUserId: message.candidate_user_id,
          },
          message: evidenceOf(message),
        };
      }
      case "VIDEO_CV": {
        // Signalement d'un CV vidéo du fil : entreprise uniquement, candidat visible par elle (Lot 3.H).
        if (party.side !== "COMPANY") throw invalid("targetType", "not_allowed");
        const candidate = await this.discovery.find(
          party.companyId,
          party.userId,
          input.targetId,
          db,
        );
        if (candidate === undefined) throw notFound();
        return {
          capturedAt,
          companyId: party.companyId,
          candidateUserId: candidate.candidate_user_id,
          videoCv: {
            id: candidate.video_cv_id,
            title: candidate.video_title,
            durationMs: candidate.duration_ms,
            publishedAt: candidate.published_at.toISOString(),
          },
        };
      }
      case "SPEED_MEETING": {
        // Signalement d'un Speed Meeting (Lot 9) : candidat uniquement, événement visible ou lié à lui.
        if (party.side !== "CANDIDATE") throw invalid("targetType", "not_allowed");
        const meeting = await this.repository.reportableSpeedMeeting(
          db,
          party.userId,
          input.targetId,
        );
        if (meeting === undefined) throw notFound();
        return {
          capturedAt,
          companyId: meeting.company_id,
          speedMeeting: {
            id: meeting.id,
            title: meeting.title,
            startsAt: meeting.starts_at.toISOString(),
            mode: meeting.mode,
          },
        };
      }
      case "JOB_OFFER": {
        // Offre, entreprise et annonce (§7.5, §10) : candidat uniquement, objet qui lui est visible.
        if (party.side !== "CANDIDATE") throw invalid("targetType", "not_allowed");
        const job = await this.repository.reportableJob(db, party.userId, input.targetId);
        if (job === undefined) throw notFound();
        return {
          capturedAt,
          companyId: job.company_id,
          jobOffer: { id: job.id, title: job.title, status: job.status },
        };
      }
      case "COMPANY": {
        if (party.side !== "CANDIDATE") throw invalid("targetType", "not_allowed");
        const company = await this.repository.reportableCompany(db, party.userId, input.targetId);
        if (company === undefined) throw notFound();
        return {
          capturedAt,
          companyId: company.id,
          company: {
            id: company.id,
            name: company.name,
            verificationStatus: company.verification_status,
          },
        };
      }
      case "LIVE_EVENT": {
        // Direct visible par l'auteur du signalement : titre, présentateur et derniers messages du chat (§9.1).
        const viewer: LiveViewer =
          party.side === "CANDIDATE"
            ? { side: "CANDIDATE", userId: party.userId }
            : {
                side: "RECRUITER",
                userId: party.userId,
                companyId: party.companyId,
                verified:
                  (await this.company.verificationStatus(party.companyId, db)) === "VERIFIED",
              };
        const event = await this.liveEvents.find(viewer, input.targetId, db);
        if (event === undefined) throw notFound();
        const messages = (
          await this.liveEvents.messages(event.id, { includeHidden: true }, db)
        ).slice(-EVIDENCE_MESSAGES);
        return {
          capturedAt,
          ...(event.company_id === null ? {} : { companyId: event.company_id }),
          liveEvent: {
            id: event.id,
            kind: event.host_kind === "CANDIDATE" ? "PITCH" : "EVENT",
            title: event.title,
            description: event.description,
            status: event.status,
            hostUserId: event.host_user_id,
            companyId: event.company_id,
          },
          messages: messages.map((m) => ({
            id: m.id,
            authorUserId: m.author_user_id,
            body: m.body,
            createdAt: m.created_at.toISOString(),
            hidden: m.hidden_at !== null,
          })),
        };
      }
      case "CAMPAIGN": {
        if (party.side !== "CANDIDATE") throw invalid("targetType", "not_allowed");
        const campaign = await this.repository.reportableCampaign(db, party.userId, input.targetId);
        if (campaign === undefined) throw notFound();
        return {
          capturedAt,
          companyId: campaign.company_id,
          campaign: {
            id: campaign.id,
            title: campaign.title,
            body: campaign.body,
            kind: campaign.kind,
            sponsored: campaign.sponsored,
            endsAt: campaign.ends_at.toISOString(),
          },
        };
      }
    }
  }

  // Outils.

  /** Contrôles d'envoi, conversation verrouillée : relation et blocage, puis limites anti-spam (O-047). */
  private async checkCanSend(db: pg.PoolClient, party: Party, id: string): Promise<void> {
    // Entreprise refusée ou restreinte (Lot 3.K) : plus d'envoi de son côté (403) ; lecture conservée.
    if (party.side === "COMPANY") await this.company.assertNotRestricted(party.companyId, db);
    await this.repository.lock(db, id);
    const row = await this.repository.find(party, id, db);
    if (row === undefined) throw notFound();
    const reason = stateOf(row);
    if (reason !== null) throw conflict("conversation", CLOSED_CODES[reason]);
    const settings = await this.repository.settings(db);
    if (settings.max_messages_per_minute !== null) {
      const usage = await this.repository.usage(db, "messages", party.userId, "1 minute");
      if (usage.used >= settings.max_messages_per_minute) {
        throw tooMany("message_rate_limit", usage.retryAfterSeconds);
      }
    }
    if (settings.max_unanswered_messages !== null) {
      const exchange = await this.repository.exchange(db, id, party.side);
      if (exchange.theirs === 0 && exchange.mine >= settings.max_unanswered_messages) {
        throw conflict("conversation", "awaiting_reply");
      }
    }
  }

  private async mustFind(party: Party, id: string): Promise<ConversationRow> {
    const row = await this.repository.find(party, id);
    if (row === undefined) throw notFound();
    return row;
  }

  private async view(party: Party, id: string): Promise<ConversationView> {
    return conversationView(await this.mustFind(party, id), party);
  }

  private async messageOf(party: Party, id: string, messageId: string): Promise<MessageView> {
    const row = await this.repository.message(id, messageId);
    if (row === undefined) throw notFound();
    return messageView(row, party.side);
  }

  private requireStorage(): MediaStorage {
    if (this.storage === null) {
      throw new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, {
        errors: [{ path: "", code: "storage_unavailable" }],
      });
    }
    return this.storage;
  }
}
