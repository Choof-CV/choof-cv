import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import type { LiveEventInput, LiveEventStatus } from "./live-events.schemas.js";

type Queryable = pg.Pool | pg.PoolClient;

/** Qui regarde : candidat, ou recruteur d'une entreprise (vérifiée ou non). */
export type LiveViewer =
  | { side: "CANDIDATE"; userId: string }
  | { side: "RECRUITER"; userId: string; companyId: string; verified: boolean };

export interface LiveEventRow {
  id: string;
  host_kind: "COMPANY" | "CANDIDATE";
  company_id: string | null;
  candidate_user_id: string | null;
  host_user_id: string;
  title: string;
  description: string | null;
  scheduled_at: Date;
  status: LiveEventStatus;
  started_at: Date | null;
  ended_at: Date | null;
  removal_reason: string | null;
  company_name: string | null;
  first_name: string | null;
  last_name: string | null;
  headline: string | null;
  is_host: boolean;
  banned: boolean;
}

export interface LiveMessageRow {
  id: string;
  body: string;
  created_at: Date;
  hidden_at: Date | null;
  author_user_id: string;
  from_host: boolean;
  author: string | null;
}

const SELECT = `SELECT e.id, e.host_kind, e.company_id, e.candidate_user_id, e.host_user_id, e.title, e.description,
    e.scheduled_at, e.status, e.started_at, e.ended_at, e.removal_reason, c.name AS company_name,
    cp.first_name, cp.last_name, cp.headline`;
const FROM = `FROM live_events e
  LEFT JOIN companies c ON c.id = e.company_id
  LEFT JOIN candidate_profiles cp ON cp.user_id = e.candidate_user_id`;

/**
 * Paramètres `$1` utilisateur, `$2` entreprise du recruteur (NULL pour un candidat), `$3` entreprise vérifiée.
 * Hôte : le candidat de son pitch, ou l'entreprise de son événement. Public :
 *   • événement : candidat, entreprise vérifiée, aucun blocage entre eux ;
 *   • pitch : recruteur d'une entreprise vérifiée, candidat actif, aucun blocage entre eux.
 */
// Toujours vrai ou faux, jamais NULL (une comparaison avec NULL donnerait NULL, lu à tort comme un droit).
const IS_HOST = `(COALESCE(e.candidate_user_id = $1, false) OR COALESCE(e.company_id = $2::uuid, false))`;
const IN_AUDIENCE = `(
  ($2::uuid IS NULL AND e.host_kind = 'COMPANY' AND c.verification_status = 'VERIFIED'
    AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.candidate_user_id = $1 AND b.company_id = e.company_id))
  OR ($2::uuid IS NOT NULL AND $3::boolean AND e.host_kind = 'CANDIDATE'
    AND EXISTS (SELECT 1 FROM users u WHERE u.id = e.candidate_user_id AND u.status = 'ACTIVE')
    AND NOT EXISTS (SELECT 1 FROM blocks b
      WHERE b.candidate_user_id = e.candidate_user_id AND b.company_id = $2::uuid))
)`;
const VISIBLE_TO_AUDIENCE = `e.status IN ('SCHEDULED', 'LIVE', 'ENDED')`;
const FLAGS = `, ${IS_HOST} AS is_host,
  EXISTS (SELECT 1 FROM live_event_bans lb WHERE lb.event_id = e.id AND lb.user_id = $1) AS banned`;

const params = (viewer: LiveViewer) => [
  viewer.userId,
  viewer.side === "RECRUITER" ? viewer.companyId : null,
  viewer.side === "RECRUITER" ? viewer.verified : false,
];

@Injectable()
export class LiveEventsRepository {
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

  async create(
    host:
      | { kind: "COMPANY"; companyId: string; userId: string }
      | { kind: "CANDIDATE"; userId: string },
    input: LiveEventInput,
  ): Promise<string> {
    const { rows } = await this.pool.query<{ id: string }>(
      `INSERT INTO live_events (host_kind, company_id, candidate_user_id, host_user_id, title, description,
         scheduled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        host.kind,
        host.kind === "COMPANY" ? host.companyId : null,
        host.kind === "CANDIDATE" ? host.userId : null,
        host.userId,
        input.title,
        input.description,
        input.scheduledAt,
      ],
    );
    return rows[0]?.id ?? "";
  }

  /** Direct visible par ce lecteur (hôte, ou public selon les règles ci-dessus). */
  async find(
    viewer: LiveViewer,
    id: string,
    db: Queryable = this.pool,
  ): Promise<LiveEventRow | undefined> {
    const { rows } = await db.query<LiveEventRow>(
      `${SELECT}${FLAGS} ${FROM}
       WHERE e.id = $4 AND (${IS_HOST} OR (${IN_AUDIENCE} AND ${VISIBLE_TO_AUDIENCE}))`,
      [...params(viewer), id],
    );
    return rows[0];
  }

  /** Directs à venir ou en cours pour ce public (en cours d'abord). */
  async feed(viewer: LiveViewer): Promise<LiveEventRow[]> {
    const { rows } = await this.pool.query<LiveEventRow>(
      `${SELECT}${FLAGS} ${FROM}
       WHERE ${IN_AUDIENCE} AND e.status IN ('SCHEDULED', 'LIVE')
         AND (e.status = 'LIVE' OR e.scheduled_at > now() - interval '6 hours')
       ORDER BY (e.status = 'LIVE') DESC, e.scheduled_at, e.id LIMIT 50`,
      params(viewer),
    );
    return rows;
  }

  /** Directs dont ce lecteur est l'hôte (candidat : ses pitchs ; recruteur : ceux de son entreprise). */
  async mine(viewer: LiveViewer): Promise<LiveEventRow[]> {
    const { rows } = await this.pool.query<LiveEventRow>(
      `${SELECT}${FLAGS} ${FROM} WHERE ${IS_HOST} AND $3::boolean IS NOT NULL
       ORDER BY e.scheduled_at DESC, e.id LIMIT 50`,
      params(viewer),
    );
    return rows;
  }

  async lock(
    db: Queryable,
    id: string,
  ): Promise<{ status: LiveEventStatus; scheduled_at: Date } | undefined> {
    const { rows } = await db.query<{ status: LiveEventStatus; scheduled_at: Date }>(
      "SELECT status, scheduled_at FROM live_events WHERE id = $1 FOR UPDATE",
      [id],
    );
    return rows[0];
  }

  async setStatus(db: Queryable, id: string, status: LiveEventStatus): Promise<void> {
    await db.query(
      `UPDATE live_events SET status = $2,
         started_at = CASE WHEN $2 = 'LIVE' THEN now() ELSE started_at END,
         ended_at = CASE WHEN $2 = 'ENDED' THEN now() ELSE ended_at END
       WHERE id = $1`,
      [id, status],
    );
  }

  async remove(db: Queryable, id: string, reason: string): Promise<void> {
    await db.query(
      `UPDATE live_events SET status = 'REMOVED', removal_reason = $2, removed_at = now(),
         ended_at = CASE WHEN started_at IS NULL THEN ended_at ELSE COALESCE(ended_at, now()) END
       WHERE id = $1`,
      [id, reason],
    );
  }

  async recordDecision(
    db: Queryable,
    entry: { id: string; reason: string; userId: string; role: string },
  ): Promise<void> {
    await db.query(
      `INSERT INTO moderation_decisions (object_type, object_id, decision, reason, moderator_user_id, moderator_role)
       VALUES ('LIVE_EVENT', $1, 'REMOVE', $2, $3, $4)`,
      [entry.id, entry.reason, entry.userId, entry.role],
    );
  }

  // Chat.

  async messages(
    eventId: string,
    options: { after?: string | undefined; includeHidden: boolean },
    db: Queryable = this.pool,
  ): Promise<LiveMessageRow[]> {
    const { rows } = await db.query<LiveMessageRow>(
      `SELECT m.id, m.body, m.created_at, m.hidden_at, m.author_user_id,
         (m.author_user_id = e.host_user_id OR EXISTS (SELECT 1 FROM company_members cm
            WHERE cm.company_id = e.company_id AND cm.user_id = m.author_user_id)) AS from_host,
         COALESCE(co.name, ap.first_name || ' ' || left(ap.last_name, 1) || '.') AS author
       FROM live_event_messages m
       JOIN live_events e ON e.id = m.event_id
       LEFT JOIN candidate_profiles ap ON ap.user_id = m.author_user_id
       LEFT JOIN company_members am ON am.user_id = m.author_user_id
       LEFT JOIN companies co ON co.id = am.company_id
       WHERE m.event_id = $1 AND ($2::timestamptz IS NULL OR m.created_at > $2::timestamptz)
         AND ($3::boolean OR m.hidden_at IS NULL)
       ORDER BY m.created_at, m.id LIMIT 200`,
      [eventId, options.after ?? null, options.includeHidden],
    );
    return rows;
  }

  async lastMessageAt(db: Queryable, eventId: string, userId: string): Promise<Date | null> {
    const { rows } = await db.query<{ at: Date | null }>(
      "SELECT max(created_at) AS at FROM live_event_messages WHERE event_id = $1 AND author_user_id = $2",
      [eventId, userId],
    );
    return rows[0]?.at ?? null;
  }

  async addMessage(db: Queryable, eventId: string, userId: string, body: string): Promise<void> {
    await db.query(
      "INSERT INTO live_event_messages (event_id, author_user_id, body) VALUES ($1, $2, $3)",
      [eventId, userId, body],
    );
  }

  async messageAuthor(eventId: string, messageId: string): Promise<string | undefined> {
    const { rows } = await this.pool.query<{ author_user_id: string }>(
      "SELECT author_user_id FROM live_event_messages WHERE event_id = $1 AND id = $2",
      [eventId, messageId],
    );
    return rows[0]?.author_user_id;
  }

  async hideMessage(eventId: string, messageId: string): Promise<void> {
    await this.pool.query(
      "UPDATE live_event_messages SET hidden_at = COALESCE(hidden_at, now()) WHERE event_id = $1 AND id = $2",
      [eventId, messageId],
    );
  }

  /** Exclusion : plus de vidéo ni de chat ; ses messages sont masqués (conservés pour les signalements). */
  async ban(db: Queryable, eventId: string, userId: string): Promise<void> {
    await db.query(
      "INSERT INTO live_event_bans (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [eventId, userId],
    );
    await db.query(
      `UPDATE live_event_messages SET hidden_at = COALESCE(hidden_at, now())
       WHERE event_id = $1 AND author_user_id = $2`,
      [eventId, userId],
    );
  }

  // Administration.

  async adminList(
    status: LiveEventStatus | undefined,
    id?: string,
  ): Promise<(LiveEventRow & { open_reports: number; message_count: number })[]> {
    const { rows } = await this.pool.query<
      LiveEventRow & { open_reports: number; message_count: number }
    >(
      `${SELECT}, false AS is_host, false AS banned,
         (SELECT count(*)::int FROM reports r WHERE r.target_type = 'LIVE_EVENT' AND r.target_id = e.id
            AND r.status IN ('OPEN', 'IN_REVIEW')) AS open_reports,
         (SELECT count(*)::int FROM live_event_messages m WHERE m.event_id = e.id) AS message_count
       ${FROM} WHERE ($1::text IS NULL OR e.status = $1) AND ($2::uuid IS NULL OR e.id = $2::uuid)
       ORDER BY e.scheduled_at DESC, e.id LIMIT 200`,
      [status ?? null, id ?? null],
    );
    return rows;
  }
}
