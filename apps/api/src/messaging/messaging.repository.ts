import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { CANDIDATE_VISIBLE_CAMPAIGN } from "../campaigns/campaigns.service.js";
import { after, OPEN_JOB } from "../candidate-jobs/candidate-jobs.repository.js";
import type { ApplicationStatus } from "../candidate-jobs/candidate-jobs.schemas.js";
import { CURSOR_AT } from "../candidate-jobs/pagination.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { InvitationKind, InvitationStatus } from "../invitations/invitations.schemas.js";
import type { Queryable } from "../recruiter/company.repository.js";
import { VISIBLE_TO_CANDIDATE } from "../speed-meetings/speed-meetings.repository.js";
import type {
  ConversationsQuery,
  MessageKind,
  MessagesQuery,
  ReportCategory,
  ReportTarget,
  Side,
  SystemEvent,
} from "./messaging.schemas.js";

/**
 * Partie connectée : le candidat (son compte), ou l'entreprise (retrouvée par le service à partir du compte du
 * recruteur, `company_members`). Jamais un identifiant fourni par le client.
 */
export type Party =
  { side: "CANDIDATE"; userId: string } | { side: "COMPANY"; userId: string; companyId: string };

export interface ConversationRow {
  id: string;
  company_id: string;
  candidate_user_id: string;
  job_offer_id: string;
  job_title: string;
  company_name: string;
  first_name: string;
  last_name: string;
  headline: string | null;
  application_id: string | null;
  application_status: ApplicationStatus | null;
  invitation_id: string | null;
  invitation_status: InvitationStatus | null;
  opened_by: Side;
  archived: boolean;
  blocked_by_me: boolean;
  blocked_by_other: boolean;
  unread_count: number;
  last_message: {
    kind: MessageKind;
    sender_side: Side | null;
    excerpt: string | null;
    attachment_filename: string | null;
    system_event: SystemEvent | null;
    created_at: string;
  } | null;
  last_activity_at: Date;
  created_at: Date;
}

export interface MessageRow {
  id: string;
  kind: MessageKind;
  sender_side: Side | null;
  body: string | null;
  system_event: SystemEvent | null;
  /** Statut de la candidature (APPLICATION_STATUS), type et statut de l'invitation (INVITATION_*). */
  system_data: { status?: string; kind?: InvitationKind } | null;
  attachment_key: string | null;
  attachment_mime: string | null;
  attachment_size_bytes: number | null;
  attachment_filename: string | null;
  created_at: Date;
}

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

/** Filtre « conversation de la partie » (paramètres `$1` : compte ou entreprise). */
const OWNED = (party: Party) =>
  party.side === "CANDIDATE" ? "c.candidate_user_id = $1" : "c.company_id = $1";
const ownerValue = (party: Party) => (party.side === "CANDIDATE" ? party.userId : party.companyId);

/**
 * Conversation vue par la partie `$1` (filtre), le compte `$2` (état propre : lu, archivé) et le côté `$3`. La
 * candidature est celle du fil (même candidat, même offre), qu'elle ait ouvert la conversation ou non.
 */
const SELECT = (extra = "") => `SELECT c.id, c.company_id, c.candidate_user_id, c.job_offer_id,
    j.title AS job_title, co.name AS company_name, p.first_name, p.last_name, p.headline,
    a.id AS application_id, a.status AS application_status,
    c.invitation_id, i.status AS invitation_status, c.opened_by,
    (cp.archived_at IS NOT NULL) AS archived,
    EXISTS (SELECT 1 FROM blocks b WHERE b.candidate_user_id = c.candidate_user_id AND b.company_id = c.company_id
      AND b.blocked_by = $3) AS blocked_by_me,
    EXISTS (SELECT 1 FROM blocks b WHERE b.candidate_user_id = c.candidate_user_id AND b.company_id = c.company_id
      AND b.blocked_by <> $3) AS blocked_by_other,
    (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.kind <> 'SYSTEM'
      AND m.sender_side <> $3 AND (cp.last_read_at IS NULL OR m.created_at > cp.last_read_at)) AS unread_count,
    (SELECT row_to_json(lm) FROM (SELECT m.kind, m.sender_side, left(m.body, 140) AS excerpt,
       m.attachment_filename, m.system_event, m.created_at FROM messages m WHERE m.conversation_id = c.id
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS lm) AS last_message,
    c.last_activity_at, c.created_at${extra}
  FROM conversations c
    JOIN job_offers j ON j.id = c.job_offer_id
    JOIN companies co ON co.id = c.company_id
    JOIN candidate_profiles p ON p.user_id = c.candidate_user_id
    LEFT JOIN applications a ON a.user_id = c.candidate_user_id AND a.job_offer_id = c.job_offer_id
    LEFT JOIN invitations i ON i.id = c.invitation_id
    LEFT JOIN conversation_participants cp ON cp.conversation_id = c.id AND cp.user_id = $2`;

const MESSAGE_COLUMNS = `m.id, m.kind, m.sender_side, m.body, m.system_event, m.system_data, m.attachment_key,
    m.attachment_mime, m.attachment_size_bytes, m.attachment_filename, m.created_at`;

/**
 * Messagerie (Lot 3.J). Toute lecture est filtrée par la partie issue de la session (compte du candidat ou
 * entreprise du recruteur). Notifications et messages système : déclencheurs de la base (migration du Lot 3.J).
 */
@Injectable()
export class MessagingRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async transaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  // Conversations.

  async find(
    party: Party,
    id: string,
    db: Queryable = this.pool,
  ): Promise<ConversationRow | undefined> {
    const { rows } = await db.query<ConversationRow>(
      `${SELECT()} WHERE ${OWNED(party)} AND c.id = $4`,
      [ownerValue(party), party.userId, party.side, id],
    );
    return rows[0];
  }

  async list(party: Party, query: ConversationsQuery): Promise<Paged<ConversationRow>[]> {
    const params: unknown[] = [ownerValue(party), party.userId, party.side, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = [
      OWNED(party),
      query.archived ? "cp.archived_at IS NOT NULL" : "cp.archived_at IS NULL",
    ];
    if (query.cursor !== undefined) {
      conditions.push(after("c.last_activity_at", "c.id", query.cursor, add));
    }
    const { rows } = await this.pool.query<Paged<ConversationRow>>(
      `${SELECT(`, ${CURSOR_AT("c.last_activity_at")} AS cursor_at, c.id AS cursor_id`)}
       WHERE ${conditions.join(" AND ")}
       ORDER BY c.last_activity_at DESC, c.id DESC LIMIT $4`,
      params,
    );
    return rows;
  }

  /** Conversation existante du fil (candidat, entreprise, offre). */
  async findThread(
    db: Queryable,
    thread: { companyId: string; candidateUserId: string; jobOfferId: string },
  ): Promise<string | undefined> {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM conversations WHERE company_id = $1 AND candidate_user_id = $2 AND job_offer_id = $3`,
      [thread.companyId, thread.candidateUserId, thread.jobOfferId],
    );
    return rows[0]?.id;
  }

  async insert(
    db: Queryable,
    conversation: {
      companyId: string;
      candidateUserId: string;
      jobOfferId: string;
      applicationId: string | null;
      invitationId: string | null;
      openedBy: Side;
      openedByUserId: string;
    },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO conversations (company_id, candidate_user_id, job_offer_id, application_id, invitation_id,
         opened_by, opened_by_user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        conversation.companyId,
        conversation.candidateUserId,
        conversation.jobOfferId,
        conversation.applicationId,
        conversation.invitationId,
        conversation.openedBy,
        conversation.openedByUserId,
      ],
    );
    return rows[0]?.id ?? "";
  }

  /** Rattache la candidature (ou l'invitation) à une conversation existante qui n'en avait pas. */
  async attachOrigin(
    db: Queryable,
    id: string,
    origin: { applicationId: string | null; invitationId: string | null },
  ): Promise<void> {
    await db.query(
      `UPDATE conversations SET application_id = coalesce(application_id, $2),
         invitation_id = coalesce(invitation_id, $3) WHERE id = $1`,
      [id, origin.applicationId, origin.invitationId],
    );
  }

  /** Conversation verrouillée (envois sérialisés par conversation). */
  async lock(db: Queryable, id: string): Promise<void> {
    await db.query("SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE", [id]);
  }

  // Relation légitime (§9.1).

  /** Candidature du candidat connecté, avec l'entreprise de l'offre ; `undefined` sinon. */
  async candidateApplication(
    db: Queryable,
    candidateUserId: string,
    applicationId: string,
  ): Promise<
    { id: string; job_offer_id: string; company_id: string; status: ApplicationStatus } | undefined
  > {
    const { rows } = await db.query<{
      id: string;
      job_offer_id: string;
      company_id: string;
      status: ApplicationStatus;
    }>(
      `SELECT a.id, a.job_offer_id, j.company_id, a.status FROM applications a
         JOIN job_offers j ON j.id = a.job_offer_id
       WHERE a.id = $1 AND a.user_id = $2 FOR SHARE OF a`,
      [applicationId, candidateUserId],
    );
    return rows[0];
  }

  /** Candidature reçue par l'entreprise (offre de l'entreprise) ; `undefined` sinon. */
  async companyApplication(
    db: Queryable,
    companyId: string,
    applicationId: string,
  ): Promise<
    { id: string; job_offer_id: string; user_id: string; status: ApplicationStatus } | undefined
  > {
    const { rows } = await db.query<{
      id: string;
      job_offer_id: string;
      user_id: string;
      status: ApplicationStatus;
    }>(
      `SELECT a.id, a.job_offer_id, a.user_id, a.status FROM applications a
         JOIN job_offers j ON j.id = a.job_offer_id
       WHERE a.id = $1 AND j.company_id = $2 FOR SHARE OF a`,
      [applicationId, companyId],
    );
    return rows[0];
  }

  /** Invitation envoyée par l'entreprise ; `undefined` sinon. */
  async companyInvitation(
    db: Queryable,
    companyId: string,
    invitationId: string,
  ): Promise<
    | {
        id: string;
        job_offer_id: string;
        candidate_user_id: string;
        status: InvitationStatus;
        application_status: ApplicationStatus | null;
        application_id: string | null;
      }
    | undefined
  > {
    const { rows } = await db.query<{
      id: string;
      job_offer_id: string;
      candidate_user_id: string;
      status: InvitationStatus;
      application_status: ApplicationStatus | null;
      application_id: string | null;
    }>(
      `SELECT i.id, i.job_offer_id, i.candidate_user_id, i.status, a.status AS application_status,
         a.id AS application_id
       FROM invitations i
         LEFT JOIN applications a ON a.user_id = i.candidate_user_id AND a.job_offer_id = i.job_offer_id
       WHERE i.id = $1 AND i.company_id = $2 FOR SHARE OF i`,
      [invitationId, companyId],
    );
    return rows[0];
  }

  /** Blocage dans un sens ou dans l'autre entre ce candidat et cette entreprise. */
  async blockState(
    db: Queryable,
    candidateUserId: string,
    companyId: string,
    side: Side,
  ): Promise<{ byMe: boolean; byOther: boolean }> {
    const { rows } = await db.query<{ blocked_by: Side }>(
      "SELECT blocked_by FROM blocks WHERE candidate_user_id = $1 AND company_id = $2",
      [candidateUserId, companyId],
    );
    return {
      byMe: rows.some((row) => row.blocked_by === side),
      byOther: rows.some((row) => row.blocked_by !== side),
    };
  }

  async block(
    db: Queryable,
    block: { candidateUserId: string; companyId: string; side: Side; userId: string },
  ): Promise<void> {
    await db.query(
      `INSERT INTO blocks (candidate_user_id, company_id, blocked_by, created_by_user_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [block.candidateUserId, block.companyId, block.side, block.userId],
    );
  }

  async unblock(
    db: Queryable,
    candidateUserId: string,
    companyId: string,
    side: Side,
  ): Promise<void> {
    await db.query(
      "DELETE FROM blocks WHERE candidate_user_id = $1 AND company_id = $2 AND blocked_by = $3",
      [candidateUserId, companyId, side],
    );
  }

  // Limites anti-spam (O-047, valeurs provisoires).

  async settings(db: Queryable = this.pool): Promise<{
    max_messages_per_minute: number | null;
    max_unanswered_messages: number | null;
    max_new_conversations_per_day: number | null;
    max_reports_per_day: number | null;
  }> {
    const { rows } = await db.query<{
      max_messages_per_minute: number | null;
      max_unanswered_messages: number | null;
      max_new_conversations_per_day: number | null;
      max_reports_per_day: number | null;
    }>(
      `SELECT max_messages_per_minute, max_unanswered_messages, max_new_conversations_per_day, max_reports_per_day
       FROM messaging_settings`,
    );
    return (
      rows[0] ?? {
        max_messages_per_minute: null,
        max_unanswered_messages: null,
        max_new_conversations_per_day: null,
        max_reports_per_day: null,
      }
    );
  }

  /** Éléments créés par ce compte sur la fenêtre glissante, et délai avant qu'une place se libère. */
  async usage(
    db: Queryable,
    what: "messages" | "conversations" | "reports",
    userId: string,
    window: "1 minute" | "24 hours",
  ): Promise<{ used: number; retryAfterSeconds: number }> {
    const [table, column] =
      what === "messages"
        ? ["messages", "sender_user_id"]
        : what === "conversations"
          ? ["conversations", "opened_by_user_id"]
          : ["reports", "reporter_user_id"];
    const { rows } = await db.query<{ used: number; retry_after_seconds: number | null }>(
      `SELECT count(*)::int AS used,
         ceil(extract(epoch FROM (min(created_at) + interval '${window}' - now())))::int AS retry_after_seconds
       FROM ${table} WHERE ${column} = $1 AND created_at > now() - interval '${window}'`,
      [userId],
    );
    const row = rows[0];
    return { used: row?.used ?? 0, retryAfterSeconds: Math.max(1, row?.retry_after_seconds ?? 1) };
  }

  /** Messages déjà envoyés par une partie, et par l'autre, dans la conversation (hors messages système). */
  async exchange(
    db: Queryable,
    conversationId: string,
    side: Side,
  ): Promise<{ mine: number; theirs: number }> {
    const { rows } = await db.query<{ mine: number; theirs: number }>(
      `SELECT count(*) FILTER (WHERE sender_side = $2)::int AS mine,
         count(*) FILTER (WHERE sender_side <> $2)::int AS theirs
       FROM messages WHERE conversation_id = $1 AND kind <> 'SYSTEM'`,
      [conversationId, side],
    );
    return rows[0] ?? { mine: 0, theirs: 0 };
  }

  // Messages.

  async insertMessage(
    db: Queryable,
    message: {
      conversationId: string;
      side: Side;
      userId: string;
      body: string | null;
      attachment: {
        key: string;
        mimeType: string;
        sizeBytes: number;
        filename: string;
        sha256: string;
      } | null;
    },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO messages (conversation_id, kind, sender_side, sender_user_id, body, attachment_key,
         attachment_mime, attachment_size_bytes, attachment_filename, attachment_sha256)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        message.conversationId,
        message.attachment === null ? "TEXT" : "ATTACHMENT",
        message.side,
        message.userId,
        message.body,
        message.attachment?.key ?? null,
        message.attachment?.mimeType ?? null,
        message.attachment?.sizeBytes ?? null,
        message.attachment?.filename ?? null,
        message.attachment?.sha256 ?? null,
      ],
    );
    return rows[0]?.id ?? "";
  }

  async message(
    conversationId: string,
    id: string,
    db: Queryable = this.pool,
  ): Promise<MessageRow | undefined> {
    const { rows } = await db.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE m.conversation_id = $1 AND m.id = $2`,
      [conversationId, id],
    );
    return rows[0];
  }

  /** Messages du plus récent au plus ancien (page suivante : messages plus anciens). */
  async messages(conversationId: string, query: MessagesQuery): Promise<Paged<MessageRow>[]> {
    const params: unknown[] = [conversationId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["m.conversation_id = $1"];
    if (query.cursor !== undefined)
      conditions.push(after("m.created_at", "m.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<MessageRow>>(
      `SELECT ${MESSAGE_COLUMNS}, ${CURSOR_AT("m.created_at")} AS cursor_at, m.id AS cursor_id
       FROM messages m WHERE ${conditions.join(" AND ")}
       ORDER BY m.created_at DESC, m.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  /** Derniers messages d'une conversation (preuve figée d'un signalement). */
  async recentMessages(
    db: Queryable,
    conversationId: string,
    limit: number,
  ): Promise<MessageRow[]> {
    const { rows } = await db.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE m.conversation_id = $1
       ORDER BY m.created_at DESC, m.id DESC LIMIT $2`,
      [conversationId, limit],
    );
    return rows;
  }

  // État propre au compte.

  /** Lecture jusqu'à maintenant ; la notification « nouveau message » de cette conversation est lue aussi. */
  async markRead(db: Queryable, conversationId: string, userId: string): Promise<void> {
    await db.query(
      `INSERT INTO conversation_participants (conversation_id, user_id, last_read_at) VALUES ($1, $2, now())
       ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_at = now()`,
      [conversationId, userId],
    );
    await db.query(
      `UPDATE notifications SET read_at = now()
       WHERE user_id = $2 AND conversation_id = $1 AND type = 'MESSAGE' AND read_at IS NULL`,
      [conversationId, userId],
    );
  }

  async setArchived(
    db: Queryable,
    conversationId: string,
    userId: string,
    archived: boolean,
  ): Promise<void> {
    await db.query(
      `INSERT INTO conversation_participants (conversation_id, user_id, archived_at)
         VALUES ($1, $2, CASE WHEN $3 THEN now() END)
       ON CONFLICT (conversation_id, user_id) DO UPDATE SET archived_at = CASE WHEN $3 THEN now() END`,
      [conversationId, userId, archived],
    );
  }

  /** Ligne d'état créée à la première consultation (la conversation apparaît alors dans la liste active). */
  async ensureParticipant(db: Queryable, conversationId: string, userId: string): Promise<void> {
    await db.query(
      `INSERT INTO conversation_participants (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [conversationId, userId],
    );
  }

  // Signalements.

  /** Speed Meeting signalable par le candidat (Lot 9) : publié, visible ou lié à lui. */
  async reportableSpeedMeeting(
    db: Queryable,
    userId: string,
    meetingId: string,
  ): Promise<
    { id: string; company_id: string; title: string; starts_at: Date; mode: string } | undefined
  > {
    const { rows } = await db.query<{
      id: string;
      company_id: string;
      title: string;
      starts_at: Date;
      mode: string;
    }>(
      `SELECT m.id, m.company_id, m.title, m.starts_at, m.mode FROM speed_meetings m
       WHERE m.id = $2 AND m.status <> 'DRAFT' AND (${VISIBLE_TO_CANDIDATE("m", "$1")}
         OR EXISTS (SELECT 1 FROM speed_meeting_registrations r WHERE r.speed_meeting_id = m.id
           AND r.candidate_user_id = $1))`,
      [userId, meetingId],
    );
    return rows[0];
  }

  /** Offre visible du candidat (comme sa fiche) : ouverte, ou en favori, ou déjà candidatée ; jamais un brouillon. */
  async reportableJob(
    db: Queryable,
    userId: string,
    jobId: string,
  ): Promise<{ id: string; company_id: string; title: string; status: string } | undefined> {
    const { rows } = await db.query<{
      id: string;
      company_id: string;
      title: string;
      status: string;
    }>(
      `SELECT j.id, j.company_id, j.title, j.status FROM job_offers j
       WHERE j.id = $2 AND j.status <> 'DRAFT'
         AND (${OPEN_JOB("j")}
           OR EXISTS (SELECT 1 FROM candidate_job_favorites f WHERE f.job_offer_id = j.id AND f.user_id = $1)
           OR EXISTS (SELECT 1 FROM applications a WHERE a.job_offer_id = j.id AND a.user_id = $1))`,
      [userId, jobId],
    );
    return rows[0];
  }

  /**
   * Entreprise signalable par le candidat : visible des candidats, ou déjà en relation avec lui (candidature,
   * conversation, invitation), y compris s'il l'a bloquée ou si elle a été restreinte depuis.
   */
  async reportableCompany(
    db: Queryable,
    userId: string,
    companyId: string,
  ): Promise<{ id: string; name: string; verification_status: string } | undefined> {
    const { rows } = await db.query<{ id: string; name: string; verification_status: string }>(
      `SELECT c.id, c.name, c.verification_status FROM companies c
       WHERE c.id = $2
         AND (c.verification_status NOT IN ('REJECTED', 'RESTRICTED')
           OR EXISTS (SELECT 1 FROM applications a JOIN job_offers j ON j.id = a.job_offer_id
                      WHERE j.company_id = c.id AND a.user_id = $1)
           OR EXISTS (SELECT 1 FROM conversations cv WHERE cv.company_id = c.id AND cv.candidate_user_id = $1)
           OR EXISTS (SELECT 1 FROM invitations i WHERE i.company_id = c.id AND i.candidate_user_id = $1))`,
      [userId, companyId],
    );
    return rows[0];
  }

  /** Annonce affichée au candidat (mêmes règles que son fil d'annonces). */
  async reportableCampaign(
    db: Queryable,
    userId: string,
    campaignId: string,
  ): Promise<
    | {
        id: string;
        company_id: string;
        title: string;
        body: string;
        kind: string;
        sponsored: boolean;
        ends_at: Date;
      }
    | undefined
  > {
    const { rows } = await db.query<{
      id: string;
      company_id: string;
      title: string;
      body: string;
      kind: string;
      sponsored: boolean;
      ends_at: Date;
    }>(
      `SELECT m.id, m.company_id, m.title, m.body, m.kind, m.sponsored, m.ends_at
       FROM professional_campaigns m JOIN companies c ON c.id = m.company_id
       WHERE m.id = $2 AND ${CANDIDATE_VISIBLE_CAMPAIGN}`,
      [userId, campaignId],
    );
    return rows[0];
  }

  async hasOpenReport(
    db: Queryable,
    userId: string,
    targetType: ReportTarget,
    targetId: string,
  ): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM reports WHERE reporter_user_id = $1 AND target_type = $2 AND target_id = $3
         AND status IN ('OPEN', 'IN_REVIEW')`,
      [userId, targetType, targetId],
    );
    return rowCount === 1;
  }

  async insertReport(
    db: Queryable,
    report: {
      userId: string;
      role: "CANDIDATE" | "RECRUITER";
      targetType: ReportTarget;
      targetId: string;
      category: ReportCategory;
      description: string | null;
      evidence: Record<string, unknown>;
    },
  ): Promise<{ id: string; status: string; created_at: Date }> {
    const { rows } = await db.query<{ id: string; status: string; created_at: Date }>(
      `INSERT INTO reports (reporter_user_id, reporter_role, target_type, target_id, category, description, evidence)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, status, created_at`,
      [
        report.userId,
        report.role,
        report.targetType,
        report.targetId,
        report.category,
        report.description,
        JSON.stringify(report.evidence),
      ],
    );
    const row = rows[0];
    if (row === undefined) throw new Error("signalement non enregistré");
    return row;
  }

  /** Message d'une conversation de la partie (signalement d'un message). */
  async messageOfParty(
    db: Queryable,
    party: Party,
    messageId: string,
  ): Promise<
    | (MessageRow & { conversation_id: string; company_id: string; candidate_user_id: string })
    | undefined
  > {
    const { rows } = await db.query<
      MessageRow & { conversation_id: string; company_id: string; candidate_user_id: string }
    >(
      `SELECT ${MESSAGE_COLUMNS}, c.id AS conversation_id, c.company_id, c.candidate_user_id
       FROM messages m JOIN conversations c ON c.id = m.conversation_id
       WHERE m.id = $2 AND ${OWNED(party)}`,
      [ownerValue(party), messageId],
    );
    return rows[0];
  }
}
