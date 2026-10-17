import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import type { OperationTotals } from "../analytics/request-metrics.js";
import { after } from "../candidate-jobs/candidate-jobs.repository.js";
import { CURSOR_AT, type Cursor } from "../candidate-jobs/pagination.js";
import { DATABASE_POOL } from "../database/database.module.js";
import {
  type AnnouncementInput,
  type BannerInput,
  type ContentKind,
  type ReferentialCreate,
  type ReferentialType,
  type ReferentialUpdate,
  type SettingsInput,
  type SettingsView,
  type StatsView,
  TABLE_OF,
  WITH_SYNONYMS,
} from "./admin-platform.schemas.js";

/** Statistiques calculées en une requête ; délais et disponibilité sont ajoutés par le service. */
type BaseStats = Omit<StatsView, "generatedAt" | "technical"> & {
  technical: Omit<StatsView["technical"], "responseTimes" | "availability">;
};

export type Queryable = pg.Pool | pg.PoolClient;
type Paged<Row> = Row & { cursor_at: string; cursor_id: string };
export interface Staff {
  userId: string;
  role: "ADMIN" | "MODERATOR";
}

const count = (sql: string) => `(SELECT count(*)::int FROM ${sql})`;
const grouped = (table: string, column: string, where = "TRUE") =>
  `COALESCE((SELECT json_object_agg(k, n) FROM (SELECT ${column} AS k, count(*)::int AS n FROM ${table}
     WHERE ${where} GROUP BY ${column}) g), '{}'::json)`;

export interface ReferentialRow {
  id: string;
  code: string;
  label_fr: string;
  label_ar: string;
  sort_order: number;
  is_active: boolean;
  synonyms_fr: string[] | null;
  synonyms_ar: string[] | null;
  region_id: string | null;
  latitude: number | null;
  longitude: number | null;
  kind: string | null;
  parent_id: string | null;
  status: string | null;
  updated_at: Date;
}

export interface ProposalRow {
  id: string;
  label: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  user_id: string;
  first_name: string;
  last_name: string;
  created_at: Date;
}

export interface AdminJobRow {
  id: string;
  title: string;
  status: "DRAFT" | "PUBLISHED" | "PAUSED" | "CLOSED" | "ARCHIVED";
  company_id: string;
  company_name: string;
  verification_status: string;
  published_at: Date | null;
  applications: number;
  removed_at: Date | null;
  removal_reason: string | null;
  created_at: Date;
}

export interface ContentPageRow {
  kind: ContentKind;
  language: "fr" | "ar";
  title: string;
  body: string;
  version: number;
  published: boolean;
  published_at: Date | null;
  updated_at: Date;
}

export interface ContentVersionRow {
  id: string;
  kind: ContentKind;
  language: "fr" | "ar";
  version: number;
  title: string;
  body?: string;
  published_at: Date;
  body_sha256: string;
  accepted_count: number;
}

export interface UserConsentRow {
  consent_type: "TERMS" | "PRIVACY" | "DATA_PROCESSING";
  document_version: string;
  document_language: "fr" | "ar" | null;
  accepted_at: Date;
  version_id: string | null;
  version: number | null;
  published_at: Date | null;
  body_sha256: string | null;
}

export interface BannerRow {
  id: string;
  audience: "ALL" | "CANDIDATE" | "RECRUITER";
  language: "fr" | "ar";
  title: string;
  body: string | null;
  starts_at: Date;
  ends_at: Date;
  is_active: boolean;
}

/** Administration de la plateforme (Lot 10). Aucune requête n'accepte un nom de table fourni par le client. */
@Injectable()
export class AdminPlatformRepository {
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

  /** Journal en ajout seulement des changements de paramètres, référentiels et contenus (§11). */
  async audit(
    db: Queryable,
    staff: Staff,
    entry: {
      objectType: string;
      objectId: string | null;
      action: "CREATE" | "UPDATE" | "SEND";
      changes: object;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO admin_audit_log (object_type, object_id, action, changes, admin_user_id, admin_role)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        entry.objectType,
        entry.objectId,
        entry.action,
        JSON.stringify(entry.changes),
        staff.userId,
        staff.role,
      ],
    );
  }

  async decision(
    db: Queryable,
    staff: Staff,
    entry: { objectType: string; objectId: string; decision: string; reason: string | null },
  ): Promise<void> {
    await db.query(
      `INSERT INTO moderation_decisions (object_type, object_id, decision, reason, moderator_user_id, moderator_role)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [entry.objectType, entry.objectId, entry.decision, entry.reason, staff.userId, staff.role],
    );
  }

  // Statistiques.

  async stats(): Promise<BaseStats> {
    const { rows } = await this.pool.query<{ data: BaseStats }>(
      `SELECT json_build_object(
        'accounts', json_build_object(
          'byRoleAndStatus', COALESCE((SELECT json_object_agg(role, statuses) FROM (
              SELECT role, json_object_agg(status, n) AS statuses FROM (
                SELECT role, status, count(*)::int AS n FROM users GROUP BY role, status) s GROUP BY role) r), '{}'::json),
          'registeredLast30Days', ${count("users WHERE role IN ('CANDIDATE', 'RECRUITER') AND created_at > now() - interval '30 days'")},
          'verificationRate', (SELECT CASE WHEN count(*) = 0 THEN NULL
              ELSE round(count(verified_at)::numeric / count(*), 4)::float END
            FROM users WHERE role IN ('CANDIDATE', 'RECRUITER')),
          'originLast30Days', (SELECT json_build_object(
              'byPlatform', json_build_object(
                'ios', count(*) FILTER (WHERE signup_platform = 'ios'),
                'android', count(*) FILTER (WHERE signup_platform = 'android'),
                'unknown', count(*) FILTER (WHERE signup_platform IS NULL)),
              'bySource', COALESCE((SELECT json_agg(json_build_object(
                  'source', s.signup_source, 'registrations', s.n, 'verified', s.v) ORDER BY s.n DESC, s.signup_source)
                FROM (SELECT signup_source, count(*)::int AS n, count(verified_at)::int AS v FROM users
                      WHERE role IN ('CANDIDATE', 'RECRUITER') AND created_at > now() - interval '30 days'
                        AND signup_source IS NOT NULL
                      GROUP BY signup_source ORDER BY n DESC, signup_source LIMIT 20) s), '[]'::json))
            FROM users WHERE role IN ('CANDIDATE', 'RECRUITER') AND created_at > now() - interval '30 days')),
        'activation', json_build_object(
          'candidatesWithProfile', ${count("candidate_profiles")},
          'candidatesWithPublishedVideo', (SELECT count(DISTINCT user_id)::int FROM video_cvs WHERE status = 'PUBLISHED'),
          'candidatesWithApplication', (SELECT count(DISTINCT user_id)::int FROM applications),
          'recruitersWithCompany', ${count("company_members")},
          'companiesVerified', ${count("companies WHERE verification_status = 'VERIFIED'")},
          'companiesWithPublishedOffer', (SELECT count(DISTINCT company_id)::int FROM job_offers WHERE published_at IS NOT NULL),
          'recruitersWithSavedProfile', (SELECT count(DISTINCT recruiter_user_id)::int FROM recruiter_candidate_favorites),
          'videosPubliclyListed', ${count("video_cvs WHERE status = 'PUBLISHED' AND public_listing")}),
        'videos', ${grouped("video_cvs", "status")},
        'offers', ${grouped("job_offers", "status")},
        'applications', ${grouped("applications", "status")},
        'recruitment', json_build_object(
          'applicationsViewed', (SELECT count(DISTINCT application_id)::int FROM application_status_history WHERE to_status = 'VIEWED'),
          'shortlisted', (SELECT count(DISTINCT application_id)::int FROM application_status_history WHERE to_status = 'SHORTLISTED'),
          'interviews', (SELECT count(DISTINCT application_id)::int FROM application_status_history WHERE to_status = 'INTERVIEW'),
          'hired', (SELECT count(DISTINCT application_id)::int FROM application_status_history WHERE to_status = 'HIRED'),
          'speedMeetingDecisions', ${grouped("speed_meeting_registrations", "decision", "decision IS NOT NULL")}),
        'engagement', json_build_object(
          'messagesLast30Days', ${count("messages WHERE kind <> 'SYSTEM' AND created_at > now() - interval '30 days'")},
          'jobFavorites', ${count("candidate_job_favorites")},
          'candidateFavorites', ${count("recruiter_candidate_favorites")},
          'videoViewsLast30Days', (SELECT COALESCE(sum(views), 0)::int FROM recruiter_video_views WHERE last_viewed_at > now() - interval '30 days'),
          'searchesLast30Days', ${count("analytics_events WHERE action IN ('job_search', 'candidate_search') AND outcome = 'success' AND occurred_at > now() - interval '30 days'")},
          'activeUsersLast7Days', (SELECT count(DISTINCT actor_hash)::int FROM analytics_events
            WHERE actor_hash IS NOT NULL AND occurred_at > now() - interval '7 days'),
          'returningUsersLast7Days', (SELECT count(DISTINCT e.actor_hash)::int FROM analytics_events e
            WHERE e.actor_hash IS NOT NULL AND e.occurred_at > now() - interval '7 days'
              AND EXISTS (SELECT 1 FROM analytics_events p WHERE p.actor_hash = e.actor_hash
                AND p.occurred_at > now() - interval '14 days' AND p.occurred_at <= now() - interval '7 days'))),
        'moderation', json_build_object(
          'reports', ${grouped("reports", "status")},
          'averageHandlingHours', (SELECT round((avg(extract(epoch FROM (updated_at - created_at))) / 3600)::numeric, 2)::float
            FROM reports WHERE status IN ('RESOLVED', 'DISMISSED')),
          'videosRefused', ${count("video_cvs WHERE status = 'REFUSED'")},
          'accountsSuspended', ${count("users WHERE status = 'SUSPENDED'")},
          'deletionRequestsPending', ${count("data_requests WHERE kind = 'DELETION' AND status = 'PENDING'")},
          'offersRemoved', ${count("job_offers WHERE removed_at IS NOT NULL")},
          'speedMeetingsRemoved', ${count("speed_meetings WHERE status = 'REMOVED'")},
          'videosRemovedFromPublicFeed', ${count("video_cvs WHERE public_listing_blocked_at IS NOT NULL")}),
        'technical', json_build_object(
          'apiErrorsLast7Days', ${count("technical_errors WHERE source = 'api' AND occurred_at > now() - interval '7 days'")},
          'mobileErrorsLast7Days', ${count("technical_errors WHERE source = 'mobile' AND occurred_at > now() - interval '7 days'")},
          'videoProcessingFailures', ${count("video_cvs WHERE refusal_reason = 'PROCESSING_FAILED'")},
          'videoFailureRate', (SELECT CASE WHEN count(*) = 0 THEN NULL
              ELSE round(count(*) FILTER (WHERE refusal_reason = 'PROCESSING_FAILED')::numeric / count(*), 4)::float END
            FROM video_cvs WHERE status <> 'PROCESSING'))
      ) AS data`,
    );
    const data = rows[0]?.data;
    if (data === undefined) throw new Error("statistiques indisponibles");
    return data;
  }

  /** Mesures des requêtes des 7 derniers jours, par opération et nature (tranches de durée additionnées). */
  async requestTotals(): Promise<OperationTotals[]> {
    const { rows } = await this.pool.query<OperationTotals>(
      `SELECT m.operation, m.kind, m.requests, m.server_errors AS "serverErrors", m.slow_requests AS "slowRequests",
              m.total_ms::float8 AS "totalMs", m.max_ms AS "maxMs",
              ARRAY(SELECT sum(h.n)::int FROM api_request_metrics x,
                      unnest(x.histogram) WITH ORDINALITY AS h(n, i)
                    WHERE x.operation = m.operation AND x.kind = m.kind
                      AND x.bucket > now() - interval '7 days'
                    GROUP BY h.i ORDER BY h.i) AS histogram
       FROM (SELECT operation, kind, sum(requests)::int AS requests, sum(server_errors)::int AS server_errors,
                    sum(slow_requests)::int AS slow_requests, sum(total_ms) AS total_ms, max(max_ms) AS max_ms
             FROM api_request_metrics WHERE bucket > now() - interval '7 days'
             GROUP BY operation, kind) m`,
    );
    return rows;
  }

  /** Part des minutes couvertes par un battement de l'API, sur 7 jours ou depuis la première mesure. */
  async availability(): Promise<{ last7Days: number | null; observedSince: string | null }> {
    const { rows } = await this.pool.query<{
      last7Days: number | null;
      observedSince: string | null;
    }>(
      `WITH w AS (
         SELECT greatest(date_trunc('minute', now() - interval '7 days'), min(minute)) AS since
         FROM api_heartbeats)
       SELECT CASE WHEN w.since IS NULL THEN NULL ELSE round(least(1, (
                SELECT count(*) FROM api_heartbeats WHERE minute >= w.since)::numeric
                / (floor(extract(epoch FROM date_trunc('minute', now()) - w.since) / 60) + 1)), 4)::float8 END
                AS "last7Days",
              to_char(w.since AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "observedSince"
       FROM w`,
    );
    return rows[0] ?? { last7Days: null, observedSince: null };
  }

  // Paramètres.

  async settings(db: Queryable = this.pool): Promise<SettingsView> {
    const { rows } = await db.query<{ data: SettingsView }>(
      `SELECT json_build_object(
         'videoCv', (SELECT json_build_object('minDurationSeconds', min_duration_seconds,
           'maxDurationSeconds', max_duration_seconds) FROM video_cv_settings WHERE id),
         'messaging', (SELECT json_build_object('maxMessagesPerMinute', max_messages_per_minute,
           'maxUnansweredMessages', max_unanswered_messages, 'maxNewConversationsPerDay', max_new_conversations_per_day,
           'maxReportsPerDay', max_reports_per_day) FROM messaging_settings WHERE id),
         'recruiter', (SELECT json_build_object('unverifiedMaxOpenOffers', unverified_max_open_offers,
           'dailyInvitationLimit', daily_invitation_limit) FROM recruiter_settings WHERE id),
         'app', (SELECT json_build_object('minVersionIos', min_version_ios, 'minVersionAndroid', min_version_android)
           FROM app_settings WHERE id)) AS data`,
    );
    const data = rows[0]?.data;
    if (data === undefined) throw new Error("paramètres absents");
    return data;
  }

  async updateSettings(db: Queryable, input: SettingsInput): Promise<void> {
    await db.query(
      "UPDATE video_cv_settings SET min_duration_seconds = $1, max_duration_seconds = $2, updated_at = now() WHERE id",
      [input.videoCv.minDurationSeconds, input.videoCv.maxDurationSeconds],
    );
    await db.query(
      `UPDATE messaging_settings SET max_messages_per_minute = $1, max_unanswered_messages = $2,
         max_new_conversations_per_day = $3, max_reports_per_day = $4, updated_at = now() WHERE id`,
      [
        input.messaging.maxMessagesPerMinute,
        input.messaging.maxUnansweredMessages,
        input.messaging.maxNewConversationsPerDay,
        input.messaging.maxReportsPerDay,
      ],
    );
    await db.query(
      `UPDATE recruiter_settings SET unverified_max_open_offers = $1, daily_invitation_limit = $2, updated_at = now()
       WHERE id`,
      [input.recruiter.unverifiedMaxOpenOffers, input.recruiter.dailyInvitationLimit],
    );
    await db.query(
      "UPDATE app_settings SET min_version_ios = $1, min_version_android = $2, updated_at = now() WHERE id",
      [input.app.minVersionIos, input.app.minVersionAndroid],
    );
  }

  // Référentiels.

  private columns(type: ReferentialType): string {
    return `t.id, t.code, t.label_fr, t.label_ar, t.sort_order, t.is_active, t.updated_at,
      ${WITH_SYNONYMS.includes(type) ? "t.synonyms_fr, t.synonyms_ar" : "NULL::text[] AS synonyms_fr, NULL::text[] AS synonyms_ar"},
      ${type === "cities" ? "t.region_id, t.latitude::float AS latitude, t.longitude::float AS longitude" : "NULL::uuid AS region_id, NULL::float AS latitude, NULL::float AS longitude"},
      ${type === "occupations" ? "t.kind, t.parent_id" : "NULL::text AS kind, NULL::uuid AS parent_id"},
      ${type === "skills" ? "t.status" : "NULL::text AS status"}`;
  }

  async referentials(
    type: ReferentialType,
    query: { q?: string; active?: boolean; limit: number },
  ): Promise<ReferentialRow[]> {
    const params: unknown[] = [query.limit];
    const conditions = ["TRUE"];
    if (query.q !== undefined) {
      params.push(`%${query.q.replace(/[\\%_]/g, "\\$&")}%`);
      conditions.push(`(t.label_fr ILIKE $2 OR t.label_ar ILIKE $2 OR t.code ILIKE $2)`);
    }
    if (query.active !== undefined) {
      params.push(query.active);
      conditions.push(`t.is_active = $${String(params.length)}`);
    }
    const { rows } = await this.pool.query<ReferentialRow>(
      `SELECT ${this.columns(type)} FROM ${TABLE_OF[type]} t WHERE ${conditions.join(" AND ")}
       ORDER BY t.sort_order, t.label_fr, t.code LIMIT $1`,
      params,
    );
    return rows;
  }

  /** Valeurs d'un référentiel désignées par leur code (import), inactives comprises. */
  async referentialsByCode(
    db: Queryable,
    type: ReferentialType,
    codes: readonly string[],
  ): Promise<Map<string, ReferentialRow>> {
    if (codes.length === 0) return new Map();
    const { rows } = await db.query<ReferentialRow>(
      `SELECT ${this.columns(type)} FROM ${TABLE_OF[type]} t WHERE t.code = ANY($1::text[])`,
      [codes],
    );
    return new Map(rows.map((row) => [row.code, row]));
  }

  async referential(
    db: Queryable,
    type: ReferentialType,
    id: string,
  ): Promise<ReferentialRow | undefined> {
    const { rows } = await db.query<ReferentialRow>(
      `SELECT ${this.columns(type)} FROM ${TABLE_OF[type]} t WHERE t.id = $1`,
      [id],
    );
    return rows[0];
  }

  /** Famille de métiers parente (création d'un métier). */
  private parentKind(input: { parentId?: string | null }): string | null {
    return input.parentId === undefined || input.parentId === null ? null : "FAMILY";
  }

  async createReferential(
    db: Queryable,
    type: ReferentialType,
    input: ReferentialCreate,
  ): Promise<string> {
    const table = TABLE_OF[type];
    const columns = ["code", "label_fr", "label_ar", "sort_order", "is_active"];
    const values: unknown[] = [
      input.code,
      input.labelFr,
      input.labelAr,
      input.sortOrder,
      input.isActive,
    ];
    if (WITH_SYNONYMS.includes(type)) {
      columns.push("synonyms_fr", "synonyms_ar");
      values.push(input.synonymsFr ?? [], input.synonymsAr ?? []);
    }
    if (type === "cities") {
      columns.push("region_id", "latitude", "longitude");
      values.push(input.regionId, input.latitude, input.longitude);
    }
    if (type === "occupations") {
      columns.push("kind", "parent_id", "parent_kind");
      values.push(
        input.parentId == null ? "FAMILY" : "OCCUPATION",
        input.parentId ?? null,
        this.parentKind(input),
      );
    }
    if (type === "skills") {
      columns.push("status");
      values.push(input.status ?? "APPROVED");
    }
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, index) => `$${String(index + 1)}`).join(", ")}) RETURNING id`,
      values,
    );
    return rows[0]?.id ?? "";
  }

  async updateReferential(
    db: Queryable,
    type: ReferentialType,
    id: string,
    input: ReferentialUpdate,
  ): Promise<boolean> {
    const sets = ["label_fr = $2", "label_ar = $3", "sort_order = $4", "is_active = $5"];
    const values: unknown[] = [id, input.labelFr, input.labelAr, input.sortOrder, input.isActive];
    const add = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${String(values.length)}`);
    };
    if (WITH_SYNONYMS.includes(type)) {
      if (input.synonymsFr !== undefined) add("synonyms_fr", input.synonymsFr);
      if (input.synonymsAr !== undefined) add("synonyms_ar", input.synonymsAr);
    }
    if (type === "cities") {
      if (input.regionId !== undefined) add("region_id", input.regionId);
      if (input.latitude !== undefined) add("latitude", input.latitude);
      if (input.longitude !== undefined) add("longitude", input.longitude);
    }
    if (type === "skills" && input.status !== undefined) add("status", input.status);
    const { rowCount } = await db.query(
      `UPDATE ${TABLE_OF[type]} SET ${sets.join(", ")} WHERE id = $1`,
      values,
    );
    return rowCount === 1;
  }

  // Compétences proposées.

  async proposals(query: {
    status: "PENDING" | "APPROVED" | "REJECTED";
    cursor?: Cursor;
    limit: number;
  }): Promise<Paged<ProposalRow>[]> {
    const params: unknown[] = [query.status, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["sp.status = $1"];
    if (query.cursor !== undefined)
      conditions.push(after("sp.created_at", "sp.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<ProposalRow>>(
      `SELECT sp.id, sp.label, sp.status, sp.user_id, p.first_name, p.last_name, sp.created_at,
         ${CURSOR_AT("sp.created_at")} AS cursor_at, sp.id AS cursor_id
       FROM candidate_skill_proposals sp JOIN candidate_profiles p ON p.user_id = sp.user_id
       WHERE ${conditions.join(" AND ")} ORDER BY sp.created_at DESC, sp.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  async lockProposal(db: Queryable, id: string): Promise<ProposalRow | undefined> {
    const { rows } = await db.query<ProposalRow>(
      `SELECT sp.id, sp.label, sp.status, sp.user_id, p.first_name, p.last_name, sp.created_at
       FROM candidate_skill_proposals sp JOIN candidate_profiles p ON p.user_id = sp.user_id
       WHERE sp.id = $1 FOR UPDATE OF sp`,
      [id],
    );
    return rows[0];
  }

  async approvedSkill(db: Queryable, id: string): Promise<boolean> {
    const { rowCount } = await db.query(
      "SELECT 1 FROM skills WHERE id = $1 AND is_active AND status = 'APPROVED'",
      [id],
    );
    return rowCount === 1;
  }

  async setProposalStatus(
    db: Queryable,
    id: string,
    status: "APPROVED" | "REJECTED",
  ): Promise<void> {
    await db.query("UPDATE candidate_skill_proposals SET status = $2 WHERE id = $1", [id, status]);
  }

  /** Compétence validée ajoutée au profil du candidat (dans la limite du profil ; déjà présente : sans effet). */
  async addCandidateSkill(
    db: Queryable,
    userId: string,
    skillId: string,
    limit: number,
  ): Promise<boolean> {
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM candidate_skills WHERE user_id = $1",
      [userId],
    );
    if ((rows[0]?.n ?? 0) >= limit) return false;
    await db.query(
      "INSERT INTO candidate_skills (user_id, skill_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [userId, skillId],
    );
    return true;
  }

  async notify(
    db: Queryable,
    input: { userIds: string[]; type: string; data: object; jobOfferId?: string; push: boolean },
  ): Promise<number> {
    if (input.userIds.length === 0) return 0;
    const { rowCount } = await db.query(
      `INSERT INTO notifications (user_id, type, data, job_offer_id, push_status)
       SELECT u, $2, $3::jsonb, $4, CASE WHEN $5 THEN 'PENDING' ELSE 'NONE' END FROM unnest($1::uuid[]) AS u`,
      [input.userIds, input.type, JSON.stringify(input.data), input.jobOfferId ?? null, input.push],
    );
    return rowCount ?? 0;
  }

  // Offres.

  async jobs(query: {
    companyId?: string;
    status?: string;
    q?: string;
    cursor?: Cursor;
    limit: number;
  }): Promise<Paged<AdminJobRow>[]> {
    const params: unknown[] = [query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["TRUE"];
    if (query.companyId !== undefined) conditions.push(`j.company_id = ${add(query.companyId)}`);
    if (query.status !== undefined) conditions.push(`j.status = ${add(query.status)}`);
    if (query.q !== undefined) {
      conditions.push(`j.title ILIKE ${add(`%${query.q.replace(/[\\%_]/g, "\\$&")}%`)}`);
    }
    if (query.cursor !== undefined)
      conditions.push(after("j.created_at", "j.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<AdminJobRow>>(
      `${this.jobSelect()}, ${CURSOR_AT("j.created_at")} AS cursor_at, j.id AS cursor_id
       FROM job_offers j JOIN companies co ON co.id = j.company_id
       WHERE ${conditions.join(" AND ")} ORDER BY j.created_at DESC, j.id DESC LIMIT $1`,
      params,
    );
    return rows;
  }

  private jobSelect(): string {
    return `SELECT j.id, j.title, j.status, j.company_id, co.name AS company_name, co.verification_status,
      j.published_at, (SELECT count(*)::int FROM applications a WHERE a.job_offer_id = j.id) AS applications,
      j.removed_at, j.removal_reason, j.created_at`;
  }

  async job(id: string, db: Queryable = this.pool): Promise<AdminJobRow | undefined> {
    const { rows } = await db.query<AdminJobRow>(
      `${this.jobSelect()} FROM job_offers j JOIN companies co ON co.id = j.company_id WHERE j.id = $1`,
      [id],
    );
    return rows[0];
  }

  async lockJob(
    db: Queryable,
    id: string,
  ): Promise<{ status: string; company_id: string; removed_at: Date | null } | undefined> {
    const { rows } = await db.query<{
      status: string;
      company_id: string;
      removed_at: Date | null;
    }>("SELECT status, company_id, removed_at FROM job_offers WHERE id = $1 FOR UPDATE", [id]);
    return rows[0];
  }

  /** Retrait : offre clôturée (jamais republiable), motif et auteur conservés. */
  async removeJob(db: Queryable, id: string, staff: Staff, reason: string): Promise<void> {
    await db.query(
      `UPDATE job_offers SET status = CASE WHEN status = 'ARCHIVED' THEN 'ARCHIVED' ELSE 'CLOSED' END,
         closed_at = coalesce(closed_at, now()), removed_at = now(), removal_reason = $3, removed_by_user_id = $2
       WHERE id = $1`,
      [id, staff.userId, reason],
    );
  }

  async companyMembers(db: Queryable, companyId: string): Promise<string[]> {
    const { rows } = await db.query<{ user_id: string }>(
      "SELECT user_id FROM company_members WHERE company_id = $1",
      [companyId],
    );
    return rows.map((row) => row.user_id);
  }

  // Contenus.

  async pages(): Promise<ContentPageRow[]> {
    const { rows } = await this.pool.query<ContentPageRow>(
      `SELECT kind, language, title, body, version, published, published_at, updated_at FROM content_pages
       ORDER BY kind, language`,
    );
    return rows;
  }

  async page(
    kind: ContentKind,
    language: "fr" | "ar",
    publishedOnly: boolean,
  ): Promise<ContentPageRow | undefined> {
    const { rows } = await this.pool.query<ContentPageRow>(
      `SELECT kind, language, title, body, version, published, published_at, updated_at FROM content_pages
       WHERE kind = $1 AND language = $2 AND ($3 = false OR published)`,
      [kind, language, publishedOnly],
    );
    return rows[0];
  }

  /**
   * Création ou nouvelle version (chaque enregistrement incrémente la version). Publication : instantané figé de
   * la version (titre, texte, empreinte SHA-256, date, auteur), auquel les consentements renvoient (Lot 10.B).
   */
  async savePage(
    db: Queryable,
    kind: ContentKind,
    language: "fr" | "ar",
    input: { title: string; body: string; published: boolean },
    authorUserId: string,
  ): Promise<{ id: string; created: boolean; versionId: string | null }> {
    const { rows } = await db.query<{ id: string; created: boolean; version_id: string | null }>(
      `WITH saved AS (
         INSERT INTO content_pages AS c (kind, language, title, body, published, published_at)
         VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 THEN now() END)
         ON CONFLICT (kind, language) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body,
           published = EXCLUDED.published, version = c.version + 1,
           published_at = CASE WHEN EXCLUDED.published THEN now() ELSE c.published_at END
         RETURNING id, (xmax = 0) AS created, kind, language, version, title, body, published, published_at
       ), snapshot AS (
         INSERT INTO content_page_versions
           (kind, language, version, title, body, body_sha256, published_at, published_by_user_id)
         SELECT kind, language, version, title, body, encode(sha256(convert_to(body, 'UTF8')), 'hex'),
           published_at, $6
         FROM saved WHERE published
         RETURNING id
       )
       SELECT saved.id, saved.created, (SELECT id FROM snapshot) AS version_id FROM saved`,
      [kind, language, input.title, input.body, input.published, authorUserId],
    );
    const row = rows[0];
    if (row === undefined) throw new Error("page non enregistrée");
    return { id: row.id, created: row.created, versionId: row.version_id };
  }

  /** Versions publiées figées, les plus récentes d'abord, avec le nombre de consentements qui les désignent. */
  async contentVersions(filter: {
    kind?: ContentKind | undefined;
    language?: "fr" | "ar" | undefined;
  }): Promise<ContentVersionRow[]> {
    const { rows } = await this.pool.query<ContentVersionRow>(
      `SELECT v.id, v.kind, v.language, v.version, v.title, v.published_at, v.body_sha256,
         (SELECT count(*)::int FROM user_consents c WHERE c.content_page_version_id = v.id) AS accepted_count
       FROM content_page_versions v
       WHERE ($1::text IS NULL OR v.kind = $1) AND ($2::text IS NULL OR v.language = $2)
       ORDER BY v.kind, v.language, v.version DESC
       LIMIT 500`,
      [filter.kind ?? null, filter.language ?? null],
    );
    return rows;
  }

  async contentVersion(id: string): Promise<ContentVersionRow | undefined> {
    const { rows } = await this.pool.query<ContentVersionRow>(
      `SELECT v.id, v.kind, v.language, v.version, v.title, v.body, v.published_at, v.body_sha256,
         (SELECT count(*)::int FROM user_consents c WHERE c.content_page_version_id = v.id) AS accepted_count
       FROM content_page_versions v WHERE v.id = $1`,
      [id],
    );
    return rows[0];
  }

  /** Consentements d'un compte, avec la version publiée acceptée quand elle existe ; compte inconnu : undefined. */
  async userConsents(userId: string): Promise<UserConsentRow[] | undefined> {
    const { rows: users } = await this.pool.query("SELECT 1 FROM users WHERE id = $1", [userId]);
    if (users.length === 0) return undefined;
    const { rows } = await this.pool.query<UserConsentRow>(
      `SELECT c.consent_type, c.document_version, c.document_language, c.accepted_at,
         v.id AS version_id, v.version, v.published_at, v.body_sha256
       FROM user_consents c LEFT JOIN content_page_versions v ON v.id = c.content_page_version_id
       WHERE c.user_id = $1
       ORDER BY c.accepted_at, c.consent_type`,
      [userId],
    );
    return rows;
  }

  async banners(): Promise<BannerRow[]> {
    const { rows } = await this.pool.query<BannerRow>(
      `SELECT id, audience, language, title, body, starts_at, ends_at, is_active FROM banners
       ORDER BY starts_at DESC, id DESC LIMIT 200`,
    );
    return rows;
  }

  async activeBanners(
    audience: "CANDIDATE" | "RECRUITER",
    language: "fr" | "ar",
  ): Promise<BannerRow[]> {
    const { rows } = await this.pool.query<BannerRow>(
      `SELECT id, audience, language, title, body, starts_at, ends_at, is_active FROM banners
       WHERE is_active AND starts_at <= now() AND ends_at > now() AND audience IN ('ALL', $1) AND language = $2
       ORDER BY starts_at DESC, id DESC LIMIT 5`,
      [audience, language],
    );
    return rows;
  }

  async createBanner(db: Queryable, input: BannerInput): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO banners (audience, language, title, body, starts_at, ends_at, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        input.audience,
        input.language,
        input.title,
        input.body,
        input.startsAt,
        input.endsAt,
        input.isActive,
      ],
    );
    return rows[0]?.id ?? "";
  }

  async updateBanner(db: Queryable, id: string, input: BannerInput): Promise<boolean> {
    const { rowCount } = await db.query(
      `UPDATE banners SET audience = $2, language = $3, title = $4, body = $5, starts_at = $6, ends_at = $7,
         is_active = $8 WHERE id = $1`,
      [
        id,
        input.audience,
        input.language,
        input.title,
        input.body,
        input.startsAt,
        input.endsAt,
        input.isActive,
      ],
    );
    return rowCount === 1;
  }

  /** Destinataires d'une communication : comptes actifs du public visé (jamais les comptes d'administration). */
  async audience(db: Queryable, audience: AnnouncementInput["audience"]): Promise<string[]> {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE status = 'ACTIVE' AND role = ANY(
         CASE WHEN $1::text = 'ALL' THEN ARRAY['CANDIDATE', 'RECRUITER'] ELSE ARRAY[$1::text] END)`,
      [audience],
    );
    return rows.map((row) => row.id);
  }

  async appConfig(): Promise<{
    min_version_ios: string | null;
    min_version_android: string | null;
  }> {
    const { rows } = await this.pool.query<{
      min_version_ios: string | null;
      min_version_android: string | null;
    }>("SELECT min_version_ios, min_version_android FROM app_settings WHERE id");
    return rows[0] ?? { min_version_ios: null, min_version_android: null };
  }
}
