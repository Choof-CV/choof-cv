import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import {
  JOB_JOINS,
  JOB_SUMMARY_COLUMNS,
  type JobSummaryRow,
  OPEN_JOB,
} from "../candidate-jobs/candidate-jobs.repository.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { VISIBLE_TO_CANDIDATE } from "../speed-meetings/speed-meetings.repository.js";
import { SPEED_MEETING_TIME_ZONE } from "../speed-meetings/speed-meetings.schemas.js";
import { COMPANY_SPACE_ITEMS } from "./company-space.schemas.js";

type Reference = { id: string; code: string; labelFr: string; labelAr: string };
const TZ = `'${SPEED_MEETING_TIME_ZONE}'`;

/**
 * Entreprise visible par le candidat `${user}` : ni refusée ni restreinte par l'administration (Lot 3.K), aucun
 * blocage entre eux, dans un sens ou dans l'autre (Lot 3.J). UNE seule définition pour la fiche et le logo.
 */
const VISIBLE_COMPANY = (
  c: string,
  user: string,
) => `(${c}.verification_status NOT IN ('REJECTED', 'RESTRICTED')
    AND NOT EXISTS (SELECT 1 FROM blocks cb WHERE cb.candidate_user_id = ${user} AND cb.company_id = ${c}.id))`;

export interface CompanySpaceRow {
  id: string;
  name: string;
  sector: Reference | null;
  city: (Reference & { regionId: string }) | null;
  size_range: "SIZE_1_9" | "SIZE_10_49" | "SIZE_50_249" | "SIZE_250_PLUS" | null;
  description: string | null;
  website_url: string | null;
  social_urls: string[];
  verification_status: string;
  logo_mime: string | null;
  logo_width: number | null;
  logo_height: number | null;
  updated_at: Date;
  jobs_total: number;
  events_total: number;
}

export interface CompanySpaceEventRow {
  id: string;
  status: "PUBLISHED" | "LIVE";
  title: string;
  urgent: boolean;
  mode: "IN_PERSON" | "REMOTE";
  access: "PUBLIC" | "REGISTRATION" | "INVITATION";
  city: Reference & { regionId: string };
  date: string;
  start_time: string;
  end_time: string;
  starts_at: Date;
  places: number;
  places_left: number;
}

/** Espace public de l'entreprise (lecture candidat `$1`) : fiche, offres disponibles, événements à venir. */
@Injectable()
export class CompanySpaceRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async company(viewerUserId: string, companyId: string): Promise<CompanySpaceRow | undefined> {
    const { rows } = await this.pool.query<CompanySpaceRow>(
      `SELECT c.id, c.name,
         CASE WHEN s.id IS NULL THEN NULL ELSE json_build_object('id', s.id, 'code', s.code, 'labelFr', s.label_fr,
           'labelAr', s.label_ar) END AS sector,
         CASE WHEN ci.id IS NULL THEN NULL ELSE json_build_object('id', ci.id, 'code', ci.code,
           'labelFr', ci.label_fr, 'labelAr', ci.label_ar, 'regionId', ci.region_id) END AS city,
         c.size_range, c.description, c.website_url, c.social_urls, c.verification_status, c.logo_mime,
         c.logo_width, c.logo_height, c.updated_at,
         (SELECT count(*)::int FROM job_offers j WHERE j.company_id = c.id AND ${OPEN_JOB("j")}) AS jobs_total,
         (SELECT count(*)::int FROM speed_meetings m WHERE m.company_id = c.id
           AND ${VISIBLE_TO_CANDIDATE("m", "$1")}) AS events_total
       FROM companies c LEFT JOIN sectors s ON s.id = c.sector_id LEFT JOIN cities ci ON ci.id = c.city_id
       WHERE c.id = $2 AND ${VISIBLE_COMPANY("c", "$1")}`,
      [viewerUserId, companyId],
    );
    return rows[0];
  }

  /** Offres disponibles de l'entreprise, les plus récentes d'abord (`COMPANY_SPACE_ITEMS` au plus). */
  async openJobs(viewerUserId: string, companyId: string): Promise<JobSummaryRow[]> {
    const { rows } = await this.pool.query<JobSummaryRow>(
      `SELECT ${JOB_SUMMARY_COLUMNS} FROM job_offers j ${JOB_JOINS}
       WHERE j.company_id = $2 AND ${OPEN_JOB("j")}
       ORDER BY j.published_at DESC, j.id DESC LIMIT ${String(COMPANY_SPACE_ITEMS)}`,
      [viewerUserId, companyId],
    );
    return rows;
  }

  /** Speed Meetings à venir visibles par le candidat (règle du fil), les plus proches d'abord. */
  async upcomingEvents(viewerUserId: string, companyId: string): Promise<CompanySpaceEventRow[]> {
    const { rows } = await this.pool.query<CompanySpaceEventRow>(
      `SELECT m.id, m.status, m.title, m.urgent, m.mode, m.access,
         json_build_object('id', ci.id, 'code', ci.code, 'labelFr', ci.label_fr, 'labelAr', ci.label_ar,
           'regionId', ci.region_id) AS city,
         to_char(m.starts_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS date,
         to_char(m.starts_at AT TIME ZONE ${TZ}, 'HH24:MI') AS start_time,
         to_char(m.ends_at AT TIME ZONE ${TZ}, 'HH24:MI') AS end_time,
         m.starts_at, m.places,
         greatest(0, m.places - (SELECT count(*)::int FROM speed_meeting_registrations r
           WHERE r.speed_meeting_id = m.id AND r.status = 'CONFIRMED')) AS places_left
       FROM speed_meetings m JOIN cities ci ON ci.id = m.city_id
       WHERE m.company_id = $2 AND ${VISIBLE_TO_CANDIDATE("m", "$1")}
       ORDER BY m.starts_at, m.id LIMIT ${String(COMPANY_SPACE_ITEMS)}`,
      [viewerUserId, companyId],
    );
    return rows;
  }

  /** Logo d'une entreprise visible par le candidat. */
  async logo(
    viewerUserId: string,
    companyId: string,
  ): Promise<{ logo_key: string | null; logo_mime: string | null } | undefined> {
    const { rows } = await this.pool.query<{ logo_key: string | null; logo_mime: string | null }>(
      `SELECT c.logo_key, c.logo_mime FROM companies c WHERE c.id = $2 AND ${VISIBLE_COMPANY("c", "$1")}`,
      [viewerUserId, companyId],
    );
    return rows[0];
  }
}
