import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import { normalizedSql } from "../referentials/search-normalization.js";
import type {
  ApplicationStatus,
  JobAvailability,
  JobDetail,
  JobSearchQuery,
} from "./candidate-jobs.schemas.js";
import { CURSOR_AT, type Cursor } from "./pagination.js";

export type Queryable = pg.Pool | pg.PoolClient;
type Reference = { id: string; code: string; labelFr: string; labelAr: string };

/**
 * Offre disponible pour les candidats : publiée et date limite non passée. UNE seule définition, utilisée par
 * le fil, la recherche, les favoris et les candidatures.
 */
export const OPEN_JOB = (j: string) =>
  `(${j}.status = 'PUBLISHED' AND (${j}.closes_at IS NULL OR ${j}.closes_at > now()))`;

const AVAILABILITY = (j: string) =>
  `CASE WHEN ${OPEN_JOB(j)} THEN 'OPEN' WHEN ${j}.status = 'PAUSED' THEN 'PAUSED' ELSE 'CLOSED' END`;

const reference = (alias: string) =>
  `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE json_build_object('id', ${alias}.id, 'code', ${alias}.code,
     'labelFr', ${alias}.label_fr, 'labelAr', ${alias}.label_ar) END`;

export interface JobSummaryRow {
  id: string;
  title: string;
  company: { id: string; name: string };
  city: (Reference & { regionId: string }) | null;
  contract_type: Reference | null;
  min_experience_years: number | null;
  remote_possible: boolean;
  requires_mobility: boolean;
  published_at: Date | null;
  closes_at: Date | null;
  availability: JobAvailability;
  is_favorite: boolean;
  application: { id: string; status: ApplicationStatus } | null;
}

export interface JobDetailRow extends JobSummaryRow {
  description: string;
  missions: string | null;
  occupation: Reference | null;
  sector: Reference | null;
  starts_on: string | null;
  education_level: Reference | null;
  skills: JobDetail["skills"];
  languages: JobDetail["languages"];
}

/**
 * Colonnes du résumé d'une offre, vues par le candidat `$1` (favori, candidature). Alias : `j` (offre),
 * `co` (entreprise), `ci` (ville), `ct` (type de contrat).
 */
export const JOB_SUMMARY_COLUMNS = `j.id, j.title, json_build_object('id', co.id, 'name', co.name) AS company,
    CASE WHEN ci.id IS NULL THEN NULL ELSE json_build_object('id', ci.id, 'code', ci.code,
      'labelFr', ci.label_fr, 'labelAr', ci.label_ar, 'regionId', ci.region_id) END AS city,
    ${reference("ct")} AS contract_type,
    j.min_experience_years, j.remote_possible, j.requires_mobility, j.published_at, j.closes_at,
    ${AVAILABILITY("j")} AS availability,
    EXISTS (SELECT 1 FROM candidate_job_favorites f WHERE f.job_offer_id = j.id AND f.user_id = $1) AS is_favorite,
    (SELECT json_build_object('id', a.id, 'status', a.status) FROM applications a
      WHERE a.job_offer_id = j.id AND a.user_id = $1) AS application`;

export const JOB_JOINS = `JOIN companies co ON co.id = j.company_id
    LEFT JOIN cities ci ON ci.id = j.city_id
    LEFT JOIN contract_types ct ON ct.id = j.contract_type_id`;

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

/**
 * Offres (lecture candidat) et favoris. Le candidat (`$1`) est TOUJOURS celui de la session : il ne sert qu'à
 * calculer ses favoris et candidatures ; aucune donnée d'un autre candidat n'est lue ni renvoyée.
 */
@Injectable()
export class CandidateJobsRepository {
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

  async profileExists(db: Queryable, ownerUserId: string, lock = false): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM candidate_profiles WHERE user_id = $1${lock ? " FOR SHARE" : ""}`,
      [ownerUserId],
    );
    return rowCount === 1;
  }

  /**
   * Offres disponibles, les plus récentes d'abord (publication, puis identifiant : ordre total), filtrées.
   * Lit `limit + 1` lignes (détection de la page suivante).
   */
  async search(viewerUserId: string, filters: JobSearchQuery): Promise<Paged<JobSummaryRow>[]> {
    const params: unknown[] = [viewerUserId, filters.limit + 1];
    const conditions = [OPEN_JOB("j")];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    if (filters.q !== undefined) {
      const term = normalizedSql(`${add(filters.q)}::text`);
      const found = (expression: string) => `strpos(${normalizedSql(expression)}, ${term}) > 0`;
      conditions.push(`(${found("j.title")} OR ${found("j.description")}
        OR ${found("coalesce(j.missions, '')")} OR ${found("co.name")}
        OR EXISTS (SELECT 1 FROM occupations o WHERE o.id = j.occupation_id
                   AND (${found("o.label_fr")} OR ${found("o.label_ar")})))`);
    }
    if (filters.occupationId !== undefined) {
      const id = add(filters.occupationId);
      conditions.push(`(j.occupation_id = ${id}
        OR EXISTS (SELECT 1 FROM occupations o WHERE o.id = j.occupation_id AND o.parent_id = ${id}))`);
    }
    if (filters.cityId !== undefined) conditions.push(`j.city_id = ${add(filters.cityId)}`);
    if (filters.regionId !== undefined) conditions.push(`ci.region_id = ${add(filters.regionId)}`);
    if (filters.contractTypeId !== undefined) {
      conditions.push(`j.contract_type_id = ${add(filters.contractTypeId)}`);
    }
    if (filters.maxExperienceYears !== undefined) {
      conditions.push(
        `(j.min_experience_years IS NULL OR j.min_experience_years <= ${add(filters.maxExperienceYears)})`,
      );
    }
    if (filters.remote !== undefined) conditions.push(`j.remote_possible = ${add(filters.remote)}`);
    if (filters.cursor !== undefined)
      conditions.push(after("j.published_at", "j.id", filters.cursor, add));

    const { rows } = await this.pool.query<Paged<JobSummaryRow>>(
      `SELECT ${JOB_SUMMARY_COLUMNS}, ${CURSOR_AT("j.published_at")} AS cursor_at, j.id AS cursor_id
       FROM job_offers j ${JOB_JOINS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY j.published_at DESC, j.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  /**
   * Détail d'une offre visible par le candidat : disponible, ou déjà liée à lui (favori, candidature) même si
   * elle ne l'est plus. Jamais un brouillon. `undefined` sinon (réponse 404, sans révéler l'existence).
   */
  async detail(viewerUserId: string, jobId: string): Promise<JobDetailRow | undefined> {
    const { rows } = await this.pool.query<JobDetailRow>(
      `SELECT ${JOB_SUMMARY_COLUMNS}, j.description, j.missions,
         ${reference("o")} AS occupation, ${reference("se")} AS sector,
         to_char(j.starts_on, 'YYYY-MM-DD') AS starts_on, ${reference("el")} AS education_level,
         COALESCE((SELECT json_agg(json_build_object('id', s.id, 'code', s.code, 'labelFr', s.label_fr,
                     'labelAr', s.label_ar, 'required', js.is_required)
                   ORDER BY js.is_required DESC, s.label_fr, s.code)
                   FROM job_offer_skills js JOIN skills s ON s.id = js.skill_id
                   WHERE js.job_offer_id = j.id), '[]'::json) AS skills,
         COALESCE((SELECT json_agg(json_build_object('id', l.id, 'code', l.code, 'labelFr', l.label_fr,
                     'labelAr', l.label_ar, 'minLevel', jl.min_level, 'required', jl.is_required)
                   ORDER BY jl.is_required DESC, l.label_fr, l.code)
                   FROM job_offer_languages jl JOIN languages l ON l.id = jl.language_id
                   WHERE jl.job_offer_id = j.id), '[]'::json) AS languages
       FROM job_offers j ${JOB_JOINS}
         LEFT JOIN occupations o ON o.id = j.occupation_id
         LEFT JOIN sectors se ON se.id = j.sector_id
         LEFT JOIN education_levels el ON el.id = j.education_level_id
       WHERE j.id = $2 AND j.status <> 'DRAFT'
         AND (${OPEN_JOB("j")}
           OR EXISTS (SELECT 1 FROM candidate_job_favorites f WHERE f.job_offer_id = j.id AND f.user_id = $1)
           OR EXISTS (SELECT 1 FROM applications a WHERE a.job_offer_id = j.id AND a.user_id = $1))`,
      [viewerUserId, jobId],
    );
    return rows[0];
  }

  /** État d'une offre pour une action du candidat : `undefined` si inexistante ou brouillon (jamais publiée). */
  async jobState(
    db: Queryable,
    jobId: string,
    lock = false,
  ): Promise<{ open: boolean } | undefined> {
    const { rows } = await db.query<{ open: boolean }>(
      `SELECT ${OPEN_JOB("j")} AS open FROM job_offers j
       WHERE j.id = $1 AND j.status <> 'DRAFT'${lock ? " FOR SHARE" : ""}`,
      [jobId],
    );
    return rows[0];
  }

  // Favoris (propriétaire : `ownerUserId`, issu de la session).

  /** Ajoute le favori ; `undefined` s'il existait déjà (aucune modification). */
  async addFavorite(
    db: Queryable,
    ownerUserId: string,
    jobId: string,
  ): Promise<{ created_at: Date } | undefined> {
    const { rows } = await db.query<{ created_at: Date }>(
      `INSERT INTO candidate_job_favorites (user_id, job_offer_id) VALUES ($1, $2)
       ON CONFLICT (user_id, job_offer_id) DO NOTHING RETURNING created_at`,
      [ownerUserId, jobId],
    );
    return rows[0];
  }

  async findFavorite(
    db: Queryable,
    ownerUserId: string,
    jobId: string,
  ): Promise<{ user_id: string; created_at: Date } | undefined> {
    const { rows } = await db.query<{ user_id: string; created_at: Date }>(
      "SELECT user_id, created_at FROM candidate_job_favorites WHERE user_id = $1 AND job_offer_id = $2",
      [ownerUserId, jobId],
    );
    return rows[0];
  }

  /** Retire le favori du candidat (aucun effet s'il n'existe pas) ; jamais celui d'un autre candidat. */
  async removeFavorite(ownerUserId: string, jobId: string): Promise<void> {
    await this.pool.query(
      "DELETE FROM candidate_job_favorites WHERE user_id = $1 AND job_offer_id = $2",
      [ownerUserId, jobId],
    );
  }

  /** Favoris du candidat, les plus récents d'abord ; offres encore disponibles ou non (jamais un brouillon). */
  async favorites(
    ownerUserId: string,
    page: { cursor?: Cursor; limit: number },
  ): Promise<Paged<JobSummaryRow & { user_id: string; favorited_at: Date }>[]> {
    const params: unknown[] = [ownerUserId, page.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["fav.user_id = $1", "j.status <> 'DRAFT'"];
    if (page.cursor !== undefined) {
      conditions.push(after("fav.created_at", "fav.job_offer_id", page.cursor, add));
    }
    const { rows } = await this.pool.query<
      Paged<JobSummaryRow & { user_id: string; favorited_at: Date }>
    >(
      `SELECT ${JOB_SUMMARY_COLUMNS}, fav.user_id, fav.created_at AS favorited_at,
         ${CURSOR_AT("fav.created_at")} AS cursor_at, fav.job_offer_id AS cursor_id
       FROM candidate_job_favorites fav JOIN job_offers j ON j.id = fav.job_offer_id ${JOB_JOINS}
       WHERE ${conditions.join(" AND ")}
       ORDER BY fav.created_at DESC, fav.job_offer_id DESC LIMIT $2`,
      params,
    );
    return rows;
  }
}

/** Condition de page suivante (tri décroissant sur `(date, identifiant)`). */
export function after(
  atColumn: string,
  idColumn: string,
  cursor: Cursor,
  add: (value: unknown) => string,
): string {
  return `(${atColumn}, ${idColumn}) < (${add(cursor.at)}::timestamptz, ${add(cursor.id)}::uuid)`;
}
