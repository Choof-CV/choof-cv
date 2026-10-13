import { Inject, Injectable } from "@nestjs/common";
import type { VideoCvSubtitles } from "../candidate-profile/candidate-video.schemas.js";
import type pg from "pg";
import { after } from "../candidate-jobs/candidate-jobs.repository.js";
import { CURSOR_AT, type Cursor } from "../candidate-jobs/pagination.js";
import { DATABASE_POOL } from "../database/database.module.js";
import { normalizedSql } from "../referentials/search-normalization.js";
import type { Queryable } from "./company.repository.js";
import {
  type DiscoveryFilters,
  type DiscoveryQuery,
  REPEAT_MAX_VIEWS,
  REPEAT_WINDOW,
} from "./recruiter-discovery.schemas.js";

type Reference = { id: string; code: string; labelFr: string; labelAr: string };

export interface DiscoveryRow {
  video_cv_id: string;
  candidate_user_id: string;
  video_title: string;
  duration_ms: number;
  width: number;
  height: number;
  video_key: string;
  video_mime: string;
  video_size_bytes: string;
  thumbnail_key: string;
  thumbnail_mime: string;
  has_stream: boolean;
  has_subtitles: boolean;
  occupation: Reference | null;
  video_skills: Reference[];
  published_at: Date;
  first_name: string;
  last_name: string;
  headline: string | null;
  city: (Reference & { regionId: string }) | null;
  mobility_regions: Reference[];
  availability: "IMMEDIATE" | "FROM_DATE" | null;
  available_from: string | null;
  work_types: ("FULL_TIME" | "PART_TIME" | "INTERNSHIP" | "MISSION")[];
  experience_years: number;
  skills: Reference[];
  languages: { language: Reference; level: "BASIC" | "INTERMEDIATE" | "FLUENT" | "NATIVE" }[];
  has_photo: boolean;
  is_favorite: boolean;
}

const reference = (alias: string) =>
  `json_build_object('id', ${alias}.id, 'code', ${alias}.code, 'labelFr', ${alias}.label_fr, 'labelAr', ${alias}.label_ar)`;

/** Rang d'un niveau de langue (échelle provisoire du Lot 3.C). */
const LEVEL_RANK = (expression: string) =>
  `(CASE ${expression} WHEN 'BASIC' THEN 1 WHEN 'INTERMEDIATE' THEN 2 WHEN 'FLUENT' THEN 3 WHEN 'NATIVE' THEN 4 END)`;

/**
 * Années d'expérience déclarées : somme des durées des expériences (en cours : jusqu'au mois actuel), arrondie à
 * l'année inférieure. Des expériences simultanées s'additionnent (approximation documentée).
 */
export const EXPERIENCE_YEARS = (userId: string) => `(SELECT COALESCE(floor(sum(
    (date_part('year', age(COALESCE(e.end_month, date_trunc('month', current_date)::date), e.start_month)) * 12
     + date_part('month', age(COALESCE(e.end_month, date_trunc('month', current_date)::date), e.start_month)))
  ) / 12), 0)::int FROM candidate_experiences e WHERE e.user_id = ${userId})`;

/**
 * Candidat visible par l'entreprise `$1` dans le fil (§6.2 visibilité, §7.2 « respecte les critères de visibilité
 * du candidat ») : CV vidéo PUBLIÉ, et profil « visible », ou « visible uniquement après candidature » avec une
 * candidature non retirée à une offre de cette entreprise, ou une inscription confirmée ou en liste d'attente à un
 * Speed Meeting de cette entreprise (Lot 9). Profil masqué : jamais. Blocage (Lot 3.J, §9.1), dans
 * un sens ou dans l'autre : jamais. Compte suspendu (Lot 3.K, §10) : jamais. UNE seule définition, utilisée par le
 * fil, le détail, les fichiers et les favoris.
 */
export const VISIBLE_TO_COMPANY = (v: string, p: string) => `(${v}.status = 'PUBLISHED' AND (
    ${p}.visibility = 'VISIBLE'
    OR (${p}.visibility = 'ON_APPLICATION_ONLY' AND (EXISTS (
      SELECT 1 FROM applications a JOIN job_offers j ON j.id = a.job_offer_id
      WHERE a.user_id = ${p}.user_id AND j.company_id = $1 AND a.status <> 'WITHDRAWN')
      OR EXISTS (SELECT 1 FROM speed_meeting_registrations sr JOIN speed_meetings sm ON sm.id = sr.speed_meeting_id
        WHERE sr.candidate_user_id = ${p}.user_id AND sm.company_id = $1
          AND sr.status IN ('CONFIRMED', 'WAITLISTED')))))
    AND NOT EXISTS (SELECT 1 FROM blocks xb WHERE xb.candidate_user_id = ${p}.user_id AND xb.company_id = $1)
    AND EXISTS (SELECT 1 FROM users xu WHERE xu.id = ${p}.user_id AND xu.status = 'ACTIVE'))`;

/** Colonnes d'un candidat du fil, vues par le recruteur `$2` (favori). Alias : `v` (CV vidéo), `p` (profil). */
export const COLUMNS = `v.id AS video_cv_id, v.user_id AS candidate_user_id, v.title AS video_title, v.duration_ms,
    v.width, v.height, v.video_key, v.video_mime, v.video_size_bytes, v.thumbnail_key, v.thumbnail_mime,
    (v.stream_key IS NOT NULL) AS has_stream, (v.subtitles IS NOT NULL) AS has_subtitles,
    CASE WHEN o.id IS NULL THEN NULL ELSE ${reference("o")} END AS occupation,
    COALESCE((SELECT json_agg(${reference("s")} ORDER BY s.label_fr, s.code)
              FROM video_cv_skills vs JOIN skills s ON s.id = vs.skill_id WHERE vs.video_cv_id = v.id),
             '[]'::json) AS video_skills,
    v.published_at, p.first_name, p.last_name, p.headline,
    CASE WHEN ci.id IS NULL THEN NULL ELSE json_build_object('id', ci.id, 'code', ci.code, 'labelFr', ci.label_fr,
      'labelAr', ci.label_ar, 'regionId', ci.region_id) END AS city,
    COALESCE((SELECT json_agg(${reference("r")} ORDER BY r.sort_order, r.label_fr, r.code)
              FROM candidate_mobility_regions m JOIN regions r ON r.id = m.region_id WHERE m.user_id = p.user_id),
             '[]'::json) AS mobility_regions,
    p.availability, to_char(p.available_from, 'YYYY-MM-DD') AS available_from, p.work_types,
    ${EXPERIENCE_YEARS("p.user_id")} AS experience_years,
    COALESCE((SELECT json_agg(${reference("s")} ORDER BY cs.created_at, s.label_fr, s.code)
              FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id WHERE cs.user_id = p.user_id),
             '[]'::json) AS skills,
    COALESCE((SELECT json_agg(json_build_object('language', ${reference("l")}, 'level', cl.level)
                ORDER BY cl.created_at, l.label_fr, l.code)
              FROM candidate_languages cl JOIN languages l ON l.id = cl.language_id WHERE cl.user_id = p.user_id),
             '[]'::json) AS languages,
    EXISTS (SELECT 1 FROM candidate_media cm WHERE cm.user_id = p.user_id AND cm.purpose = 'PROFILE_PHOTO')
      AS has_photo,
    EXISTS (SELECT 1 FROM recruiter_candidate_favorites f
            WHERE f.recruiter_user_id = $2 AND f.candidate_user_id = p.user_id) AS is_favorite`;

export const JOINS = `JOIN candidate_profiles p ON p.user_id = v.user_id
    LEFT JOIN occupations o ON o.id = v.occupation_id
    LEFT JOIN cities ci ON ci.id = p.city_id`;

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

/**
 * Fil de découverte des candidats (§7.2, §7.3). `$1` : entreprise du recruteur ; `$2` : recruteur. Seuls les
 * candidats visibles par cette entreprise sont lus (`VISIBLE_TO_COMPANY`).
 */
@Injectable()
export class RecruiterDiscoveryRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async search(
    companyId: string,
    recruiterUserId: string,
    query: DiscoveryQuery,
  ): Promise<Paged<DiscoveryRow>[]> {
    const params: unknown[] = [companyId, recruiterUserId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = [VISIBLE_TO_COMPANY("v", "p"), ...discoveryConditions(query, add)];
    // Profils ignorés par le recruteur (§7.2, Lot 10) : jamais dans son fil.
    conditions.push(`NOT EXISTS (SELECT 1 FROM recruiter_candidate_dismissals d
      WHERE d.recruiter_user_id = $2 AND d.candidate_user_id = p.user_id)`);
    // Anti-répétition (O-051) : CV vidéo déjà vu trop souvent récemment, sauf demande explicite.
    if (query.includeSeen !== true) {
      conditions.push(`NOT EXISTS (SELECT 1 FROM recruiter_video_views w WHERE w.recruiter_user_id = $2
        AND w.video_cv_id = v.id AND w.views >= ${String(REPEAT_MAX_VIEWS)}
        AND w.last_viewed_at > now() - interval '${REPEAT_WINDOW}')`);
    }
    if (query.cursor !== undefined)
      conditions.push(after("v.published_at", "v.id", query.cursor, add));

    const { rows } = await this.pool.query<Paged<DiscoveryRow>>(
      `SELECT ${COLUMNS}, ${CURSOR_AT("v.published_at")} AS cursor_at, v.id AS cursor_id
       FROM video_cvs v ${JOINS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY v.published_at DESC, v.id DESC LIMIT $3`,
      params,
    );
    return rows;
  }

  /** Candidat du fil par l'identifiant de son CV vidéo publié ; `undefined` s'il n'est pas visible. */
  async subtitles(videoCvId: string): Promise<VideoCvSubtitles | null> {
    const { rows } = await this.pool.query<{ subtitles: VideoCvSubtitles | null }>(
      "SELECT subtitles FROM video_cvs WHERE id = $1",
      [videoCvId],
    );
    return rows[0]?.subtitles ?? null;
  }

  async find(
    companyId: string,
    recruiterUserId: string,
    videoCvId: string,
    db: Queryable = this.pool,
  ): Promise<DiscoveryRow | undefined> {
    const { rows } = await db.query<DiscoveryRow>(
      `SELECT ${COLUMNS} FROM video_cvs v ${JOINS} WHERE v.id = $3 AND ${VISIBLE_TO_COMPANY("v", "p")}`,
      [companyId, recruiterUserId, videoCvId],
    );
    return rows[0];
  }

  /** Photo de profil actuelle d'un candidat (clé et type). */
  async photo(
    candidateUserId: string,
  ): Promise<{ storage_key: string; mime_type: string } | undefined> {
    const { rows } = await this.pool.query<{ storage_key: string; mime_type: string }>(
      "SELECT storage_key, mime_type FROM candidate_media WHERE user_id = $1 AND purpose = 'PROFILE_PHOTO'",
      [candidateUserId],
    );
    return rows[0];
  }

  // Favoris du recruteur (propriétaire : `recruiterUserId`, issu de la session).

  async addFavorite(
    companyId: string,
    recruiterUserId: string,
    candidateUserId: string,
  ): Promise<{ created_at: Date } | undefined> {
    const { rows } = await this.pool.query<{ created_at: Date }>(
      `INSERT INTO recruiter_candidate_favorites (recruiter_user_id, company_id, candidate_user_id)
       VALUES ($1, $2, $3) ON CONFLICT (recruiter_user_id, candidate_user_id) DO NOTHING RETURNING created_at`,
      [recruiterUserId, companyId, candidateUserId],
    );
    return rows[0];
  }

  async findFavorite(
    recruiterUserId: string,
    candidateUserId: string,
  ): Promise<{ created_at: Date } | undefined> {
    const { rows } = await this.pool.query<{ created_at: Date }>(
      `SELECT created_at FROM recruiter_candidate_favorites
       WHERE recruiter_user_id = $1 AND candidate_user_id = $2`,
      [recruiterUserId, candidateUserId],
    );
    return rows[0];
  }

  // Profils ignorés et vues (Lot 10, §7.2).

  async dismiss(
    companyId: string,
    recruiterUserId: string,
    candidateUserId: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO recruiter_candidate_dismissals (recruiter_user_id, company_id, candidate_user_id)
       VALUES ($1, $2, $3) ON CONFLICT (recruiter_user_id, candidate_user_id) DO NOTHING`,
      [recruiterUserId, companyId, candidateUserId],
    );
  }

  /** Rétablit un profil ignoré, désigné par l'un de ses CV vidéo (sans effet s'il n'était pas ignoré). */
  async undismiss(recruiterUserId: string, videoCvId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM recruiter_candidate_dismissals d USING video_cvs v
       WHERE d.recruiter_user_id = $1 AND v.id = $2 AND d.candidate_user_id = v.user_id`,
      [recruiterUserId, videoCvId],
    );
  }

  async dismissals(
    companyId: string,
    recruiterUserId: string,
    page: { cursor?: Cursor; limit: number },
  ): Promise<Paged<DiscoveryRow & { dismissed_at: Date }>[]> {
    const params: unknown[] = [companyId, recruiterUserId, page.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["d.recruiter_user_id = $2", VISIBLE_TO_COMPANY("v", "p")];
    if (page.cursor !== undefined) {
      conditions.push(after("d.created_at", "d.candidate_user_id", page.cursor, add));
    }
    const { rows } = await this.pool.query<Paged<DiscoveryRow & { dismissed_at: Date }>>(
      `SELECT ${COLUMNS}, d.created_at AS dismissed_at, ${CURSOR_AT("d.created_at")} AS cursor_at,
         d.candidate_user_id AS cursor_id
       FROM recruiter_candidate_dismissals d
         JOIN video_cvs v ON v.user_id = d.candidate_user_id AND v.status = 'PUBLISHED'
         ${JOINS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY d.created_at DESC, d.candidate_user_id DESC LIMIT $3`,
      params,
    );
    return rows;
  }

  /** Vue d'un CV vidéo par le recruteur (lecture dans le fil) : compteur et dernière date. */
  async recordView(recruiterUserId: string, videoCvId: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO recruiter_video_views AS w (recruiter_user_id, video_cv_id) VALUES ($1, $2)
       ON CONFLICT (recruiter_user_id, video_cv_id) DO UPDATE SET views = w.views + 1, last_viewed_at = now()`,
      [recruiterUserId, videoCvId],
    );
  }

  /** Retire le favori du recruteur pour le candidat de ce CV vidéo (sans effet s'il n'existe pas). */
  async removeFavorite(recruiterUserId: string, videoCvId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM recruiter_candidate_favorites f USING video_cvs v
       WHERE f.recruiter_user_id = $1 AND v.id = $2 AND f.candidate_user_id = v.user_id`,
      [recruiterUserId, videoCvId],
    );
  }

  /**
   * Favoris du recruteur, les plus récents d'abord, limités aux candidats ENCORE visibles par l'entreprise (un
   * candidat qui masque son profil ou retire son CV vidéo disparaît de la liste, le favori est conservé).
   */
  async favorites(
    companyId: string,
    recruiterUserId: string,
    page: { cursor?: Cursor; limit: number },
  ): Promise<Paged<DiscoveryRow & { favorited_at: Date }>[]> {
    const params: unknown[] = [companyId, recruiterUserId, page.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["f.recruiter_user_id = $2", VISIBLE_TO_COMPANY("v", "p")];
    if (page.cursor !== undefined) {
      conditions.push(after("f.created_at", "f.candidate_user_id", page.cursor, add));
    }
    const { rows } = await this.pool.query<Paged<DiscoveryRow & { favorited_at: Date }>>(
      `SELECT ${COLUMNS}, f.created_at AS favorited_at, ${CURSOR_AT("f.created_at")} AS cursor_at,
         f.candidate_user_id AS cursor_id
       FROM recruiter_candidate_favorites f
         JOIN video_cvs v ON v.user_id = f.candidate_user_id AND v.status = 'PUBLISHED'
         ${JOINS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY f.created_at DESC, f.candidate_user_id DESC LIMIT $3`,
      params,
    );
    return rows;
  }
}

/**
 * Conditions des filtres du fil (alias `v` CV vidéo, `p` profil, `o` métier, `ci` ville), hors visibilité : fil de
 * découverte et tri par pertinence du matching (Lot 8) appliquent EXACTEMENT les mêmes filtres.
 */
export function discoveryConditions(
  query: DiscoveryFilters,
  add: (value: unknown) => string,
): string[] {
  const conditions: string[] = [];
  if (query.responsibilityLevelId !== undefined)
    conditions.push(
      `EXISTS(SELECT 1 FROM candidate_search_preferences sp WHERE sp.user_id=p.user_id AND sp.responsibility_level_id=${add(query.responsibilityLevelId)})`,
    );
  if (query.educationDomainId !== undefined)
    conditions.push(
      `EXISTS(SELECT 1 FROM candidate_search_preferences sp WHERE sp.user_id=p.user_id AND sp.education_domain_id=${add(query.educationDomainId)})`,
    );
  if (query.sectorId !== undefined)
    conditions.push(
      `EXISTS (SELECT 1 FROM candidate_search_preferences sp WHERE sp.user_id = p.user_id AND sp.sector_id = ${add(query.sectorId)})`,
    );
  if (query.remoteWork !== undefined)
    conditions.push(
      `EXISTS (SELECT 1 FROM candidate_search_preferences sp WHERE sp.user_id = p.user_id AND sp.remote_work = ${add(query.remoteWork)})`,
    );
  if (query.contractTypeId !== undefined)
    conditions.push(
      `EXISTS (SELECT 1 FROM candidate_contract_preferences cp WHERE cp.user_id = p.user_id AND cp.contract_type_id = ${add(query.contractTypeId)})`,
    );
  for (const [term, certification] of [
    [query.educationQuery, false],
    [query.certificationQuery, true],
  ] as const) {
    if (term !== undefined)
      conditions.push(`EXISTS (SELECT 1 FROM candidate_educations ce WHERE ce.user_id = p.user_id ${certification ? "AND ce.kind = 'CERTIFICATION'" : ""}
      AND strpos(${normalizedSql("ce.title")}, ${normalizedSql(`${add(term)}::text`)}) > 0)`);
  }
  if (query.q !== undefined) {
    const term = normalizedSql(`${add(query.q)}::text`);
    const found = (expression: string) => `strpos(${normalizedSql(expression)}, ${term}) > 0`;
    conditions.push(`(${found("coalesce(p.headline, '')")} OR ${found("coalesce(v.title, '')")}
      OR (o.id IS NOT NULL AND (${found("o.label_fr")} OR ${found("o.label_ar")}))
      OR EXISTS (SELECT 1 FROM skills s WHERE (${found("s.label_fr")} OR ${found("s.label_ar")})
        AND (s.id IN (SELECT skill_id FROM candidate_skills WHERE user_id = p.user_id)
          OR s.id IN (SELECT skill_id FROM video_cv_skills WHERE video_cv_id = v.id))))`);
  }
  if (query.occupationId !== undefined) {
    const id = add(query.occupationId);
    conditions.push(`(v.occupation_id = ${id} OR o.parent_id = ${id})`);
  }
  for (const skillId of query.skillIds ?? []) {
    const id = add(skillId);
    conditions.push(`(EXISTS (SELECT 1 FROM candidate_skills cs WHERE cs.user_id = p.user_id AND cs.skill_id = ${id})
      OR EXISTS (SELECT 1 FROM video_cv_skills vs WHERE vs.video_cv_id = v.id AND vs.skill_id = ${id}))`);
  }
  if (query.cityId !== undefined) conditions.push(`p.city_id = ${add(query.cityId)}`);
  if (query.regionId !== undefined) {
    const id = add(query.regionId);
    conditions.push(`(ci.region_id = ${id}
      OR EXISTS (SELECT 1 FROM candidate_mobility_regions m WHERE m.user_id = p.user_id AND m.region_id = ${id}))`);
  }
  if (query.minExperienceYears !== undefined) {
    conditions.push(`${EXPERIENCE_YEARS("p.user_id")} >= ${add(query.minExperienceYears)}`);
  }
  if (query.maxExperienceYears !== undefined) {
    conditions.push(`${EXPERIENCE_YEARS("p.user_id")} <= ${add(query.maxExperienceYears)}`);
  }
  if (query.immediateOnly === true) conditions.push("p.availability = 'IMMEDIATE'");
  if (query.availableBy !== undefined) {
    conditions.push(`(p.availability = 'IMMEDIATE'
      OR (p.availability = 'FROM_DATE' AND p.available_from <= ${add(query.availableBy)}::date))`);
  }
  if (query.workType !== undefined) conditions.push(`${add(query.workType)} = ANY(p.work_types)`);
  if (query.languageId !== undefined) {
    const language = add(query.languageId);
    const minimum =
      query.languageMinLevel === undefined
        ? ""
        : ` AND ${LEVEL_RANK("cl.level")} >= ${LEVEL_RANK(`${add(query.languageMinLevel)}::text`)}`;
    conditions.push(`EXISTS (SELECT 1 FROM candidate_languages cl
      WHERE cl.user_id = p.user_id AND cl.language_id = ${language}${minimum})`);
  }
  if (query.educationLevelId !== undefined) {
    conditions.push(`EXISTS (SELECT 1 FROM candidate_educations ce JOIN education_levels el ON el.id = ce.education_level_id
      WHERE ce.user_id = p.user_id
        AND el.sort_order >= (SELECT sort_order FROM education_levels WHERE id = ${add(query.educationLevelId)}))`);
  }
  return conditions;
}
