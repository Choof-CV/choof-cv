import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { CURSOR_AT, type Cursor } from "../candidate-jobs/pagination.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { OfferFeatures } from "../matching/matching.engine.js";
import {
  EXPERIENCE_YEARS,
  VISIBLE_TO_COMPANY,
} from "../recruiter/recruiter-discovery.repository.js";
import type { SpeedMeetingNotificationKind } from "../notifications/notifications.schemas.js";
import {
  type Attendance,
  type RegistrationCursor,
  type RegistrationStatus,
  SPEED_MEETING_TIME_ZONE,
  type SpeedMeetingDecision,
  type SpeedMeetingInput,
  type SpeedMeetingStatus,
} from "./speed-meetings.schemas.js";

export type Queryable = pg.Pool | pg.PoolClient;
type Reference = { id: string; code: string; labelFr: string; labelAr: string };
type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

const TZ = `'${SPEED_MEETING_TIME_ZONE}'`;
const reference = (alias: string) =>
  `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE json_build_object('id', ${alias}.id, 'code', ${alias}.code,
     'labelFr', ${alias}.label_fr, 'labelAr', ${alias}.label_ar) END`;
const ISO = (expression: string) =>
  `to_char((${expression}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Début du créneau d'une inscription confirmée (alias `m` événement, `r` inscription). */
export const SLOT_START = (m: string, r: string) =>
  `(${m}.starts_at + ${r}.slot_index * ${m}.interview_minutes * interval '1 minute')`;

/** Compte actif et aucun blocage entre le candidat (`p`) et l'entreprise de l'événement (`m`). */
const REACHABLE = (
  m: string,
  p: string,
) => `(EXISTS (SELECT 1 FROM users xu WHERE xu.id = ${p}.user_id
      AND xu.status = 'ACTIVE')
    AND NOT EXISTS (SELECT 1 FROM blocks xb WHERE xb.candidate_user_id = ${p}.user_id
      AND xb.company_id = ${m}.company_id))`;

/**
 * Candidat (`p`) éligible aux critères de l'événement (`m`) (§9.4 « vérification de l'éligibilité ») : métier ou
 * famille du CV vidéo publié, région (ville ou mobilité), expérience minimale, compétences exigées (profil ou CV
 * vidéo publié), disponibilité au jour de l'événement. UNE seule définition : inscription, alerte ciblée, vue.
 */
export const ELIGIBLE = (m: string, p: string) => `(${REACHABLE(m, p)}
    AND (${m}.occupation_id IS NULL OR EXISTS (SELECT 1 FROM video_cvs ev JOIN occupations eo ON eo.id = ev.occupation_id
      WHERE ev.user_id = ${p}.user_id AND ev.status = 'PUBLISHED'
        AND (eo.id = ${m}.occupation_id OR eo.parent_id = ${m}.occupation_id)))
    AND (${m}.region_id IS NULL
      OR EXISTS (SELECT 1 FROM cities ec WHERE ec.id = ${p}.city_id AND ec.region_id = ${m}.region_id)
      OR EXISTS (SELECT 1 FROM candidate_mobility_regions em WHERE em.user_id = ${p}.user_id
        AND em.region_id = ${m}.region_id))
    AND (${m}.min_experience_years IS NULL OR ${EXPERIENCE_YEARS(`${p}.user_id`)} >= ${m}.min_experience_years)
    AND NOT EXISTS (SELECT 1 FROM speed_meeting_skills es WHERE es.speed_meeting_id = ${m}.id
      AND es.skill_id NOT IN (SELECT cs.skill_id FROM candidate_skills cs WHERE cs.user_id = ${p}.user_id
        UNION SELECT vs.skill_id FROM video_cvs v2 JOIN video_cv_skills vs ON vs.video_cv_id = v2.id
          WHERE v2.user_id = ${p}.user_id AND v2.status = 'PUBLISHED'))
    AND (NOT ${m}.available_by_event OR ${p}.availability = 'IMMEDIATE'
      OR (${p}.availability = 'FROM_DATE' AND ${p}.available_from <= (${m}.starts_at AT TIME ZONE ${TZ})::date)))`;

/**
 * Événement visible par le candidat `${user}` (fil professionnel, §9.4 « Diffusion ») : publié ou en cours, non
 * terminé, entreprise ni refusée ni restreinte, aucun blocage, et pour un accès « invités » : invitation reçue.
 */
export const VISIBLE_TO_CANDIDATE = (
  m: string,
  user: string,
) => `(${m}.status IN ('PUBLISHED', 'LIVE')
    AND ${m}.ends_at > now()
    AND EXISTS (SELECT 1 FROM companies vc WHERE vc.id = ${m}.company_id
      AND vc.verification_status NOT IN ('REJECTED', 'RESTRICTED'))
    AND NOT EXISTS (SELECT 1 FROM blocks vb WHERE vb.candidate_user_id = ${user} AND vb.company_id = ${m}.company_id)
    AND (${m}.access <> 'INVITATION' OR EXISTS (SELECT 1 FROM speed_meeting_registrations vr
      WHERE vr.speed_meeting_id = ${m}.id AND vr.candidate_user_id = ${user} AND vr.invited_at IS NOT NULL)))`;

export interface DashboardCounts {
  confirmed: number;
  waitlisted: number;
  invited: number;
  declined: number;
  cancelled: number;
  checkedIn: number;
  inInterview: number;
  done: number;
  noShow: number;
  decisions: Record<SpeedMeetingDecision, number>;
}

export interface MeetingRow {
  id: string;
  company_id: string;
  status: SpeedMeetingStatus;
  title: string;
  description: string | null;
  mode: "IN_PERSON" | "REMOTE";
  address: string | null;
  visio_url: string | null;
  access: "PUBLIC" | "REGISTRATION" | "INVITATION";
  urgent: boolean;
  starts_at: Date;
  ends_at: Date;
  date: string;
  start_time: string;
  end_time: string;
  interview_minutes: number;
  places: number;
  alert_reach: number | null;
  alerted_at: Date | null;
  alerted_count: number | null;
  cancel_reason: string | null;
  removed_at: Date | null;
  removal_reason: string | null;
  published_at: Date | null;
  opened_at: Date | null;
  closed_at: Date | null;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
  city: Reference & { regionId: string };
  company: { id: string; name: string; verificationStatus: string };
  job_offer: { id: string; title: string } | null;
  occupation: Reference | null;
  region: Reference | null;
  min_experience_years: number | null;
  available_by_event: boolean;
  skills: Reference[];
  dashboard: DashboardCounts;
}

const DECISION_COUNTS = `json_build_object('SHORTLISTED', count(*) FILTER (WHERE r.decision = 'SHORTLISTED'),
    'FURTHER_INTERVIEW', count(*) FILTER (WHERE r.decision = 'FURTHER_INTERVIEW'),
    'HIRED', count(*) FILTER (WHERE r.decision = 'HIRED'),
    'REJECTED', count(*) FILTER (WHERE r.decision = 'REJECTED'),
    'TO_REVIEW', count(*) FILTER (WHERE r.decision = 'TO_REVIEW'))`;

/** Événement complet (alias `m`) : horaires locaux, références, critères et tableau de bord. */
const MEETING = (
  extra = "",
) => `SELECT m.id, m.company_id, m.status, m.title, m.description, m.mode, m.address,
    m.visio_url, m.access, m.urgent, m.starts_at, m.ends_at,
    to_char(m.starts_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS date,
    to_char(m.starts_at AT TIME ZONE ${TZ}, 'HH24:MI') AS start_time,
    to_char(m.ends_at AT TIME ZONE ${TZ}, 'HH24:MI') AS end_time,
    m.interview_minutes, m.places, m.alert_reach, m.alerted_at, m.alerted_count, m.cancel_reason,
    m.removed_at, m.removal_reason,
    m.published_at, m.opened_at, m.closed_at, m.cancelled_at, m.created_at, m.updated_at,
    json_build_object('id', ci.id, 'code', ci.code, 'labelFr', ci.label_fr, 'labelAr', ci.label_ar,
      'regionId', ci.region_id) AS city,
    json_build_object('id', co.id, 'name', co.name, 'verificationStatus', co.verification_status) AS company,
    CASE WHEN jo.id IS NULL THEN NULL ELSE json_build_object('id', jo.id, 'title', jo.title) END AS job_offer,
    ${reference("oc")} AS occupation, ${reference("rg")} AS region, m.min_experience_years, m.available_by_event,
    COALESCE((SELECT json_agg(json_build_object('id', s.id, 'code', s.code, 'labelFr', s.label_fr,
                'labelAr', s.label_ar) ORDER BY s.label_fr, s.code)
              FROM speed_meeting_skills ms JOIN skills s ON s.id = ms.skill_id WHERE ms.speed_meeting_id = m.id),
             '[]'::json) AS skills,
    (SELECT json_build_object('confirmed', count(*) FILTER (WHERE r.status = 'CONFIRMED'),
       'waitlisted', count(*) FILTER (WHERE r.status = 'WAITLISTED'),
       'invited', count(*) FILTER (WHERE r.status = 'INVITED'),
       'declined', count(*) FILTER (WHERE r.status = 'DECLINED'),
       'cancelled', count(*) FILTER (WHERE r.status = 'CANCELLED'),
       'checkedIn', count(*) FILTER (WHERE r.attendance IN ('CHECKED_IN', 'IN_INTERVIEW', 'DONE')),
       'inInterview', count(*) FILTER (WHERE r.attendance = 'IN_INTERVIEW'),
       'done', count(*) FILTER (WHERE r.attendance = 'DONE'),
       'noShow', count(*) FILTER (WHERE r.attendance = 'NO_SHOW'),
       'decisions', ${DECISION_COUNTS})
     FROM speed_meeting_registrations r WHERE r.speed_meeting_id = m.id) AS dashboard${extra}
  FROM speed_meetings m
    JOIN cities ci ON ci.id = m.city_id
    JOIN companies co ON co.id = m.company_id
    LEFT JOIN job_offers jo ON jo.id = m.job_offer_id
    LEFT JOIN occupations oc ON oc.id = m.occupation_id
    LEFT JOIN regions rg ON rg.id = m.region_id`;

export interface LockedMeeting {
  id: string;
  company_id: string;
  status: SpeedMeetingStatus;
  mode: "IN_PERSON" | "REMOTE";
  access: "PUBLIC" | "REGISTRATION" | "INVITATION";
  urgent: boolean;
  visio_url: string | null;
  places: number;
  starts_at: Date;
  ends_at: Date;
  alert_reach: number | null;
}

export interface RegistrationRow {
  id: string;
  speed_meeting_id: string;
  candidate_user_id: string;
  status: RegistrationStatus;
  invited_at: Date | null;
  slot_index: number | null;
  attendance: Attendance;
  decision: SpeedMeetingDecision | null;
}

export interface RecruiterRegistrationRow extends RegistrationRow {
  slot_starts_at: Date | null;
  waitlist_position: number | null;
  first_name: string;
  last_name: string;
  headline: string | null;
  city: Reference | null;
  experience_years: number;
  video_cv_id: string | null;
  checked_in_at: Date | null;
  called_at: Date | null;
  finished_at: Date | null;
  decided_at: Date | null;
  created_at: Date;
}

export interface CandidateMeetingRow extends MeetingRow {
  eligible: boolean;
  registration:
    | (RegistrationRow & {
        slot_starts_at: string | null;
        waitlist_position: number | null;
        queue_position: number | null;
        present: number;
        interview_in_progress: boolean;
      })
    | null;
}

const REGISTRATION_STATE = (m: string, user: string) => `(SELECT json_build_object(
      'id', r.id, 'speed_meeting_id', r.speed_meeting_id, 'candidate_user_id', r.candidate_user_id,
      'status', r.status, 'invited_at', r.invited_at, 'slot_index', r.slot_index, 'attendance', r.attendance,
      'decision', r.decision,
      'slot_starts_at', CASE WHEN r.slot_index IS NULL THEN NULL ELSE ${ISO(SLOT_START(m, "r"))} END,
      'waitlist_position', CASE WHEN r.status <> 'WAITLISTED' THEN NULL ELSE 1 + (SELECT count(*)
        FROM speed_meeting_registrations w WHERE w.speed_meeting_id = r.speed_meeting_id AND w.status = 'WAITLISTED'
          AND (w.waitlisted_at, w.id) < (r.waitlisted_at, r.id)) END,
      'queue_position', CASE WHEN r.attendance <> 'CHECKED_IN' THEN NULL ELSE 1 + (SELECT count(*)
        FROM speed_meeting_registrations q WHERE q.speed_meeting_id = r.speed_meeting_id
          AND q.attendance = 'CHECKED_IN' AND q.slot_index < r.slot_index) END,
      'present', (SELECT count(*) FROM speed_meeting_registrations q WHERE q.speed_meeting_id = r.speed_meeting_id
          AND q.attendance = 'CHECKED_IN'),
      'interview_in_progress', EXISTS (SELECT 1 FROM speed_meeting_registrations q
          WHERE q.speed_meeting_id = r.speed_meeting_id AND q.attendance = 'IN_INTERVIEW'))
    FROM speed_meeting_registrations r WHERE r.speed_meeting_id = ${m}.id AND r.candidate_user_id = ${user})`;

/** Rang et clé de l'ordre des inscriptions (pagination par curseur, SM-9). */
const REGISTRATION_RANK = `(CASE r.status WHEN 'CONFIRMED' THEN 0 WHEN 'WAITLISTED' THEN 1 WHEN 'INVITED' THEN 2
    ELSE 3 END)`;
const REGISTRATION_KEY = `(CASE WHEN r.status = 'CONFIRMED' THEN r.slot_index::numeric
    WHEN r.status = 'WAITLISTED' THEN extract(epoch FROM r.waitlisted_at) ELSE extract(epoch FROM r.created_at) END)`;
/** Inscription vue par l'entreprise `$1` (alias `r`, `m`, `p`, `ci`). */
const REGISTRATION_SELECT = `SELECT r.id, r.speed_meeting_id, r.candidate_user_id, r.status, r.invited_at, r.slot_index,
    r.attendance, r.decision, CASE WHEN r.slot_index IS NULL THEN NULL ELSE ${SLOT_START("m", "r")} END AS slot_starts_at,
    CASE WHEN r.status <> 'WAITLISTED' THEN NULL ELSE (1 + (SELECT count(*) FROM speed_meeting_registrations w
      WHERE w.speed_meeting_id = r.speed_meeting_id AND w.status = 'WAITLISTED'
        AND (w.waitlisted_at, w.id) < (r.waitlisted_at, r.id)))::int END AS waitlist_position,
    p.first_name, p.last_name, p.headline, ${reference("ci")} AS city,
    ${EXPERIENCE_YEARS("p.user_id")} AS experience_years,
    (SELECT v.id FROM video_cvs v WHERE v.user_id = p.user_id AND ${VISIBLE_TO_COMPANY("v", "p")}
      ORDER BY v.published_at DESC LIMIT 1) AS video_cv_id,
    r.checked_in_at, r.called_at, r.finished_at, r.decided_at, r.created_at`;
const REGISTRATION_FROM = `FROM speed_meeting_registrations r
    JOIN speed_meetings m ON m.id = r.speed_meeting_id
    JOIN candidate_profiles p ON p.user_id = r.candidate_user_id
    LEFT JOIN cities ci ON ci.id = p.city_id`;

/**
 * Candidat joignable pour un rappel (SM-6) : compte actif, aucun blocage avec l'entreprise de l'événement.
 */
const REMINDABLE = (
  m: string,
  r: string,
) => `(EXISTS (SELECT 1 FROM users ru WHERE ru.id = ${r}.candidate_user_id
      AND ru.status = 'ACTIVE')
    AND NOT EXISTS (SELECT 1 FROM blocks rb WHERE rb.candidate_user_id = ${r}.candidate_user_id
      AND rb.company_id = ${m}.company_id))`;

/** Speed Meetings (Lot 9) : toute requête de l'entreprise est filtrée par l'entreprise de la session. */
@Injectable()
export class SpeedMeetingsRepository {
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

  // Événements (entreprise).

  async find(
    companyId: string,
    id: string,
    db: Queryable = this.pool,
  ): Promise<MeetingRow | undefined> {
    const { rows } = await db.query<MeetingRow>(
      `${MEETING()} WHERE m.id = $1 AND m.company_id = $2`,
      [id, companyId],
    );
    return rows[0];
  }

  async list(
    companyId: string,
    query: { status?: SpeedMeetingStatus; cursor?: Cursor; limit: number },
  ): Promise<Paged<MeetingRow>[]> {
    const params: unknown[] = [companyId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["m.company_id = $1"];
    if (query.status !== undefined) conditions.push(`m.status = ${add(query.status)}`);
    if (query.cursor !== undefined) {
      conditions.push(
        `(m.starts_at, m.id) < (${add(query.cursor.at)}::timestamptz, ${add(query.cursor.id)}::uuid)`,
      );
    }
    const { rows } = await this.pool.query<Paged<MeetingRow>>(
      `${MEETING(`, ${CURSOR_AT("m.starts_at")} AS cursor_at, m.id AS cursor_id`)}
       WHERE ${conditions.join(" AND ")} ORDER BY m.starts_at DESC, m.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  async lock(db: Queryable, id: string, companyId?: string): Promise<LockedMeeting | undefined> {
    const { rows } = await db.query<LockedMeeting>(
      `SELECT id, company_id, status, mode, access, urgent, visio_url, places, starts_at, ends_at, alert_reach
       FROM speed_meetings WHERE id = $1 AND ($2::uuid IS NULL OR company_id = $2) FOR UPDATE`,
      [id, companyId ?? null],
    );
    return rows[0];
  }

  /** Référentiels et offre choisis : actifs, validés, offre de l'entreprise non archivée. */
  async unselectable(
    db: Queryable,
    companyId: string,
    input: SpeedMeetingInput,
  ): Promise<{ path: string; code: string }[]> {
    const issues: { path: string; code: string }[] = [];
    const check = async (path: string, id: string | null, sql: string, params: unknown[] = []) => {
      if (id === null) return;
      const { rowCount } = await db.query(sql, [id, ...params]);
      if (rowCount !== 1) issues.push({ path, code: "unknown_or_inactive" });
    };
    await check(
      "cityId",
      input.cityId,
      `SELECT 1 FROM cities c JOIN regions r ON r.id = c.region_id WHERE c.id = $1 AND c.is_active AND r.is_active`,
    );
    await check(
      "criteria.occupationId",
      input.criteria.occupationId,
      `SELECT 1 FROM occupations o LEFT JOIN occupations p ON p.id = o.parent_id
       WHERE o.id = $1 AND o.is_active AND (o.parent_id IS NULL OR p.is_active)`,
    );
    await check(
      "criteria.regionId",
      input.criteria.regionId,
      "SELECT 1 FROM regions WHERE id = $1 AND is_active",
    );
    for (const [index, skillId] of input.criteria.skillIds.entries()) {
      await check(
        `criteria.skillIds.${String(index)}`,
        skillId,
        "SELECT 1 FROM skills WHERE id = $1 AND is_active AND status = 'APPROVED'",
      );
    }
    await check(
      "jobOfferId",
      input.jobOfferId,
      "SELECT 1 FROM job_offers WHERE id = $1 AND company_id = $2 AND status <> 'ARCHIVED'",
      [companyId],
    );
    return issues;
  }

  private fields(input: SpeedMeetingInput): unknown[] {
    return [
      input.title,
      input.description,
      input.jobOfferId,
      input.cityId,
      input.mode,
      input.address,
      input.mode === "REMOTE" ? input.visioUrl : null,
      input.access,
      input.urgent,
      input.date,
      input.startTime,
      input.endTime,
      input.interviewMinutes,
      input.places,
      input.criteria.occupationId,
      input.criteria.regionId,
      input.criteria.minExperienceYears,
      input.criteria.availableByEvent,
      input.alertReach,
    ];
  }

  async insert(
    db: Queryable,
    companyId: string,
    userId: string,
    input: SpeedMeetingInput,
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO speed_meetings (company_id, created_by_user_id, title, description, job_offer_id, city_id, mode,
         address, visio_url, access, urgent, starts_at, ends_at, interview_minutes, places, occupation_id, region_id,
         min_experience_years, available_by_event, alert_reach)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
         ($12::date + $13::time) AT TIME ZONE ${TZ}, ($12::date + $14::time) AT TIME ZONE ${TZ},
         $15, $16, $17, $18, $19, $20, $21)
       RETURNING id`,
      [companyId, userId, ...this.fields(input)],
    );
    const id = rows[0]?.id ?? "";
    await this.replaceSkills(db, id, input.criteria.skillIds);
    return id;
  }

  async update(db: Queryable, id: string, input: SpeedMeetingInput): Promise<void> {
    await db.query(
      `UPDATE speed_meetings SET title = $2, description = $3, job_offer_id = $4, city_id = $5, mode = $6,
         address = $7, visio_url = $8, access = $9, urgent = $10,
         starts_at = ($11::date + $12::time) AT TIME ZONE ${TZ}, ends_at = ($11::date + $13::time) AT TIME ZONE ${TZ},
         interview_minutes = $14, places = $15, occupation_id = $16, region_id = $17, min_experience_years = $18,
         available_by_event = $19, alert_reach = $20
       WHERE id = $1`,
      [id, ...this.fields(input)],
    );
    await this.replaceSkills(db, id, input.criteria.skillIds);
  }

  private async replaceSkills(db: Queryable, id: string, skillIds: string[]): Promise<void> {
    await db.query("DELETE FROM speed_meeting_skills WHERE speed_meeting_id = $1", [id]);
    if (skillIds.length > 0) {
      await db.query(
        `INSERT INTO speed_meeting_skills (speed_meeting_id, skill_id) SELECT $1, unnest($2::uuid[])`,
        [id, skillIds],
      );
    }
  }

  /** Nouveaux horaires : début et fin (instants) calculés comme à l'enregistrement. */
  async scheduleOf(
    db: Queryable,
    input: Pick<SpeedMeetingInput, "date" | "startTime" | "endTime">,
  ): Promise<{ starts_at: Date; ends_at: Date }> {
    const { rows } = await db.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT ($1::date + $2::time) AT TIME ZONE ${TZ} AS starts_at, ($1::date + $3::time) AT TIME ZONE ${TZ} AS ends_at`,
      [input.date, input.startTime, input.endTime],
    );
    const row = rows[0];
    if (row === undefined) throw new Error("horaires non calculés");
    return row;
  }

  async setStatus(
    db: Queryable,
    id: string,
    status: SpeedMeetingStatus,
    cancelReason: string | null = null,
  ): Promise<void> {
    const dates: Record<SpeedMeetingStatus, string> = {
      DRAFT: "published_at = NULL",
      PUBLISHED: "published_at = now()",
      LIVE: "opened_at = now()",
      ENDED: "closed_at = now()",
      CANCELLED: "cancelled_at = now(), cancel_reason = $3",
      // Retrait : par `remove` seulement (motif, auteur).
      REMOVED: "removed_at = now()",
    };
    await db.query(
      `UPDATE speed_meetings SET status = $2, ${dates[status]} WHERE id = $1`,
      status === "CANCELLED" ? [id, status, cancelReason] : [id, status],
    );
  }

  async verificationStatus(db: Queryable, companyId: string): Promise<string | undefined> {
    const { rows } = await db.query<{ verification_status: string }>(
      "SELECT verification_status FROM companies WHERE id = $1",
      [companyId],
    );
    return rows[0]?.verification_status;
  }

  // Inscriptions.

  /**
   * Inscriptions de l'événement, paginées (SM-9) : confirmées dans l'ordre de passage, liste d'attente dans l'ordre
   * d'arrivée, invitations, puis les autres. Clé de tri totale (rang, clé, identifiant) : ni doublon ni saut.
   */
  async registrations(
    companyId: string,
    meetingId: string,
    page: { status?: RegistrationStatus; cursor?: RegistrationCursor; limit: number },
  ): Promise<(RecruiterRegistrationRow & { cursor_rank: number; cursor_key: string })[]> {
    const params: unknown[] = [companyId, meetingId, page.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["m.company_id = $1", "r.speed_meeting_id = $2"];
    if (page.status !== undefined) conditions.push(`r.status = ${add(page.status)}`);
    if (page.cursor !== undefined) {
      conditions.push(
        `(${REGISTRATION_RANK}, ${REGISTRATION_KEY}, r.id) > (${add(page.cursor.rank)}::int, ${add(page.cursor.key)}::numeric, ${add(page.cursor.id)}::uuid)`,
      );
    }
    const { rows } = await this.pool.query<
      RecruiterRegistrationRow & { cursor_rank: number; cursor_key: string }
    >(
      `${REGISTRATION_SELECT}, ${REGISTRATION_RANK} AS cursor_rank, ${REGISTRATION_KEY}::text AS cursor_key
       ${REGISTRATION_FROM}
       WHERE ${conditions.join(" AND ")}
       ORDER BY ${REGISTRATION_RANK}, ${REGISTRATION_KEY}, r.id LIMIT $3`,
      params,
    );
    return rows;
  }

  /** Une inscription de l'événement de l'entreprise. */
  async registration(
    companyId: string,
    meetingId: string,
    registrationId: string,
  ): Promise<RecruiterRegistrationRow | undefined> {
    const { rows } = await this.pool.query<RecruiterRegistrationRow>(
      `${REGISTRATION_SELECT} ${REGISTRATION_FROM}
       WHERE m.company_id = $1 AND r.speed_meeting_id = $2 AND r.id = $3`,
      [companyId, meetingId, registrationId],
    );
    return rows[0];
  }

  /** Contexte d'un entretien en direct côté entreprise : état de l'événement, durée, présence du candidat. */
  async liveContext(
    companyId: string,
    meetingId: string,
    registrationId: string,
  ): Promise<{ status: string; interview_minutes: number; attendance: string } | undefined> {
    const { rows } = await this.pool.query<{
      status: string;
      interview_minutes: number;
      attendance: string;
    }>(
      `SELECT m.status, m.interview_minutes, r.attendance
       FROM speed_meeting_registrations r JOIN speed_meetings m ON m.id = r.speed_meeting_id
       WHERE m.company_id = $1 AND m.id = $2 AND r.id = $3`,
      [companyId, meetingId, registrationId],
    );
    return rows[0];
  }

  async lockRegistration(
    db: Queryable,
    meetingId: string,
    registrationId: string,
  ): Promise<RegistrationRow | undefined> {
    const { rows } = await db.query<RegistrationRow>(
      `SELECT id, speed_meeting_id, candidate_user_id, status, invited_at, slot_index, attendance, decision
       FROM speed_meeting_registrations WHERE id = $2 AND speed_meeting_id = $1 FOR UPDATE`,
      [meetingId, registrationId],
    );
    return rows[0];
  }

  async registrationOf(
    db: Queryable,
    meetingId: string,
    userId: string,
  ): Promise<RegistrationRow | undefined> {
    const { rows } = await db.query<RegistrationRow>(
      `SELECT id, speed_meeting_id, candidate_user_id, status, invited_at, slot_index, attendance, decision
       FROM speed_meeting_registrations WHERE speed_meeting_id = $1 AND candidate_user_id = $2 FOR UPDATE`,
      [meetingId, userId],
    );
    return rows[0];
  }

  /** Premier créneau libre (ordre de passage), sous les places de l'événement ; `null` si complet. */
  async freeSlot(db: Queryable, meetingId: string, places: number): Promise<number | null> {
    const { rows } = await db.query<{ slot: number }>(
      `SELECT s AS slot FROM generate_series(0, $2::int - 1) s
       WHERE NOT EXISTS (SELECT 1 FROM speed_meeting_registrations r WHERE r.speed_meeting_id = $1
         AND r.status = 'CONFIRMED' AND r.slot_index = s)
       ORDER BY s LIMIT 1`,
      [meetingId, places],
    );
    return rows[0]?.slot ?? null;
  }

  async insertRegistration(
    db: Queryable,
    meetingId: string,
    userId: string,
    state: { status: RegistrationStatus; slot: number | null; invited: boolean },
  ): Promise<void> {
    await db.query(
      `INSERT INTO speed_meeting_registrations (speed_meeting_id, candidate_user_id, status, slot_index,
         waitlisted_at, invited_at)
       VALUES ($1, $2, $3, $4, CASE WHEN $3 = 'WAITLISTED' THEN now() END, CASE WHEN $5 THEN now() END)`,
      [meetingId, userId, state.status, state.slot, state.invited],
    );
  }

  /** Nouveau statut d'inscription (créneau, liste d'attente et présence cohérents). */
  async setRegistration(
    db: Queryable,
    id: string,
    state: { status: RegistrationStatus; slot: number | null; invite?: boolean },
  ): Promise<void> {
    await db.query(
      `UPDATE speed_meeting_registrations SET status = $2, slot_index = $3,
         waitlisted_at = CASE WHEN $2 = 'WAITLISTED' THEN coalesce(waitlisted_at, now()) END,
         attendance = CASE WHEN $2 = 'CONFIRMED' THEN attendance ELSE 'NONE' END,
         checked_in_at = CASE WHEN $2 = 'CONFIRMED' THEN checked_in_at END,
         invited_at = CASE WHEN $4 THEN now() ELSE invited_at END,
         reminder_event_sent_at = CASE WHEN $2 = 'CONFIRMED' THEN reminder_event_sent_at END,
         reminder_slot_sent_at = CASE WHEN $2 = 'CONFIRMED' THEN reminder_slot_sent_at END
       WHERE id = $1`,
      [id, state.status, state.slot, state.invite === true],
    );
  }

  /** Called under the event lock: first present candidate in slot order. */
  async nextToCall(
    db: Queryable,
    meetingId: string,
  ): Promise<{ id: string | null; inProgress: boolean }> {
    const { rows } = await db.query<{ id: string | null; in_progress: boolean }>(
      `SELECT (SELECT r.id FROM speed_meeting_registrations r JOIN users u ON u.id = r.candidate_user_id
        WHERE r.speed_meeting_id = $1 AND r.status = 'CONFIRMED' AND r.attendance = 'CHECKED_IN'
          AND u.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM blocks b JOIN speed_meetings m ON m.id = r.speed_meeting_id
            WHERE b.candidate_user_id = r.candidate_user_id AND b.company_id = m.company_id)
        ORDER BY r.slot_index, r.id LIMIT 1) AS id,
        EXISTS (SELECT 1 FROM speed_meeting_registrations r WHERE r.speed_meeting_id = $1
          AND r.attendance = 'IN_INTERVIEW') AS in_progress`,
      [meetingId],
    );
    return { id: rows[0]?.id ?? null, inProgress: rows[0]?.in_progress === true };
  }

  async setAttendance(db: Queryable, id: string, attendance: Attendance): Promise<void> {
    const dates: Record<Attendance, string> = {
      NONE: "checked_in_at = NULL",
      CHECKED_IN: "checked_in_at = coalesce(checked_in_at, now())",
      IN_INTERVIEW: "called_at = now()",
      DONE: "finished_at = now()",
      NO_SHOW: "finished_at = NULL",
    };
    await db.query(
      `UPDATE speed_meeting_registrations SET attendance = $2, ${dates[attendance]} WHERE id = $1`,
      [id, attendance],
    );
  }

  async setDecision(db: Queryable, id: string, decision: SpeedMeetingDecision): Promise<void> {
    await db.query(
      "UPDATE speed_meeting_registrations SET decision = $2, decided_at = now() WHERE id = $1",
      [id, decision],
    );
  }

  async firstWaitlisted(db: Queryable, meetingId: string): Promise<RegistrationRow | undefined> {
    const { rows } = await db.query<RegistrationRow>(
      `SELECT id, speed_meeting_id, candidate_user_id, status, invited_at, slot_index, attendance, decision
       FROM speed_meeting_registrations WHERE speed_meeting_id = $1 AND status = 'WAITLISTED'
       ORDER BY waitlisted_at, id LIMIT 1 FOR UPDATE`,
      [meetingId],
    );
    return rows[0];
  }

  /** Inscriptions actives d'un événement (annulation : notifiées). */
  async activeRegistrations(db: Queryable, meetingId: string): Promise<RegistrationRow[]> {
    const { rows } = await db.query<RegistrationRow>(
      `SELECT id, speed_meeting_id, candidate_user_id, status, invited_at, slot_index, attendance, decision
       FROM speed_meeting_registrations WHERE speed_meeting_id = $1
         AND status IN ('INVITED', 'CONFIRMED', 'WAITLISTED') FOR UPDATE`,
      [meetingId],
    );
    return rows;
  }

  /** Clôture : inscrits confirmés jamais arrivés → absents ; entretien en cours → terminé. */
  async closeAttendance(db: Queryable, meetingId: string): Promise<void> {
    await db.query(
      `UPDATE speed_meeting_registrations SET attendance = 'DONE', finished_at = now()
       WHERE speed_meeting_id = $1 AND attendance = 'IN_INTERVIEW'`,
      [meetingId],
    );
    await db.query(
      `UPDATE speed_meeting_registrations SET attendance = 'NO_SHOW'
       WHERE speed_meeting_id = $1 AND status = 'CONFIRMED' AND attendance = 'NONE'`,
      [meetingId],
    );
  }

  // Éligibilité, ciblage, invitations.

  async candidateExists(db: Queryable, userId: string): Promise<boolean> {
    const { rowCount } = await db.query("SELECT 1 FROM candidate_profiles WHERE user_id = $1", [
      userId,
    ]);
    return rowCount === 1;
  }

  async eligible(db: Queryable, meetingId: string, userId: string): Promise<boolean> {
    const { rows } = await db.query<{ ok: boolean }>(
      `SELECT ${ELIGIBLE("m", "p")} AS ok FROM speed_meetings m, candidate_profiles p
       WHERE m.id = $1 AND p.user_id = $2`,
      [meetingId, userId],
    );
    return rows[0]?.ok === true;
  }

  async reachable(db: Queryable, meetingId: string, userId: string): Promise<boolean> {
    const { rows } = await db.query<{ ok: boolean }>(
      `SELECT ${REACHABLE("m", "p")} AS ok FROM speed_meetings m, candidate_profiles p
       WHERE m.id = $1 AND p.user_id = $2`,
      [meetingId, userId],
    );
    return rows[0]?.ok === true;
  }

  async visibleToCandidate(db: Queryable, meetingId: string, userId: string): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM speed_meetings m WHERE m.id = $1 AND ${VISIBLE_TO_CANDIDATE("m", "$2")}`,
      [meetingId, userId],
    );
    return rowCount === 1;
  }

  /**
   * Alerte urgente ciblée (§9.4) : candidats éligibles ayant CONSENTI, jamais déjà alertés pour cet événement ni
   * déjà inscrits ; même ville d'abord, puis même région ; portée : nombre maximal.
   */
  async alertRecipients(db: Queryable, meetingId: string, reach: number | null): Promise<string[]> {
    const { rows } = await db.query<{ user_id: string }>(
      `SELECT p.user_id FROM speed_meetings m JOIN candidate_profiles p ON p.urgent_alerts_consent
         LEFT JOIN cities pc ON pc.id = p.city_id
         JOIN cities mc ON mc.id = m.city_id
       WHERE m.id = $1 AND ${ELIGIBLE("m", "p")}
         AND NOT EXISTS (SELECT 1 FROM speed_meeting_registrations r WHERE r.speed_meeting_id = m.id
           AND r.candidate_user_id = p.user_id)
         AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = p.user_id AND n.speed_meeting_id = m.id
           AND n.type = 'SPEED_MEETING' AND n.data ->> 'kind' = 'ALERT')
       ORDER BY (p.city_id = m.city_id) DESC NULLS LAST, (pc.region_id = mc.region_id) DESC NULLS LAST, p.user_id
       LIMIT $2`,
      [meetingId, reach ?? 100_000],
    );
    return rows.map((row) => row.user_id);
  }

  async recordAlert(db: Queryable, meetingId: string, count: number): Promise<void> {
    await db.query(
      `UPDATE speed_meetings SET alerted_at = now(), alerted_count = coalesce(alerted_count, 0) + $2 WHERE id = $1`,
      [meetingId, count],
    );
  }

  /** Candidat du fil visible par l'entreprise (`$1`), désigné par son CV vidéo publié. */
  async visibleCandidate(
    db: Queryable,
    companyId: string,
    videoCvId: string,
  ): Promise<string | undefined> {
    const { rows } = await db.query<{ user_id: string }>(
      `SELECT p.user_id FROM video_cvs v JOIN candidate_profiles p ON p.user_id = v.user_id
       WHERE v.id = $2 AND ${VISIBLE_TO_COMPANY("v", "p")}`,
      [companyId, videoCvId],
    );
    return rows[0]?.user_id;
  }

  /** Notifications du Speed Meeting (dans l'application ; push en attente si `push`). */
  async notify(
    db: Queryable,
    meetingId: string,
    items: readonly {
      userId: string;
      kind: SpeedMeetingNotificationKind;
      decision?: SpeedMeetingDecision;
    }[],
    push: boolean,
  ): Promise<void> {
    if (items.length === 0) return;
    await db.query(
      `INSERT INTO notifications (user_id, type, speed_meeting_id, data, push_status)
       SELECT u, 'SPEED_MEETING', $1, d, CASE WHEN $4 THEN 'PENDING' ELSE 'NONE' END
       FROM unnest($2::uuid[], $3::jsonb[]) AS t (u, d)
       ON CONFLICT DO NOTHING`,
      [
        meetingId,
        items.map((item) => item.userId),
        items.map((item) =>
          JSON.stringify(
            item.decision === undefined
              ? { kind: item.kind }
              : { kind: item.kind, decision: item.decision },
          ),
        ),
        push,
      ],
    );
  }

  // Côté candidat.

  async alertsConsent(userId: string): Promise<boolean | undefined> {
    const { rows } = await this.pool.query<{ urgent_alerts_consent: boolean }>(
      "SELECT urgent_alerts_consent FROM candidate_profiles WHERE user_id = $1",
      [userId],
    );
    return rows[0]?.urgent_alerts_consent;
  }

  /**
   * Consentement aux alertes urgentes. Retrait (Lot 10, SM-7, §11 « consentement explicite ») : date du retrait
   * conservée, alertes encore en attente d'envoi push annulées (restent visibles dans l'application).
   */
  async setAlertsConsent(userId: string, enabled: boolean): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE candidate_profiles SET urgent_alerts_consent = $2,
         urgent_alerts_consented_at = CASE WHEN $2 THEN coalesce(urgent_alerts_consented_at, now()) END,
         urgent_alerts_withdrawn_at = CASE WHEN $2 THEN urgent_alerts_withdrawn_at
           WHEN urgent_alerts_consent THEN now() ELSE urgent_alerts_withdrawn_at END
       WHERE user_id = $1`,
      [userId, enabled],
    );
    if (rowCount === 1 && !enabled) {
      await this.pool.query(
        `UPDATE notifications SET push_status = 'NONE'
         WHERE user_id = $1 AND type = 'SPEED_MEETING' AND data ->> 'kind' = 'ALERT' AND push_status = 'PENDING'`,
        [userId],
      );
    }
    return rowCount === 1;
  }

  private candidateColumns(user: string): string {
    return `, (CASE WHEN m.access = 'REGISTRATION' THEN ${ELIGIBLE("m", "cp")} ELSE ${REACHABLE("m", "cp")} END)
        AS eligible, ${REGISTRATION_STATE("m", user)} AS registration`;
  }

  /**
   * Fil des événements du candidat (`$1`) : à venir et visibles (§9.4 « Diffusion »), les plus proches d'abord ;
   * ou ses inscriptions (`mine`), les plus récentes d'abord. Lit `limit + 1` lignes.
   */
  /**
   * Speed Meetings EN DIRECT visibles par le candidat et correspondant à son profil (mêmes critères que
   * l'inscription : métier, région ou mobilité, expérience, compétences, disponibilité). Compteur du bouton
   * « en direct » du fil (demande de Choof CV du 17/10/2026).
   */
  async candidateLiveCount(userId: string): Promise<number> {
    const { rows } = await this.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM speed_meetings m JOIN candidate_profiles cp ON cp.user_id = $1
       WHERE ${VISIBLE_TO_CANDIDATE("m", "$1")} AND m.status = 'LIVE' AND ${ELIGIBLE("m", "cp")}`,
      [userId],
    );
    return rows[0]?.n ?? 0;
  }

  /**
   * Speed Meetings à recommander au candidat (`$1`) : visibles, à venir ou en direct, dont il remplit les critères
   * (accès sur inscription) ou ouverts à tous ; les plus proches d'abord, au plus `limit` (calcul borné). Le
   * classement par compatibilité est fait par le service (moteur du §8).
   */
  async candidateRecommendable(userId: string, limit: number): Promise<CandidateMeetingRow[]> {
    const { rows } = await this.pool.query<CandidateMeetingRow>(
      `${MEETING(this.candidateColumns("$1"))}
         JOIN candidate_profiles cp ON cp.user_id = $1
       WHERE ${VISIBLE_TO_CANDIDATE("m", "$1")}
         AND (CASE WHEN m.access = 'REGISTRATION' THEN ${ELIGIBLE("m", "cp")} ELSE ${REACHABLE("m", "cp")} END)
       ORDER BY m.starts_at, m.id LIMIT $2`,
      [userId, limit],
    );
    return rows;
  }

  /**
   * Critères des Speed Meetings dans la forme lue par le moteur de matching (§8) : métier, ville (à distance :
   * lieu indifférent), expérience minimale, compétences exigées, disponibilité au jour de l'événement. Ni langue
   * ni diplôme (non demandés par un Speed Meeting).
   */
  async matchingFeatures(meetingIds: readonly string[]): Promise<Map<string, OfferFeatures>> {
    if (meetingIds.length === 0) return new Map();
    const { rows } = await this.pool.query<{
      id: string;
      occupation: OfferFeatures["occupation"];
      city: OfferFeatures["city"];
      remote: boolean;
      min_experience_years: number | null;
      start_date: string | null;
      skills: OfferFeatures["skills"];
    }>(
      `SELECT m.id,
         CASE WHEN o.id IS NULL THEN NULL ELSE json_build_object('id', o.id, 'parentId', o.parent_id) END
           AS occupation,
         CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('cityId', c.id, 'regionId', c.region_id,
           'latitude', c.latitude, 'longitude', c.longitude) END AS city,
         m.mode = 'REMOTE' AS remote, m.min_experience_years,
         CASE WHEN m.available_by_event THEN to_char(m.starts_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD') END
           AS start_date,
         COALESCE((SELECT json_agg(json_build_object('id', s.id, 'labelFr', s.label_fr, 'labelAr', s.label_ar,
             'required', true) ORDER BY s.label_fr, s.code)
           FROM speed_meeting_skills ms JOIN skills s ON s.id = ms.skill_id WHERE ms.speed_meeting_id = m.id),
           '[]'::json) AS skills
       FROM speed_meetings m LEFT JOIN occupations o ON o.id = m.occupation_id
         LEFT JOIN cities c ON c.id = m.city_id
       WHERE m.id = ANY($1::uuid[])`,
      [meetingIds],
    );
    return new Map(
      rows.map((row) => [
        row.id,
        {
          skills: row.skills,
          occupation: row.occupation,
          city: row.city,
          remotePossible: row.remote,
          minExperienceYears: row.min_experience_years,
          startDate: row.start_date,
          languages: [],
          educationLevel: null,
        },
      ]),
    );
  }

  async candidateList(
    userId: string,
    query: { companyId?: string; mine: boolean; cursor?: Cursor; limit: number },
  ): Promise<Paged<CandidateMeetingRow>[]> {
    const params: unknown[] = [userId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = query.mine
      ? [
          `m.status <> 'DRAFT'`,
          `EXISTS (SELECT 1 FROM speed_meeting_registrations mr WHERE mr.speed_meeting_id = m.id
             AND mr.candidate_user_id = $1)`,
        ]
      : [VISIBLE_TO_CANDIDATE("m", "$1")];
    if (query.companyId !== undefined) conditions.push(`m.company_id = ${add(query.companyId)}`);
    const order = query.mine ? "DESC" : "ASC";
    if (query.cursor !== undefined) {
      conditions.push(
        `(m.starts_at, m.id) ${query.mine ? "<" : ">"} (${add(query.cursor.at)}::timestamptz, ${add(query.cursor.id)}::uuid)`,
      );
    }
    const { rows } = await this.pool.query<Paged<CandidateMeetingRow>>(
      `${MEETING(`${this.candidateColumns("$1")}, ${CURSOR_AT("m.starts_at")} AS cursor_at, m.id AS cursor_id`)}
         JOIN candidate_profiles cp ON cp.user_id = $1
       WHERE ${conditions.join(" AND ")}
       ORDER BY m.starts_at ${order}, m.id ${order} LIMIT $2`,
      params,
    );
    return rows;
  }

  /** Détail pour le candidat : visible, ou déjà lié à lui (inscription, invitation), jamais un brouillon. */
  async candidateDetail(
    userId: string,
    meetingId: string,
  ): Promise<CandidateMeetingRow | undefined> {
    const { rows } = await this.pool.query<CandidateMeetingRow>(
      `${MEETING(this.candidateColumns("$1"))}
         JOIN candidate_profiles cp ON cp.user_id = $1
       WHERE m.id = $2 AND m.status <> 'DRAFT'
         AND (${VISIBLE_TO_CANDIDATE("m", "$1")} OR EXISTS (SELECT 1 FROM speed_meeting_registrations dr
           WHERE dr.speed_meeting_id = m.id AND dr.candidate_user_id = $1))`,
      [userId, meetingId],
    );
    return rows[0];
  }

  // Rappels (§9.4 « rappels automatiques avant l'ouverture et avant le créneau du candidat »).

  /** Inscriptions confirmées à rappeler avant l'ouverture ; marquées dans la même requête. */
  async dueEventReminders(
    db: Queryable,
    now: Date,
    before: string,
  ): Promise<{ id: string; user_id: string; meeting_id: string }[]> {
    const { rows } = await db.query<{ id: string; user_id: string; meeting_id: string }>(
      `UPDATE speed_meeting_registrations r SET reminder_event_sent_at = $1
       FROM speed_meetings m
       WHERE m.id = r.speed_meeting_id AND r.status = 'CONFIRMED' AND r.reminder_event_sent_at IS NULL
         AND m.status IN ('PUBLISHED', 'LIVE') AND m.starts_at > $1 AND m.starts_at - $2::interval <= $1
         AND ${REMINDABLE("m", "r")}
       RETURNING r.id, r.candidate_user_id AS user_id, m.id AS meeting_id`,
      [now, before],
    );
    return rows;
  }

  /** Inscriptions confirmées à rappeler avant leur créneau. */
  async dueSlotReminders(
    db: Queryable,
    now: Date,
    before: string,
  ): Promise<{ id: string; user_id: string; meeting_id: string }[]> {
    const { rows } = await db.query<{ id: string; user_id: string; meeting_id: string }>(
      `UPDATE speed_meeting_registrations r SET reminder_slot_sent_at = $1
       FROM speed_meetings m
       WHERE m.id = r.speed_meeting_id AND r.status = 'CONFIRMED' AND r.reminder_slot_sent_at IS NULL
         AND r.attendance IN ('NONE', 'CHECKED_IN') AND m.status IN ('PUBLISHED', 'LIVE')
         AND ${REMINDABLE("m", "r")}
         AND ${SLOT_START("m", "r")} - $2::interval <= $1 AND ${SLOT_START("m", "r")} > $1
       RETURNING r.id, r.candidate_user_id AS user_id, m.id AS meeting_id`,
      [now, before],
    );
    return rows;
  }

  // Clôture automatique (SM-5).

  /** Événements publiés ou en cours dont l'heure de fin est passée, verrouillés (une seule instance les clôt). */
  async expired(db: Queryable, now: Date, limit: number): Promise<{ id: string }[]> {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM speed_meetings WHERE status IN ('PUBLISHED', 'LIVE') AND ends_at <= $1
       ORDER BY ends_at, id LIMIT $2 FOR UPDATE SKIP LOCKED`,
      [now, limit],
    );
    return rows;
  }

  // Modération (SM-10).

  /** Événement pour l'administration (toute entreprise). */
  async findAny(id: string, db: Queryable = this.pool): Promise<MeetingRow | undefined> {
    const { rows } = await db.query<MeetingRow>(`${MEETING()} WHERE m.id = $1`, [id]);
    return rows[0];
  }

  async openReports(id: string): Promise<number> {
    const { rows } = await this.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM reports
       WHERE target_type = 'SPEED_MEETING' AND target_id = $1 AND status IN ('OPEN', 'IN_REVIEW')`,
      [id],
    );
    return rows[0]?.n ?? 0;
  }

  async remove(db: Queryable, id: string, userId: string, reason: string): Promise<void> {
    await db.query(
      `UPDATE speed_meetings SET status = 'REMOVED', removed_at = now(), removal_reason = $3, removed_by_user_id = $2
       WHERE id = $1`,
      [id, userId, reason],
    );
  }

  /** Décision consignée dans le journal en ajout seulement (Lot 3.K). */
  async recordDecision(
    db: Queryable,
    entry: { id: string; reason: string; userId: string; role: "ADMIN" | "MODERATOR" },
  ): Promise<void> {
    await db.query(
      `INSERT INTO moderation_decisions (object_type, object_id, decision, reason, moderator_user_id, moderator_role)
       VALUES ('SPEED_MEETING', $1, 'REMOVE', $2, $3, $4)`,
      [entry.id, entry.reason, entry.userId, entry.role],
    );
  }

  async history(
    id: string,
  ): Promise<
    { decision: string; reason: string | null; moderator_role: string; created_at: Date }[]
  > {
    const { rows } = await this.pool.query<{
      decision: string;
      reason: string | null;
      moderator_role: string;
      created_at: Date;
    }>(
      `SELECT decision, reason, moderator_role, created_at FROM moderation_decisions
       WHERE object_type = 'SPEED_MEETING' AND object_id = $1 ORDER BY created_at DESC, id DESC`,
      [id],
    );
    return rows;
  }

  /** Recruteurs de l'entreprise (notification du retrait). */
  async companyMembers(db: Queryable, companyId: string): Promise<string[]> {
    const { rows } = await db.query<{ user_id: string }>(
      "SELECT user_id FROM company_members WHERE company_id = $1",
      [companyId],
    );
    return rows.map((row) => row.user_id);
  }
}
