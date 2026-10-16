import { IdentityAdministrationStore } from "../identity-administration.store.js";
import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import type { Role } from "../auth/auth.constants.js";
import { after } from "../candidate-jobs/candidate-jobs.repository.js";
import { CURSOR_AT } from "../candidate-jobs/pagination.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { ReportTarget } from "../messaging/messaging.schemas.js";
import type { Queryable } from "../recruiter/company.repository.js";
import type {
  CompaniesQuery,
  Decision,
  DecisionObject,
  ReportsQuery,
  UsersQuery,
  VideosQuery,
} from "./admin.schemas.js";

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };
type Ref = { id: string; labelFr: string } | null;

export interface DecisionRow {
  id: string;
  decision: Decision;
  reason: string | null;
  moderator_role: "ADMIN" | "MODERATOR";
  moderator_user_id: string | null;
  created_at: Date;
}

export interface UserRow {
  id: string;
  role: Role;
  status: "PENDING_VERIFICATION" | "ACTIVE" | "SUSPENDED" | "DELETION_PENDING";
  email: string | null;
  phone: string | null;
  name: string | null;
  company_id: string | null;
  company_name: string | null;
  suspended_at: Date | null;
  suspension_reason: string | null;
  verified_at: Date | null;
  created_at: Date;
}

export interface CompanyRow {
  id: string;
  name: string;
  verification_status: "PENDING" | "VERIFIED" | "REJECTED" | "RESTRICTED";
  verification_reason: string | null;
  verified_at: Date | null;
  verification_decided_at: Date | null;
  sector: Ref;
  city: Ref;
  size_range: string | null;
  description: string | null;
  website_url: string | null;
  social_urls: string[];
  representative: {
    userId: string;
    firstName: string | null;
    lastName: string | null;
    jobTitle: string | null;
    professionalEmail: string | null;
    professionalPhone: string | null;
    accountStatus: "PENDING_VERIFICATION" | "ACTIVE" | "SUSPENDED" | "DELETION_PENDING";
  } | null;
  published_offers: number;
  total_offers: number;
  created_at: Date;
}

export interface ReportRow {
  id: string;
  target_type: ReportTarget;
  target_id: string;
  category: "SPAM" | "HARASSMENT" | "INAPPROPRIATE" | "FRAUD" | "OTHER";
  urgency: "LOW" | "NORMAL" | "HIGH";
  status: "OPEN" | "IN_REVIEW" | "RESOLVED" | "DISMISSED";
  description: string | null;
  reporter_user_id: string | null;
  reporter_role: "CANDIDATE" | "RECRUITER";
  reporter_email: string | null;
  decision: "ACTION_TAKEN" | "NO_ACTION" | null;
  decision_reason: string | null;
  handled_at: Date | null;
  evidence: Record<string, unknown>;
  created_at: Date;
}

export interface VideoRow {
  id: string;
  status: "DRAFT" | "PROCESSING" | "PUBLISHED" | "REFUSED" | "ARCHIVED";
  title: string | null;
  user_id: string;
  first_name: string;
  last_name: string;
  duration_ms: number;
  video_key: string;
  video_mime: string;
  video_size_bytes: string;
  thumbnail_key: string;
  thumbnail_mime: string;
  published_at: Date | null;
  reviewed_at: Date | null;
  pending_review: boolean;
  open_reports: number;
  refusal_reason: "PROCESSING_FAILED" | "MODERATION" | null;
  moderation_reason: string | null;
  created_at: Date;
}

/** Motif de recherche `ILIKE` : caractères spéciaux neutralisés. */
const like = (value: string) => `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

const USER_SELECT = (
  extra = "",
) => `SELECT u.id, u.role, u.status, u.email, u.phone, u.suspended_at,
    u.suspension_reason, u.verified_at, u.created_at,
    coalesce(p.first_name || ' ' || p.last_name,
      nullif(trim(coalesce(m.first_name, '') || ' ' || coalesce(m.last_name, '')), ''), u.identity_name) AS name,
    co.id AS company_id, co.name AS company_name${extra}
  FROM users u
    LEFT JOIN candidate_profiles p ON p.user_id = u.id
    LEFT JOIN company_members m ON m.user_id = u.id
    LEFT JOIN companies co ON co.id = m.company_id`;

const ref = (alias: string) =>
  `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE json_build_object('id', ${alias}.id, 'labelFr', ${alias}.label_fr) END`;

const COMPANY_SELECT = (
  extra = "",
) => `SELECT c.id, c.name, c.verification_status, c.verification_reason,
    c.verified_at, c.verification_decided_at, ${ref("s")} AS sector, ${ref("ci")} AS city, c.size_range,
    c.description, c.website_url, c.social_urls, c.created_at,
    (SELECT json_build_object('userId', m.user_id, 'firstName', m.first_name, 'lastName', m.last_name,
       'jobTitle', m.job_title, 'professionalEmail', m.professional_email,
       'professionalPhone', m.professional_phone, 'accountStatus', u.status)
     FROM company_members m JOIN users u ON u.id = m.user_id
     WHERE m.company_id = c.id AND m.member_role = 'OWNER') AS representative,
    (SELECT count(*)::int FROM job_offers j WHERE j.company_id = c.id AND j.status = 'PUBLISHED') AS published_offers,
    (SELECT count(*)::int FROM job_offers j WHERE j.company_id = c.id) AS total_offers${extra}
  FROM companies c
    LEFT JOIN sectors s ON s.id = c.sector_id
    LEFT JOIN cities ci ON ci.id = c.city_id`;

const REPORT_SELECT = (
  extra = "",
) => `SELECT r.id, r.target_type, r.target_id, r.category, r.urgency, r.status,
    r.description, r.reporter_user_id, r.reporter_role, u.email AS reporter_email, r.decision, r.decision_reason,
    r.handled_at, r.evidence, r.created_at${extra}
  FROM reports r LEFT JOIN users u ON u.id = r.reporter_user_id`;

/** Vidéo dans la file : publiée sans validation depuis sa dernière publication, ou visée par un signalement ouvert. */
const OPEN_REPORTS = (
  v: string,
) => `(SELECT count(*)::int FROM reports xr WHERE xr.target_type = 'VIDEO_CV'
    AND xr.target_id = ${v}.id AND xr.status IN ('OPEN', 'IN_REVIEW'))`;
const PENDING_REVIEW = (v: string) => `((${v}.status = 'PUBLISHED'
    AND (${v}.reviewed_at IS NULL OR ${v}.reviewed_at < ${v}.published_at)) OR ${OPEN_REPORTS(v)} > 0)`;
const VIDEO_SELECT = (
  extra = "",
) => `SELECT v.id, v.status, v.title, v.user_id, p.first_name, p.last_name,
    v.duration_ms, v.video_key, v.video_mime, v.video_size_bytes, v.thumbnail_key, v.thumbnail_mime,
    v.published_at, v.reviewed_at, ${PENDING_REVIEW("v")} AS pending_review, ${OPEN_REPORTS("v")} AS open_reports,
    v.refusal_reason, v.moderation_reason, v.created_at${extra}
  FROM video_cvs v JOIN candidate_profiles p ON p.user_id = v.user_id`;

/**
 * Administration et modération (Lot 3.K, CDC §10). Réservé aux comptes d'administration (contrôle des routes) ;
 * toute décision est inscrite au journal `moderation_decisions` dans la même transaction.
 */
@Injectable()
export class AdminRepository {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: pg.Pool,
    @Inject(IdentityAdministrationStore)
    private readonly currentIdentity: IdentityAdministrationStore,
  ) {}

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

  // Journal.

  async record(
    db: Queryable,
    entry: {
      objectType: DecisionObject;
      objectId: string;
      decision: Decision;
      reason: string | null;
      moderatorUserId: string;
      moderatorRole: "ADMIN" | "MODERATOR";
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO moderation_decisions (object_type, object_id, decision, reason, moderator_user_id, moderator_role)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        entry.objectType,
        entry.objectId,
        entry.decision,
        entry.reason,
        entry.moderatorUserId,
        entry.moderatorRole,
      ],
    );
  }

  async history(objectType: DecisionObject, objectId: string): Promise<DecisionRow[]> {
    const { rows } = await this.pool.query<DecisionRow>(
      `SELECT id, decision, reason, moderator_role, moderator_user_id, created_at FROM moderation_decisions
       WHERE object_type = $1 AND object_id = $2 ORDER BY created_at DESC, id DESC`,
      [objectType, objectId],
    );
    return rows;
  }

  // Comptes.

  async users(query: UsersQuery): Promise<Paged<UserRow>[]> {
    await this.currentIdentity.directory();
    const params: unknown[] = [query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions: string[] = [];
    if (query.q !== undefined) {
      const term = add(like(query.q));
      conditions.push(`(u.email ILIKE ${term} OR u.phone ILIKE ${term} OR p.first_name ILIKE ${term}
        OR p.last_name ILIKE ${term} OR m.first_name ILIKE ${term} OR m.last_name ILIKE ${term}
        OR co.name ILIKE ${term} OR u.identity_name ILIKE ${term})`);
    }
    if (query.role !== undefined) conditions.push(`u.role = ${add(query.role)}`);
    if (query.status !== undefined) conditions.push(`u.status = ${add(query.status)}`);
    if (query.cursor !== undefined)
      conditions.push(after("u.created_at", "u.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<UserRow>>(
      `${USER_SELECT(`, ${CURSOR_AT("u.created_at")} AS cursor_at, u.id AS cursor_id`)}
       ${conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`}
       ORDER BY u.created_at DESC, u.id DESC LIMIT $1`,
      params,
    );
    return rows;
  }

  async user(id: string, db: Queryable = this.pool): Promise<UserRow | undefined> {
    if (db === this.pool) await this.currentIdentity.directory();
    const { rows } = await db.query<UserRow>(`${USER_SELECT()} WHERE u.id = $1`, [id]);
    return rows[0];
  }

  async userActivity(
    id: string,
    companyId: string | null,
  ): Promise<{
    applications: number;
    video_cvs: number;
    reports_filed: number;
    reports_received: number;
  }> {
    const { rows } = await this.pool.query<{
      applications: number;
      video_cvs: number;
      reports_filed: number;
      reports_received: number;
    }>(
      `SELECT (SELECT count(*)::int FROM applications WHERE user_id = $1) AS applications,
         (SELECT count(*)::int FROM video_cvs WHERE user_id = $1) AS video_cvs,
         (SELECT count(*)::int FROM reports WHERE reporter_user_id = $1) AS reports_filed,
         (SELECT count(*)::int FROM reports r WHERE
            (r.reporter_role = 'RECRUITER' AND coalesce(r.evidence ->> 'candidateUserId',
               r.evidence -> 'conversation' ->> 'candidateUserId') = $1::text)
            OR ($2::uuid IS NOT NULL AND r.reporter_role = 'CANDIDATE'
               AND r.evidence -> 'conversation' ->> 'companyId' = $2::text)) AS reports_received`,
      [id, companyId],
    );
    return rows[0] ?? { applications: 0, video_cvs: 0, reports_filed: 0, reports_received: 0 };
  }

  async lockUser(db: Queryable, id: string): Promise<{ role: Role; status: string } | undefined> {
    const { rows } = await db.query<{ role: Role; status: string }>(
      "SELECT role, status FROM users WHERE id = $1 FOR UPDATE",
      [id],
    );
    return rows[0];
  }

  /** Suspension : statut, motif ; toutes les sessions révoquées (plus aucun accès, plus aucun push). */
  async suspend(db: Queryable, id: string, reason: string): Promise<void> {
    await this.currentIdentity.status(db, id, "suspended");
    await db.query(
      `UPDATE users SET status = 'SUSPENDED', suspended_at = now(), suspension_reason = $2 WHERE id = $1`,
      [id, reason],
    );
    await db.query(
      "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [id],
    );
  }

  async reinstate(db: Queryable, id: string): Promise<void> {
    await this.currentIdentity.status(db, id, "active");
    await db.query(
      `UPDATE users SET status = 'ACTIVE', suspended_at = NULL, suspension_reason = NULL WHERE id = $1`,
      [id],
    );
  }

  // Entreprises.

  async companies(query: CompaniesQuery): Promise<Paged<CompanyRow>[]> {
    await this.currentIdentity.directory();
    const params: unknown[] = [query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions: string[] = [];
    if (query.q !== undefined) conditions.push(`c.name ILIKE ${add(like(query.q))}`);
    if (query.verificationStatus !== undefined) {
      conditions.push(`c.verification_status = ${add(query.verificationStatus)}`);
    }
    if (query.cursor !== undefined)
      conditions.push(after("c.created_at", "c.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<CompanyRow>>(
      `${COMPANY_SELECT(`, ${CURSOR_AT("c.created_at")} AS cursor_at, c.id AS cursor_id`)}
       ${conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`}
       ORDER BY c.created_at DESC, c.id DESC LIMIT $1`,
      params,
    );
    return rows;
  }

  async company(id: string, db: Queryable = this.pool): Promise<CompanyRow | undefined> {
    const { rows } = await db.query<CompanyRow>(`${COMPANY_SELECT()} WHERE c.id = $1`, [id]);
    return rows[0];
  }

  async lockCompany(db: Queryable, id: string): Promise<boolean> {
    const { rowCount } = await db.query("SELECT 1 FROM companies WHERE id = $1 FOR UPDATE", [id]);
    return rowCount === 1;
  }

  async setVerification(
    db: Queryable,
    id: string,
    status: "VERIFIED" | "REJECTED" | "RESTRICTED",
    reason: string | null,
  ): Promise<void> {
    await this.currentIdentity.company(db, id, status, reason);
    await db.query(
      `UPDATE companies SET verification_status = $2, verification_reason = $3,
         verified_at = CASE WHEN $2 = 'VERIFIED' THEN now() END, verification_decided_at = now()
       WHERE id = $1`,
      [id, status, reason],
    );
  }

  /** Entreprise refusée ou restreinte : ses offres publiées sont mises en pause (plus visibles des candidats). */
  async pauseOpenOffers(db: Queryable, companyId: string): Promise<number> {
    const { rowCount } = await db.query(
      "UPDATE job_offers SET status = 'PAUSED' WHERE company_id = $1 AND status = 'PUBLISHED'",
      [companyId],
    );
    return rowCount ?? 0;
  }

  async notifyCompany(db: Queryable, companyId: string, status: string): Promise<void> {
    await db.query(
      `INSERT INTO notifications (user_id, type, company_id, data)
       SELECT m.user_id, 'COMPANY_VERIFICATION', $1, jsonb_build_object('status', $2::text)
       FROM company_members m WHERE m.company_id = $1`,
      [companyId, status],
    );
  }

  // Signalements.

  async reports(query: ReportsQuery): Promise<Paged<ReportRow>[]> {
    const params: unknown[] = [query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions: string[] = [];
    if (query.state === "open") conditions.push("r.status IN ('OPEN', 'IN_REVIEW')");
    if (query.state === "closed") conditions.push("r.status IN ('RESOLVED', 'DISMISSED')");
    if (query.targetType !== undefined) conditions.push(`r.target_type = ${add(query.targetType)}`);
    if (query.urgency !== undefined) conditions.push(`r.urgency = ${add(query.urgency)}`);
    if (query.cursor !== undefined)
      conditions.push(after("r.created_at", "r.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<ReportRow>>(
      `${REPORT_SELECT(`, ${CURSOR_AT("r.created_at")} AS cursor_at, r.id AS cursor_id`)}
       ${conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`}
       ORDER BY r.created_at DESC, r.id DESC LIMIT $1`,
      params,
    );
    return rows;
  }

  async report(id: string, db: Queryable = this.pool): Promise<ReportRow | undefined> {
    const { rows } = await db.query<ReportRow>(`${REPORT_SELECT()} WHERE r.id = $1`, [id]);
    return rows[0];
  }

  async reportAttachment(reportId: string, messageId: string) {
    return (
      await this.pool.query<{ attachment_key: string; attachment_mime: string }>(
        `SELECT m.attachment_key,m.attachment_mime FROM reports r JOIN messages m ON m.id=$2
      WHERE r.id=$1 AND m.attachment_key IS NOT NULL AND (
        (r.target_type='MESSAGE' AND r.target_id=m.id AND r.evidence->'message'->>'id'=m.id::text)
        OR (r.target_type='CONVERSATION' AND r.target_id=m.conversation_id AND EXISTS(
          SELECT 1 FROM jsonb_array_elements(r.evidence->'messages') e WHERE e->>'id'=m.id::text AND e->'attachment' IS NOT NULL AND e->'attachment'<>'null'::jsonb)))`,
        [reportId, messageId],
      )
    ).rows[0];
  }
  async reportsOn(targetType: string, targetId: string): Promise<ReportRow[]> {
    const { rows } = await this.pool.query<ReportRow>(
      `${REPORT_SELECT()} WHERE r.target_type = $1 AND r.target_id = $2 ORDER BY r.created_at DESC, r.id DESC`,
      [targetType, targetId],
    );
    return rows;
  }

  async lockReport(
    db: Queryable,
    id: string,
  ): Promise<{ status: string; reporter_user_id: string | null } | undefined> {
    const { rows } = await db.query<{ status: string; reporter_user_id: string | null }>(
      "SELECT status, reporter_user_id FROM reports WHERE id = $1 FOR UPDATE",
      [id],
    );
    return rows[0];
  }

  async setReportInReview(db: Queryable, id: string): Promise<void> {
    await db.query("UPDATE reports SET status = 'IN_REVIEW' WHERE id = $1 AND status = 'OPEN'", [
      id,
    ]);
  }

  async closeReport(
    db: Queryable,
    id: string,
    closing: {
      status: "RESOLVED" | "DISMISSED";
      decision: "ACTION_TAKEN" | "NO_ACTION";
      reason: string;
      by: string;
    },
  ): Promise<void> {
    await db.query(
      `UPDATE reports SET status = $2, decision = $3, decision_reason = $4, handled_by_user_id = $5, handled_at = now()
       WHERE id = $1`,
      [id, closing.status, closing.decision, closing.reason, closing.by],
    );
  }

  async notifyReporter(
    db: Queryable,
    reportId: string,
    userId: string,
    status: string,
  ): Promise<void> {
    await db.query(
      `INSERT INTO notifications (user_id, type, report_id, data) VALUES ($1, 'REPORT_HANDLED', $2,
         jsonb_build_object('status', $3::text))`,
      [userId, reportId, status],
    );
  }

  // CV vidéo.

  async videos(query: VideosQuery): Promise<Paged<VideoRow>[]> {
    const params: unknown[] = [query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions: string[] = [];
    if (query.queue === "pending") conditions.push(PENDING_REVIEW("v"));
    if (query.status !== undefined) conditions.push(`v.status = ${add(query.status)}`);
    if (query.cursor !== undefined)
      conditions.push(after("v.created_at", "v.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<VideoRow>>(
      `${VIDEO_SELECT(`, ${CURSOR_AT("v.created_at")} AS cursor_at, v.id AS cursor_id`)}
       ${conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`}
       ORDER BY v.created_at DESC, v.id DESC LIMIT $1`,
      params,
    );
    return rows;
  }

  async video(id: string, db: Queryable = this.pool): Promise<VideoRow | undefined> {
    const { rows } = await db.query<VideoRow>(`${VIDEO_SELECT()} WHERE v.id = $1`, [id]);
    return rows[0];
  }

  async lockVideo(
    db: Queryable,
    id: string,
  ): Promise<{ status: string; user_id: string } | undefined> {
    const { rows } = await db.query<{ status: string; user_id: string }>(
      "SELECT status, user_id FROM video_cvs WHERE id = $1 FOR UPDATE",
      [id],
    );
    return rows[0];
  }

  async approveVideo(db: Queryable, id: string): Promise<void> {
    await db.query("UPDATE video_cvs SET reviewed_at = now() WHERE id = $1", [id]);
  }

  /** Refus par la modération : retirée du fil (plus publiée), jamais supprimée ; motif communiqué au candidat. */
  async refuseVideo(db: Queryable, id: string, reason: string): Promise<void> {
    await db.query(
      `UPDATE video_cvs SET status = 'REFUSED', refusal_reason = 'MODERATION', moderation_reason = $2,
         published_at = NULL, reviewed_at = now() WHERE id = $1`,
      [id, reason],
    );
  }

  async notifyCandidate(db: Queryable, videoCvId: string, userId: string): Promise<void> {
    await db.query(
      `INSERT INTO notifications (user_id, type, video_cv_id, data) VALUES ($1, 'VIDEO_CV_MODERATION', $2,
         jsonb_build_object('status', 'REFUSED'))`,
      [userId, videoCvId],
    );
  }
}
