import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { CURSOR_AT, toPage } from "../candidate-jobs/pagination.js";
import { EXPERIENCE_YEARS } from "../recruiter/recruiter-discovery.repository.js";
import { OPEN_JOB } from "../candidate-jobs/candidate-jobs.repository.js";
import { VISIBLE_TO_CANDIDATE } from "../speed-meetings/speed-meetings.repository.js";
import type { CampaignInput, CampaignView, CampaignQuery } from "./campaigns.schemas.js";
type DB = pg.Pool | pg.PoolClient;
interface Row {
  id: string;
  company_id: string;
  company_name: string;
  has_logo: boolean;
  title: string;
  body: string;
  kind: CampaignView["kind"];
  sponsored: boolean;
  status: CampaignView["status"];
  job_id: string | null;
  speed_meeting_id: string | null;
  criteria: CampaignInput["criteria"];
  ends_at: Date;
  created_at: Date;
  updated_at: Date;
  cursor_at: string;
  cursor_id: string;
  image_key: string | null;
  image_mime: string | null;
  image_width: number | null;
  image_height: number | null;
  video_key: string | null;
  video_status: "PROCESSING" | "READY" | "FAILED" | null;
  stream_key: string | null;
  video_duration_ms: number | null;
  video_width: number | null;
  video_height: number | null;
}
const missing = () => new ProblemException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND);
const failure = (path: string, code: string, status: number = 400) =>
  new ProblemException(status, status === 409 ? ErrorCode.CONFLICT : ErrorCode.VALIDATION_FAILED, {
    errors: [{ path, code }],
  });
export const CAMPAIGN_SELECT =
  "SELECT m.*,c.name AS company_name,(c.logo_key IS NOT NULL) AS has_logo FROM professional_campaigns m JOIN companies c ON c.id=m.company_id";
const view = (r: Row): CampaignView => ({
  id: r.id,
  company: { id: r.company_id, name: r.company_name, hasLogo: r.has_logo },
  title: r.title,
  body: r.body,
  kind: r.kind,
  sponsored: r.sponsored,
  status: r.status,
  endsAt: r.ends_at.toISOString(),
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  criteria: r.criteria,
  action: {
    kind: r.job_id !== null ? "JOB" : r.speed_meeting_id !== null ? "SPEED_MEETING" : "COMPANY",
    id: r.job_id ?? r.speed_meeting_id ?? r.company_id,
  },
  media: {
    image:
      r.image_key === null || r.image_mime === null
        ? null
        : { mimeType: r.image_mime, width: r.image_width ?? 0, height: r.image_height ?? 0 },
    video:
      r.video_key === null || r.video_status === null
        ? null
        : {
            status: r.video_status,
            durationMs: r.video_duration_ms ?? 0,
            width: r.video_width ?? 0,
            height: r.video_height ?? 0,
            hasStream: r.stream_key !== null,
          },
  },
});
// Shared by feed and event ingestion: targets never bypass blocked companies or private meetings.
export const CANDIDATE_VISIBLE_CAMPAIGN = `m.status='PUBLISHED' AND m.ends_at>now() AND c.verification_status NOT IN ('REJECTED','RESTRICTED')
 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE b.candidate_user_id=$1 AND b.company_id=m.company_id)
 AND (m.job_id IS NULL OR EXISTS(SELECT 1 FROM job_offers j WHERE j.id=m.job_id AND j.removed_at IS NULL AND ${OPEN_JOB("j")}))
 AND (m.speed_meeting_id IS NULL OR EXISTS(SELECT 1 FROM speed_meetings sm WHERE sm.id=m.speed_meeting_id AND ${VISIBLE_TO_CANDIDATE("sm", "$1")}))
 AND ((m.criteria->>'occupationId') IS NULL OR EXISTS(SELECT 1 FROM video_cvs v JOIN occupations o ON o.id=v.occupation_id WHERE v.user_id=$1 AND v.status='PUBLISHED' AND (o.id=(m.criteria->>'occupationId')::uuid OR o.parent_id=(m.criteria->>'occupationId')::uuid)))
 AND ((m.criteria->>'cityId') IS NULL OR EXISTS(SELECT 1 FROM candidate_profiles p JOIN cities ci ON ci.id=(m.criteria->>'cityId')::uuid WHERE p.user_id=$1 AND (p.city_id=ci.id OR EXISTS(SELECT 1 FROM candidate_mobility_regions mr WHERE mr.user_id=$1 AND mr.region_id=ci.region_id))))
 AND ((m.criteria->>'minExperienceYears') IS NULL OR ${EXPERIENCE_YEARS("$1")} >= (m.criteria->>'minExperienceYears')::int)
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(m.criteria->'skillIds') sid WHERE sid::uuid NOT IN (SELECT cs.skill_id FROM candidate_skills cs WHERE cs.user_id=$1 UNION SELECT vs.skill_id FROM video_cvs v JOIN video_cv_skills vs ON vs.video_cv_id=v.id WHERE v.user_id=$1 AND v.status='PUBLISHED'))
 AND ((m.criteria->>'availableBy') IS NULL OR EXISTS(SELECT 1 FROM candidate_profiles p WHERE p.user_id=$1 AND (p.availability='IMMEDIATE' OR (p.availability='FROM_DATE' AND p.available_from<=(m.criteria->>'availableBy')::date))))
 AND ((m.criteria->>'contractTypeId') IS NULL OR EXISTS(SELECT 1 FROM candidate_contract_preferences ct WHERE ct.user_id=$1 AND ct.contract_type_id=(m.criteria->>'contractTypeId')::uuid))`;
@Injectable()
export class CampaignsService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}
  private async transaction<T>(work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const r = await work(db);
      await db.query("COMMIT");
      return r;
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
  }
  private async company(db: DB, user: string, write = false) {
    const { rows } = await db.query<{ id: string; verification_status: string }>(
      `SELECT c.id,c.verification_status FROM companies c JOIN company_members cm ON cm.company_id=c.id WHERE cm.user_id=$1 ${write ? "FOR UPDATE OF c" : ""}`,
      [user],
    );
    const r = rows[0];
    if (!r) throw missing();
    if (write && ["REJECTED", "RESTRICTED"].includes(r.verification_status))
      throw failure("company", "restricted", 409);
    return r.id;
  }
  private async owned(db: DB, company: string, id: string, lock = false) {
    const { rows } = await db.query<Row>(
      `${CAMPAIGN_SELECT} WHERE m.company_id=$1 AND m.id=$2 ${lock ? "FOR UPDATE OF m" : ""}`,
      [company, id],
    );
    const r = rows[0];
    if (!r) throw missing();
    return r;
  }
  private async history(
    db: DB,
    id: string,
    user: string,
    action: string,
    reason: string | null = null,
  ) {
    await db.query(
      "INSERT INTO professional_campaign_history(campaign_id,actor_id,action,reason) VALUES($1,$2,$3,$4)",
      [id, user, action, reason],
    );
  }
  private async validate(db: DB, company: string, input: CampaignInput) {
    if (Date.parse(input.endsAt) <= Date.now()) throw failure("endsAt", "past_date");
    for (const [table, id, path] of [
      ["occupations", input.criteria.occupationId, "criteria.occupationId"],
      ["cities", input.criteria.cityId, "criteria.cityId"],
      ["contract_types", input.criteria.contractTypeId, "criteria.contractTypeId"],
    ] as const) {
      if (id !== null) {
        const { rows } = await db.query(`SELECT id FROM ${table} WHERE id=$1 AND is_active`, [id]);
        if (!rows.length) throw failure(path, "unknown_or_inactive");
      }
    }
    if (input.criteria.skillIds.length) {
      const { rows } = await db.query(
        "SELECT id FROM skills WHERE id=ANY($1::uuid[]) AND is_active",
        [input.criteria.skillIds],
      );
      if (rows.length !== input.criteria.skillIds.length)
        throw failure("criteria.skillIds", "unknown_or_inactive");
    }
    if (input.action.kind !== "COMPANY") {
      const table = input.action.kind === "JOB" ? "job_offers" : "speed_meetings";
      const { rows } = await db.query(`SELECT id FROM ${table} WHERE id=$1 AND company_id=$2`, [
        input.action.id,
        company,
      ]);
      if (!rows.length) throw failure("action.id", "unknown_or_not_owned");
    }
  }
  private async list(query: CampaignQuery, where: string, params: unknown[], sort: string) {
    if (query.companyId) {
      params.push(query.companyId);
      where += ` AND m.company_id=$${params.length}`;
    }
    if (query.cursor) {
      params.push(query.cursor.at, query.cursor.id);
      where += ` AND (${sort},m.id)<($${params.length - 1}::timestamptz,$${params.length}::uuid)`;
    }
    params.push(query.limit + 1);
    const { rows } = await this.pool.query<Row>(
      `${CAMPAIGN_SELECT.replace("m.*", `m.*, ${CURSOR_AT(sort)} AS cursor_at,m.id AS cursor_id`)} WHERE ${where} ORDER BY ${sort} DESC,m.id DESC LIMIT $${params.length}`,
      params,
    );
    return toPage(rows, query.limit, view);
  }
  async listOwned(user: string, q: CampaignQuery) {
    return this.list(q, "m.company_id=$1", [await this.company(this.pool, user)], "m.created_at");
  }
  async listAdmin(q: CampaignQuery) {
    return this.list(q, "TRUE", [], "m.created_at");
  }
  async feed(user: string, q: CampaignQuery) {
    return this.list(q, CANDIDATE_VISIBLE_CAMPAIGN, [user], "m.published_at");
  }
  async getOwned(user: string, id: string) {
    return view(await this.owned(this.pool, await this.company(this.pool, user), id));
  }
  async create(user: string, input: CampaignInput) {
    return this.transaction(async (db) => {
      const company = await this.company(db, user, true);
      await this.validate(db, company, input);
      const { rows } = await db.query<{ id: string }>(
        "INSERT INTO professional_campaigns(company_id,title,body,kind,sponsored,job_id,speed_meeting_id,ends_at,criteria) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",
        [
          company,
          input.title,
          input.body,
          input.kind,
          input.sponsored,
          input.action.kind === "JOB" ? input.action.id : null,
          input.action.kind === "SPEED_MEETING" ? input.action.id : null,
          input.endsAt,
          JSON.stringify(input.criteria),
        ],
      );
      const id = rows[0]?.id;
      if (!id) throw new Error("Campaign insert failed");
      await this.history(db, id, user, "CREATE");
      return view(await this.owned(db, company, id));
    });
  }
  async update(user: string, id: string, input: CampaignInput) {
    return this.transaction(async (db) => {
      const company = await this.company(db, user, true);
      const row = await this.owned(db, company, id, true);
      if (row.status !== "DRAFT") throw failure("status", "edit_draft_only", 409);
      await this.validate(db, company, input);
      await db.query(
        "UPDATE professional_campaigns SET title=$2,body=$3,kind=$4,sponsored=$5,job_id=$6,speed_meeting_id=$7,ends_at=$8,criteria=$9,updated_at=now() WHERE id=$1",
        [
          id,
          input.title,
          input.body,
          input.kind,
          input.sponsored,
          input.action.kind === "JOB" ? input.action.id : null,
          input.action.kind === "SPEED_MEETING" ? input.action.id : null,
          input.endsAt,
          JSON.stringify(input.criteria),
        ],
      );
      await this.history(db, id, user, "UPDATE");
      return view(await this.owned(db, company, id));
    });
  }
  async state(user: string, id: string, status: "PUBLISHED" | "PAUSED" | "CLOSED") {
    return this.transaction(async (db) => {
      const company = await this.company(db, user, true);
      const r = await this.owned(db, company, id, true);
      const allowed =
        status === "PUBLISHED"
          ? ["DRAFT", "PAUSED"]
          : status === "PAUSED"
            ? ["PUBLISHED"]
            : ["DRAFT", "PUBLISHED", "PAUSED"];
      if (!allowed.includes(r.status)) throw failure("status", "invalid_status", 409);
      if (status === "PUBLISHED") {
        if (r.ends_at.getTime() <= Date.now()) throw failure("endsAt", "expired", 409);
        // Vidéo de l'annonce : publiée seulement une fois traitée (même règle que le CV vidéo).
        if (r.video_status === "PROCESSING") throw failure("video", "processing", 409);
        if (r.video_status === "FAILED") throw failure("video", "processing_failed", 409);
        if (r.job_id) {
          const { rows } = await db.query(
            `SELECT id FROM job_offers j WHERE j.id=$1 AND j.removed_at IS NULL AND ${OPEN_JOB("j")}`,
            [r.job_id],
          );
          if (!rows.length) throw failure("action", "target_unavailable", 409);
        }
        if (r.speed_meeting_id) {
          const { rows } = await db.query(
            "SELECT id FROM speed_meetings WHERE id=$1 AND status IN ('PUBLISHED','LIVE') AND ends_at>now() AND access<>'INVITATION'",
            [r.speed_meeting_id],
          );
          if (!rows.length) throw failure("action", "target_unavailable", 409);
        }
      }
      await db.query(
        "UPDATE professional_campaigns SET status=$2,published_at=CASE WHEN $2='PUBLISHED' THEN COALESCE(published_at,now()) ELSE published_at END,updated_at=now() WHERE id=$1",
        [id, status],
      );
      await this.history(db, id, user, status);
      return view(await this.owned(db, company, id));
    });
  }
  async event(user: string, id: string, kind: "IMPRESSION" | "VIEW" | "CLICK") {
    const { rows } = await this.pool.query<{ visible: boolean }>(
      `WITH eligible AS (${CAMPAIGN_SELECT} WHERE m.id=$2 AND ${CANDIDATE_VISIBLE_CAMPAIGN}),saved AS (INSERT INTO professional_campaign_events(campaign_id,user_id,kind) SELECT id,$1,$3 FROM eligible ON CONFLICT(campaign_id,user_id,kind) DO UPDATE SET occurred_at=professional_campaign_events.occurred_at RETURNING campaign_id) SELECT EXISTS(SELECT 1 FROM saved) AS visible`,
      [user, id, kind],
    );
    if (!rows[0]?.visible) throw missing();
  }
  async metrics(user: string, id: string) {
    await this.owned(this.pool, await this.company(this.pool, user), id);
    const { rows } = await this.pool.query<{
      impressions: number;
      views: number;
      clicks: number;
      applications: number;
      registrations: number;
    }>(
      `SELECT
 (SELECT count(*)::int FROM professional_campaign_events WHERE campaign_id=m.id AND kind='IMPRESSION') AS impressions,
 (SELECT count(*)::int FROM professional_campaign_events WHERE campaign_id=m.id AND kind='VIEW') AS views,
 (SELECT count(*)::int FROM professional_campaign_events WHERE campaign_id=m.id AND kind='CLICK') AS clicks,
 (SELECT count(*)::int FROM applications a WHERE a.job_offer_id=m.job_id AND m.id=(SELECT ce.campaign_id FROM professional_campaign_events ce JOIN professional_campaigns cm ON cm.id=ce.campaign_id WHERE ce.user_id=a.user_id AND ce.kind='CLICK' AND cm.job_id=a.job_offer_id AND ce.occurred_at<=a.created_at ORDER BY ce.occurred_at DESC,ce.campaign_id DESC LIMIT 1)) AS applications,
 (SELECT count(*)::int FROM speed_meeting_registrations r WHERE r.speed_meeting_id=m.speed_meeting_id AND r.status IN ('CONFIRMED','WAITLISTED') AND m.id=(SELECT ce.campaign_id FROM professional_campaign_events ce JOIN professional_campaigns cm ON cm.id=ce.campaign_id WHERE ce.user_id=r.candidate_user_id AND ce.kind='CLICK' AND cm.speed_meeting_id=r.speed_meeting_id AND ce.occurred_at<=r.created_at ORDER BY ce.occurred_at DESC,ce.campaign_id DESC LIMIT 1)) AS registrations
 FROM professional_campaigns m WHERE m.id=$1`,
      [id],
    );
    return { ...rows[0], cost: null };
  }
  async remove(user: string, id: string, reason: string) {
    return this.transaction(async (db) => {
      const { rows } = await db.query(
        "SELECT id FROM professional_campaigns WHERE id=$1 FOR UPDATE",
        [id],
      );
      if (!rows.length) throw missing();
      await db.query(
        "UPDATE professional_campaigns SET status='REMOVED',updated_at=now() WHERE id=$1",
        [id],
      );
      await this.history(db, id, user, "REMOVE", reason);
      const result = await db.query<Row>(`${CAMPAIGN_SELECT} WHERE m.id=$1`, [id]);
      const row = result.rows[0];
      if (!row) throw missing();
      return view(row);
    });
  }
}
