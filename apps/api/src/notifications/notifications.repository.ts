import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { after } from "../candidate-jobs/candidate-jobs.repository.js";
import type { ApplicationStatus } from "../candidate-jobs/candidate-jobs.schemas.js";
import { CURSOR_AT } from "../candidate-jobs/pagination.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { Queryable } from "../recruiter/company.repository.js";
import type {
  DeviceInput,
  NotificationsQuery,
  NotificationType,
  PushPlatform,
} from "./notifications.schemas.js";

export interface NotificationRow {
  id: string;
  type: NotificationType;
  data: {
    count?: number;
    status?: string;
    kind?: string;
    decision?: string;
    title?: string;
    body?: string;
    reason?: string;
    label?: string;
    addedToProfile?: boolean;
  };
  read_at: Date | null;
  notified_at: Date;
  conversation_id: string | null;
  application_id: string | null;
  invitation_id: string | null;
  video_cv_id: string | null;
  report_id: string | null;
  speed_meeting_id: string | null;
  speed_meeting: { title: string; startsAt: string; urgent: boolean } | null;
  job_offer_id: string | null;
  job_title: string | null;
  company_name: string | null;
  candidate_name: string | null;
  application_status: ApplicationStatus | null;
}

export interface PendingPush {
  id: string;
  user_id: string;
  type: NotificationType;
  data: { kind?: string; title?: string; body?: string; count?: number };
  conversation_id: string | null;
  invitation_id: string | null;
  speed_meeting_id: string | null;
  push_attempts: number;
  /** Push accepté par l'utilisateur pour cette catégorie (§5, Lot 10). */
  push_allowed: boolean;
}

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

/**
 * Notifications du compte `$1`, avec l'offre, l'entreprise et le candidat concernés (candidature, invitation ou
 * conversation liée). La candidature est celle du fil (même candidat, même offre).
 */
const SELECT = (
  extra = "",
) => `SELECT n.id, n.type, n.data, n.read_at, n.notified_at, n.conversation_id,
    n.application_id, n.invitation_id, n.video_cv_id, n.report_id, n.speed_meeting_id, n.job_offer_id,
    CASE WHEN sm.id IS NULL THEN NULL ELSE json_build_object('title', sm.title,
      'startsAt', to_char(sm.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'urgent', sm.urgent) END AS speed_meeting,
    j.title AS job_title, coalesce(co.name, nc.name, smc.name) AS company_name,
    (p.first_name || ' ' || p.last_name) AS candidate_name, ap.status AS application_status${extra}
  FROM notifications n
    LEFT JOIN applications a ON a.id = n.application_id
    LEFT JOIN invitations i ON i.id = n.invitation_id
    LEFT JOIN conversations c ON c.id = n.conversation_id
    LEFT JOIN job_offers j ON j.id = coalesce(n.job_offer_id, a.job_offer_id, i.job_offer_id, c.job_offer_id)
    LEFT JOIN companies co ON co.id = j.company_id
    LEFT JOIN companies nc ON nc.id = n.company_id
    LEFT JOIN speed_meetings sm ON sm.id = n.speed_meeting_id
    LEFT JOIN companies smc ON smc.id = sm.company_id
    LEFT JOIN candidate_profiles p ON p.user_id = coalesce(a.user_id, i.candidate_user_id, c.candidate_user_id)
    LEFT JOIN applications ap ON ap.user_id = p.user_id AND ap.job_offer_id = j.id`;

/** Notifications et appareils push (Lot 3.J). Toute lecture est filtrée par le compte de la session. */
@Injectable()
export class NotificationsRepository {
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

  async list(userId: string, query: NotificationsQuery): Promise<Paged<NotificationRow>[]> {
    const params: unknown[] = [userId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["n.user_id = $1"];
    if (query.unreadOnly) conditions.push("n.read_at IS NULL");
    if (query.cursor !== undefined)
      conditions.push(after("n.notified_at", "n.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<NotificationRow>>(
      `${SELECT(`, ${CURSOR_AT("n.notified_at")} AS cursor_at, n.id AS cursor_id`)}
       WHERE ${conditions.join(" AND ")}
       ORDER BY n.notified_at DESC, n.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  async find(userId: string, id: string): Promise<NotificationRow | undefined> {
    const { rows } = await this.pool.query<NotificationRow>(
      `${SELECT()} WHERE n.user_id = $1 AND n.id = $2`,
      [userId, id],
    );
    return rows[0];
  }

  async unread(
    userId: string,
  ): Promise<{ unread: number; unread_messages: number; unread_speed_meetings: number }> {
    const { rows } = await this.pool.query<{
      unread: number;
      unread_messages: number;
      unread_speed_meetings: number;
    }>(
      `SELECT count(*)::int AS unread, count(*) FILTER (WHERE type = 'MESSAGE')::int AS unread_messages,
         count(*) FILTER (WHERE type = 'SPEED_MEETING')::int AS unread_speed_meetings
       FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [userId],
    );
    return rows[0] ?? { unread: 0, unread_messages: 0, unread_speed_meetings: 0 };
  }

  /** Lue (idempotent) ; `false` si la notification n'est pas celle du compte. */
  async markRead(userId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "UPDATE notifications SET read_at = coalesce(read_at, now()) WHERE id = $1 AND user_id = $2",
      [id, userId],
    );
    return rowCount === 1;
  }

  async markAllRead(userId: string): Promise<void> {
    await this.pool.query(
      "UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL",
      [userId],
    );
  }

  // Appareils.

  /** Enregistre l'appareil pour la session ; un jeton déjà connu est réattribué (changement de compte). */
  async registerDevice(userId: string, sessionId: string, device: DeviceInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO push_devices (user_id, session_id, platform, token) VALUES ($1, $2, $3, $4)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id,
         platform = EXCLUDED.platform`,
      [userId, sessionId, device.platform, device.token],
    );
  }

  async removeDevice(userId: string, token: string): Promise<void> {
    await this.pool.query("DELETE FROM push_devices WHERE user_id = $1 AND token = $2", [
      userId,
      token,
    ]);
  }

  // File d'envoi push.

  /** Notifications à envoyer, verrouillées (plusieurs processus ne traitent jamais la même). */
  async lockPending(db: Queryable, limit: number): Promise<PendingPush[]> {
    const { rows } = await db.query<PendingPush>(
      `SELECT n.id, n.user_id, n.type, n.data, n.conversation_id, n.invitation_id, n.speed_meeting_id,
         n.push_attempts, CASE n.type WHEN 'MESSAGE' THEN u.push_messages WHEN 'INVITATION' THEN u.push_invitations
           WHEN 'SPEED_MEETING' THEN u.push_speed_meetings ELSE true END AS push_allowed
       FROM notifications n JOIN users u ON u.id = n.user_id
       WHERE n.push_status = 'PENDING' ORDER BY n.notified_at LIMIT $1 FOR UPDATE OF n SKIP LOCKED`,
      [limit],
    );
    return rows;
  }

  /** Appareils du compte dont la session est active (déconnexion, expiration : plus aucun envoi). */
  async activeDevices(
    db: Queryable,
    userId: string,
  ): Promise<{ platform: PushPlatform; token: string }[]> {
    const { rows } = await db.query<{ platform: PushPlatform; token: string }>(
      `SELECT d.platform, d.token FROM push_devices d JOIN sessions s ON s.id = d.session_id
       WHERE d.user_id = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
      [userId],
    );
    return rows;
  }

  async setPushStatus(
    db: Queryable,
    id: string,
    status: "NONE" | "SENT" | "FAILED" | "PENDING",
    attempted: boolean,
  ): Promise<void> {
    await db.query(
      `UPDATE notifications SET push_status = $2, push_attempts = push_attempts + CASE WHEN $3 THEN 1 ELSE 0 END
       WHERE id = $1`,
      [id, status, attempted],
    );
  }
}
