import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import {
  JOB_JOINS,
  JOB_SUMMARY_COLUMNS,
  type JobSummaryRow,
  OPEN_JOB,
  type Queryable,
} from "../candidate-jobs/candidate-jobs.repository.js";
import { DATABASE_POOL } from "../database/database.module.js";
import {
  COLUMNS as DISCOVERY_COLUMNS,
  JOINS as DISCOVERY_JOINS,
  discoveryConditions,
  type DiscoveryRow,
  VISIBLE_TO_COMPANY,
} from "../recruiter/recruiter-discovery.repository.js";
import type { DiscoveryFilters } from "../recruiter/recruiter-discovery.schemas.js";
import type {
  CandidateFeatures,
  LanguageLevel,
  MatchComponent,
  MatchingWeights,
  MatchReason,
  MatchResult,
  OfferFeatures,
  Place,
} from "./matching.engine.js";
import type { MatchCursor, WeightsInput } from "./matching.schemas.js";

/**
 * Offre recommandable au candidat `${user}` : disponible (`OPEN_JOB`), entreprise ni refusée ni restreinte (Lot 3.K),
 * aucun blocage entre le candidat et l'entreprise, dans un sens ou dans l'autre (Lot 3.J). UNE seule définition :
 * calcul, recommandations, explication d'une offre.
 */
const RECOMMENDABLE = (j: string, user: string) => `(${OPEN_JOB(j)}
    AND EXISTS (SELECT 1 FROM companies rc WHERE rc.id = ${j}.company_id
                AND rc.verification_status NOT IN ('REJECTED', 'RESTRICTED'))
    AND NOT EXISTS (SELECT 1 FROM blocks rb WHERE rb.candidate_user_id = ${user} AND rb.company_id = ${j}.company_id))`;

/** Mois d'expérience déclarés : même calcul que le filtre du fil (somme des expériences, Lot 3.H). */
const EXPERIENCE_MONTHS = (userId: string) => `(SELECT COALESCE(sum(
    date_part('year', age(COALESCE(e.end_month, date_trunc('month', current_date)::date), e.start_month)) * 12
    + date_part('month', age(COALESCE(e.end_month, date_trunc('month', current_date)::date), e.start_month))
  ), 0)::int FROM candidate_experiences e WHERE e.user_id = ${userId})`;

const PLACE = (ci: string) =>
  `CASE WHEN ${ci}.id IS NULL THEN NULL ELSE json_build_object('cityId', ${ci}.id, 'regionId', ${ci}.region_id,
     'latitude', ${ci}.latitude, 'longitude', ${ci}.longitude) END`;

interface CandidateFeaturesRow {
  sector_id: string | null;
  user_id: string;
  city: Place | null;
  mobility_region_ids: string[];
  availability: "IMMEDIATE" | "FROM_DATE" | null;
  available_from: string | null;
  experience_months: number;
  skill_ids: string[];
  occupation: { id: string; parentId: string | null } | null;
  languages: { id: string; level: LanguageLevel }[];
  education_rank: number | null;
}

interface OfferFeaturesRow {
  sector_id: string | null;
  id: string;
  occupation: { id: string; parentId: string | null } | null;
  city: Place | null;
  remote_possible: boolean;
  min_experience_years: number | null;
  starts_on: string | null;
  education_level: OfferFeatures["educationLevel"];
  skills: OfferFeatures["skills"];
  languages: OfferFeatures["languages"];
}

/** Score conservé (`match_scores`). */
export interface StoredMatchRow {
  score: number;
  components: MatchComponent[];
  reasons: MatchReason[];
  weights_id: number;
  engine_version: number;
  computed_at: Date;
}

export interface WeightsRow {
  id: number;
  skills: number;
  occupation: number;
  location: number;
  experience: number;
  availability: number;
  languages_education: number;
  reason: string | null;
  created_by_user_id: string | null;
  created_at: Date;
}

export const weightsOf = (row: WeightsRow): MatchingWeights => ({
  skills: row.skills,
  occupation: row.occupation,
  location: row.location,
  experience: row.experience,
  availability: row.availability,
  languagesEducation: row.languages_education,
});

const MATCH_COLUMNS = (ms: string) =>
  `${ms}.score, ${ms}.components, ${ms}.reasons, ${ms}.weights_id, ${ms}.engine_version, ${ms}.computed_at`;

type Ranked<Row> = Row & { cursor_score: number; cursor_id: string };

/** Candidat du fil avec son meilleur score conservé parmi les offres retenues (`null` : pas encore calculé). */
export type BestCandidateRow = DiscoveryRow & {
  [K in keyof StoredMatchRow]: StoredMatchRow[K] | null;
} & { best_offer_id: string | null };

/** Condition de page suivante (tri décroissant sur `(score, identifiant)`). */
function afterMatch(
  score: string,
  id: string,
  cursor: MatchCursor,
  add: (value: unknown) => string,
): string {
  return `(${score}, ${id}) < (${add(cursor.score)}::int, ${add(cursor.id)}::uuid)`;
}

/**
 * Données du matching (CDC §8). Lecture des caractéristiques PAR LOTS (identifiants triés, jamais toute la base en
 * mémoire), conservation du dernier score de chaque couple, listes classées et paginées par la base.
 */
@Injectable()
export class MatchingRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  // Pondérations.

  async currentWeights(db: Queryable = this.pool): Promise<WeightsRow> {
    const { rows } = await db.query<WeightsRow>(
      "SELECT * FROM matching_weights ORDER BY id DESC LIMIT 1",
    );
    const row = rows[0];
    if (row === undefined) throw new Error("matching_weights vide : migration du Lot 8 absente");
    return row;
  }

  async weightsHistory(limit: number): Promise<WeightsRow[]> {
    const { rows } = await this.pool.query<WeightsRow>(
      "SELECT * FROM matching_weights ORDER BY id DESC LIMIT $1",
      [limit],
    );
    return rows;
  }

  async insertWeights(input: WeightsInput, userId: string): Promise<WeightsRow> {
    const { rows } = await this.pool.query<WeightsRow>(
      `INSERT INTO matching_weights (skills, occupation, location, experience, availability, languages_education,
         reason, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        input.skills,
        input.occupation,
        input.location,
        input.experience,
        input.availability,
        input.languagesEducation,
        input.reason,
        userId,
      ],
    );
    const row = rows[0];
    if (row === undefined) throw new Error("matching_weights : insertion sans résultat");
    return row;
  }

  // Caractéristiques lues par le score (aucune donnée sensible : ni nom, ni photo, ni vidéo).

  async profileExists(userId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "SELECT 1 FROM candidate_profiles WHERE user_id = $1",
      [userId],
    );
    return rowCount === 1;
  }

  async candidateFeatures(userIds: readonly string[]): Promise<Map<string, CandidateFeatures>> {
    if (userIds.length === 0) return new Map();
    const { rows } = await this.pool.query<CandidateFeaturesRow>(
      `SELECT p.user_id, (SELECT sector_id FROM candidate_search_preferences sp WHERE sp.user_id = p.user_id) AS sector_id, ${PLACE("ci")} AS city,
         ARRAY(SELECT m.region_id::text FROM candidate_mobility_regions m WHERE m.user_id = p.user_id ORDER BY 1)
           AS mobility_region_ids,
         p.availability, to_char(p.available_from, 'YYYY-MM-DD') AS available_from,
         ${EXPERIENCE_MONTHS("p.user_id")} AS experience_months,
         ARRAY(SELECT cs.skill_id::text FROM candidate_skills cs WHERE cs.user_id = p.user_id
               UNION
               SELECT vs.skill_id::text FROM video_cvs v JOIN video_cv_skills vs ON vs.video_cv_id = v.id
               WHERE v.user_id = p.user_id AND v.status = 'PUBLISHED' ORDER BY 1) AS skill_ids,
         (SELECT json_build_object('id', o.id, 'parentId', o.parent_id)
            FROM video_cvs v JOIN occupations o ON o.id = v.occupation_id
           WHERE v.user_id = p.user_id AND v.status = 'PUBLISHED'
           ORDER BY v.published_at DESC, v.id DESC LIMIT 1) AS occupation,
         COALESCE((SELECT json_agg(json_build_object('id', cl.language_id, 'level', cl.level) ORDER BY cl.language_id)
                   FROM candidate_languages cl WHERE cl.user_id = p.user_id), '[]'::json) AS languages,
         (SELECT max(el.sort_order) FROM candidate_educations ce
            JOIN education_levels el ON el.id = ce.education_level_id WHERE ce.user_id = p.user_id) AS education_rank
       FROM candidate_profiles p LEFT JOIN cities ci ON ci.id = p.city_id
       WHERE p.user_id = ANY($1::uuid[])`,
      [userIds],
    );
    return new Map(
      rows.map((row) => [
        row.user_id,
        {
          skillIds: row.skill_ids,
          sectorId: row.sector_id,
          occupation: row.occupation,
          city: row.city,
          mobilityRegionIds: row.mobility_region_ids,
          experienceMonths: row.experience_months,
          availability:
            row.availability === "IMMEDIATE"
              ? { kind: "IMMEDIATE" }
              : row.availability === "FROM_DATE" && row.available_from !== null
                ? { kind: "FROM_DATE", date: row.available_from }
                : null,
          languages: row.languages,
          educationRank: row.education_rank,
        },
      ]),
    );
  }

  async offerFeatures(jobIds: readonly string[]): Promise<Map<string, OfferFeatures>> {
    if (jobIds.length === 0) return new Map();
    const { rows } = await this.pool.query<OfferFeaturesRow>(
      `SELECT j.id, j.sector_id,
         CASE WHEN o.id IS NULL THEN NULL ELSE json_build_object('id', o.id, 'parentId', o.parent_id) END
           AS occupation,
         ${PLACE("ci")} AS city, j.remote_possible, j.min_experience_years,
         to_char(j.starts_on, 'YYYY-MM-DD') AS starts_on,
         CASE WHEN el.id IS NULL THEN NULL ELSE json_build_object('id', el.id, 'labelFr', el.label_fr,
           'labelAr', el.label_ar, 'rank', el.sort_order) END AS education_level,
         COALESCE((SELECT json_agg(json_build_object('id', s.id, 'labelFr', s.label_fr, 'labelAr', s.label_ar,
                     'required', js.is_required) ORDER BY js.is_required DESC, s.label_fr, s.id)
                   FROM job_offer_skills js JOIN skills s ON s.id = js.skill_id WHERE js.job_offer_id = j.id),
                  '[]'::json) AS skills,
         COALESCE((SELECT json_agg(json_build_object('id', l.id, 'labelFr', l.label_fr, 'labelAr', l.label_ar,
                     'minLevel', jl.min_level, 'required', jl.is_required) ORDER BY jl.is_required DESC, l.label_fr, l.id)
                   FROM job_offer_languages jl JOIN languages l ON l.id = jl.language_id WHERE jl.job_offer_id = j.id),
                  '[]'::json) AS languages
       FROM job_offers j
         LEFT JOIN occupations o ON o.id = j.occupation_id
         LEFT JOIN cities ci ON ci.id = j.city_id
         LEFT JOIN education_levels el ON el.id = j.education_level_id
       WHERE j.id = ANY($1::uuid[])`,
      [jobIds],
    );
    return new Map(
      rows.map((row) => [
        row.id,
        {
          skills: row.skills,
          sectorId: row.sector_id,
          occupation: row.occupation,
          city: row.city,
          remotePossible: row.remote_possible,
          minExperienceYears: row.min_experience_years,
          startDate: row.starts_on,
          languages: row.languages,
          educationLevel: row.education_level,
        },
      ]),
    );
  }

  // Lots à calculer (ordre des identifiants : reprise exacte après chaque lot).

  /** Offres recommandables au candidat, par lot, après `afterId`. */
  async recommendableOfferIds(
    candidateUserId: string,
    afterId: string | null,
    batch: number,
  ): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT j.id FROM job_offers j
       WHERE ${RECOMMENDABLE("j", "$1")} AND ($2::uuid IS NULL OR j.id > $2::uuid)
       ORDER BY j.id LIMIT $3`,
      [candidateUserId, afterId, batch],
    );
    return rows.map((row) => row.id);
  }

  /** Candidats visibles par l'entreprise (règle du fil) et retenus par les filtres, par lot, après `afterId`. */
  async visibleCandidateIds(
    companyId: string,
    filters: DiscoveryFilters,
    afterId: string | null,
    batch: number,
  ): Promise<string[]> {
    const params: unknown[] = [companyId, afterId, batch];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = [VISIBLE_TO_COMPANY("v", "p"), ...discoveryConditions(filters, add)];
    const { rows } = await this.pool.query<{ user_id: string }>(
      `SELECT v.user_id FROM video_cvs v ${DISCOVERY_JOINS}
       WHERE ${conditions.join(" AND ")} AND ($2::uuid IS NULL OR v.user_id > $2::uuid)
       ORDER BY v.user_id LIMIT $3`,
      params,
    );
    return rows.map((row) => row.user_id);
  }

  /** Conserve les scores calculés (dernier calcul de chaque couple), en une requête par lot. */
  async saveScores(
    weightsId: number,
    engineVersion: number,
    scores: readonly { candidateUserId: string; jobOfferId: string; result: MatchResult }[],
  ): Promise<void> {
    if (scores.length === 0) return;
    await this.pool.query(
      `INSERT INTO match_scores (candidate_user_id, job_offer_id, weights_id, engine_version, score, components,
         reasons, computed_at)
       SELECT s.candidate_user_id, s.job_offer_id, $1, $2, s.score, s.components, s.reasons, now()
       FROM unnest($3::uuid[], $4::uuid[], $5::int[], $6::jsonb[], $7::jsonb[])
         AS s (candidate_user_id, job_offer_id, score, components, reasons)
       ON CONFLICT (candidate_user_id, job_offer_id) DO UPDATE SET weights_id = EXCLUDED.weights_id,
         engine_version = EXCLUDED.engine_version, score = EXCLUDED.score, components = EXCLUDED.components,
         reasons = EXCLUDED.reasons, computed_at = EXCLUDED.computed_at`,
      [
        weightsId,
        engineVersion,
        scores.map((item) => item.candidateUserId),
        scores.map((item) => item.jobOfferId),
        scores.map((item) => item.result.score),
        scores.map((item) => JSON.stringify(item.result.components)),
        scores.map((item) => JSON.stringify(item.result.reasons)),
      ],
    );
  }

  // Listes et explications.

  /** Recommandations du candidat (`$1`) : offres recommandables, score décroissant, `limit + 1` lignes. */
  async recommendations(
    candidateUserId: string,
    page: { minScore: number; cursor?: MatchCursor; limit: number },
  ): Promise<Ranked<JobSummaryRow & StoredMatchRow>[]> {
    const params: unknown[] = [candidateUserId, page.limit + 1, page.minScore];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = [RECOMMENDABLE("j", "$1"), "ms.score >= $3"];
    if (page.cursor !== undefined)
      conditions.push(afterMatch("ms.score", "j.id", page.cursor, add));
    const { rows } = await this.pool.query<Ranked<JobSummaryRow & StoredMatchRow>>(
      `SELECT ${JOB_SUMMARY_COLUMNS}, ${MATCH_COLUMNS("ms")}, ms.score AS cursor_score, j.id AS cursor_id
       FROM match_scores ms JOIN job_offers j ON j.id = ms.job_offer_id ${JOB_JOINS}
       WHERE ms.candidate_user_id = $1 AND ${conditions.join(" AND ")}
       ORDER BY ms.score DESC, j.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  /** Offre recommandable au candidat (`undefined` sinon : 404 sans révéler l'existence). */
  async isRecommendable(candidateUserId: string, jobId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `SELECT 1 FROM job_offers j WHERE j.id = $2 AND ${RECOMMENDABLE("j", "$1")}`,
      [candidateUserId, jobId],
    );
    return rowCount === 1;
  }

  async storedMatch(
    candidateUserId: string,
    jobOfferId: string,
  ): Promise<StoredMatchRow | undefined> {
    const { rows } = await this.pool.query<StoredMatchRow>(
      `SELECT ${MATCH_COLUMNS("ms")} FROM match_scores ms WHERE ms.candidate_user_id = $1 AND ms.job_offer_id = $2`,
      [candidateUserId, jobOfferId],
    );
    return rows[0];
  }

  /** Offre de l'entreprise, non archivée (référence du tri par pertinence). */
  async companyOffer(companyId: string, jobId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "SELECT 1 FROM job_offers WHERE id = $1 AND company_id = $2 AND status <> 'ARCHIVED'",
      [jobId, companyId],
    );
    return rowCount === 1;
  }

  /**
   * Candidats visibles du fil classés pour l'offre `$3` : TOUS restent listés (§8 « sans masquer totalement les
   * autres profils ») ; un candidat sans score conservé est classé à 0 puis calculé par le service.
   */
  async relevantCandidates(
    companyId: string,
    recruiterUserId: string,
    jobId: string,
    query: DiscoveryFilters & { cursor?: MatchCursor; limit: number },
  ): Promise<
    Ranked<
      DiscoveryRow & {
        [K in keyof StoredMatchRow]: StoredMatchRow[K] | null;
      }
    >[]
  > {
    const params: unknown[] = [companyId, recruiterUserId, jobId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = [VISIBLE_TO_COMPANY("v", "p"), ...discoveryConditions(query, add)];
    if (query.cursor !== undefined) {
      conditions.push(afterMatch("COALESCE(ms.score, 0)", "v.id", query.cursor, add));
    }
    const { rows } = await this.pool.query(
      `SELECT ${DISCOVERY_COLUMNS}, ${MATCH_COLUMNS("ms")}, COALESCE(ms.score, 0) AS cursor_score,
         v.id AS cursor_id
       FROM video_cvs v ${DISCOVERY_JOINS}
         LEFT JOIN match_scores ms ON ms.job_offer_id = $3 AND ms.candidate_user_id = v.user_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY COALESCE(ms.score, 0) DESC, v.id DESC LIMIT $4`,
      params,
    );
    return rows as Ranked<
      DiscoveryRow & { [K in keyof StoredMatchRow]: StoredMatchRow[K] | null }
    >[];
  }

  /**
   * Profil de recrutement de l'entreprise, lu comme une offre par le moteur (demande de Choof CV du 17/10/2026 :
   * « l'algorithme doit déjà connaître mon entreprise ») : secteur et ville de la fiche entreprise, métier le plus
   * fréquent et 10 compétences les plus fréquentes de ses offres (tous statuts), souhaitées. `undefined` : rien
   * de connu (ni secteur, ni ville, ni offre).
   */
  async companyProfileFeatures(companyId: string): Promise<OfferFeatures | undefined> {
    const { rows } = await this.pool.query<{
      sector_id: string | null;
      city: Place | null;
      occupation: OfferFeatures["occupation"];
      skills: OfferFeatures["skills"];
    }>(
      `SELECT c.sector_id, ${PLACE("ci")} AS city,
         (SELECT json_build_object('id', o.id, 'parentId', o.parent_id)
          FROM job_offers j JOIN occupations o ON o.id = j.occupation_id WHERE j.company_id = c.id
          GROUP BY o.id ORDER BY count(*) DESC, max(j.created_at) DESC, o.id LIMIT 1) AS occupation,
         COALESCE((SELECT json_agg(x.skill ORDER BY x.n DESC, x.label, x.id) FROM (
             SELECT s.id, s.label_fr AS label, count(*) AS n, json_build_object('id', s.id,
               'labelFr', s.label_fr, 'labelAr', s.label_ar, 'required', false) AS skill
             FROM job_offer_skills js JOIN job_offers j ON j.id = js.job_offer_id JOIN skills s ON s.id = js.skill_id
             WHERE j.company_id = c.id GROUP BY s.id ORDER BY count(*) DESC, s.label_fr, s.id LIMIT 10) x),
           '[]'::json) AS skills
       FROM companies c LEFT JOIN cities ci ON ci.id = c.city_id WHERE c.id = $1`,
      [companyId],
    );
    const row = rows[0];
    if (row === undefined) return undefined;
    if (
      row.sector_id === null &&
      row.city === null &&
      row.occupation === null &&
      row.skills.length === 0
    )
      return undefined;
    return {
      sectorId: row.sector_id,
      skills: row.skills,
      occupation: row.occupation,
      city: row.city,
      remotePossible: false,
      minExperienceYears: null,
      startDate: null,
      languages: [],
      educationLevel: null,
    };
  }

  /** Candidats du fil visibles par l'entreprise, désignés par leur compte (ordre non garanti). */
  async discoveryRowsFor(
    companyId: string,
    recruiterUserId: string,
    userIds: readonly string[],
  ): Promise<DiscoveryRow[]> {
    if (userIds.length === 0) return [];
    const { rows } = await this.pool.query<DiscoveryRow>(
      `SELECT ${DISCOVERY_COLUMNS} FROM video_cvs v ${DISCOVERY_JOINS}
       WHERE ${VISIBLE_TO_COMPANY("v", "p")} AND v.user_id = ANY($3::uuid[])`,
      [companyId, recruiterUserId, userIds],
    );
    return rows;
  }

  /**
   * Offres ouvertes de l'entreprise (`OPEN_JOB`), références du classement « meilleure correspondance » du fil :
   * les plus récemment publiées d'abord, au plus `limit` (calcul borné).
   */
  async openCompanyOffers(
    companyId: string,
    limit: number,
  ): Promise<{ id: string; title: string }[]> {
    const { rows } = await this.pool.query<{ id: string; title: string }>(
      `SELECT j.id, j.title FROM job_offers j WHERE j.company_id = $1 AND ${OPEN_JOB("j")}
       ORDER BY j.published_at DESC NULLS LAST, j.id DESC LIMIT $2`,
      [companyId, limit],
    );
    return rows;
  }

  /**
   * Fil des candidats classé par leur MEILLEUR score parmi les offres `$3` de l'entreprise (CDC §8) : chaque
   * candidat visible porte l'offre pour laquelle il est le plus pertinent ; TOUS restent listés (score 0 compris).
   * Aucune donnée de popularité (vues, favoris) n'intervient dans l'ordre.
   */
  async bestCandidates(
    companyId: string,
    recruiterUserId: string,
    offerIds: readonly string[],
    query: DiscoveryFilters & { cursor?: MatchCursor; limit: number },
  ): Promise<Ranked<BestCandidateRow>[]> {
    const params: unknown[] = [companyId, recruiterUserId, offerIds, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = [VISIBLE_TO_COMPANY("v", "p"), ...discoveryConditions(query, add)];
    if (query.cursor !== undefined) {
      conditions.push(afterMatch("COALESCE(best.score, 0)", "v.id", query.cursor, add));
    }
    const { rows } = await this.pool.query(
      `SELECT ${DISCOVERY_COLUMNS}, ${MATCH_COLUMNS("best")}, best.job_offer_id AS best_offer_id,
         COALESCE(best.score, 0) AS cursor_score, v.id AS cursor_id
       FROM video_cvs v ${DISCOVERY_JOINS}
         LEFT JOIN LATERAL (
           SELECT ms.job_offer_id, ${MATCH_COLUMNS("ms")} FROM match_scores ms
           WHERE ms.candidate_user_id = v.user_id AND ms.job_offer_id = ANY($3::uuid[])
           ORDER BY ms.score DESC, ms.job_offer_id LIMIT 1
         ) best ON true
       WHERE ${conditions.join(" AND ")}
       ORDER BY COALESCE(best.score, 0) DESC, v.id DESC LIMIT $4`,
      params,
    );
    return rows as Ranked<BestCandidateRow>[];
  }

  /** Candidature reçue par l'entreprise : candidat et offre. */
  async applicationPair(
    companyId: string,
    applicationId: string,
  ): Promise<{ candidate_user_id: string; job_offer_id: string } | undefined> {
    const { rows } = await this.pool.query<{ candidate_user_id: string; job_offer_id: string }>(
      `SELECT a.user_id AS candidate_user_id, a.job_offer_id FROM applications a
       JOIN job_offers j ON j.id = a.job_offer_id WHERE a.id = $1 AND j.company_id = $2`,
      [applicationId, companyId],
    );
    return rows[0];
  }

  /** Audit (administrateur) : scores conservés d'une offre ou d'un candidat, score décroissant. */
  async auditScores(query: {
    jobOfferId?: string;
    candidateUserId?: string;
    cursor?: MatchCursor;
    limit: number;
  }): Promise<Ranked<StoredMatchRow & { candidate_user_id: string; job_offer_id: string }>[]> {
    const params: unknown[] = [query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions: string[] = [];
    if (query.jobOfferId !== undefined)
      conditions.push(`ms.job_offer_id = ${add(query.jobOfferId)}`);
    if (query.candidateUserId !== undefined) {
      conditions.push(`ms.candidate_user_id = ${add(query.candidateUserId)}`);
    }
    // Liste d'une offre : ordre des candidats ; sinon : ordre des offres.
    const other = query.jobOfferId !== undefined ? "ms.candidate_user_id" : "ms.job_offer_id";
    if (query.cursor !== undefined)
      conditions.push(afterMatch("ms.score", other, query.cursor, add));
    const { rows } = await this.pool.query<
      Ranked<StoredMatchRow & { candidate_user_id: string; job_offer_id: string }>
    >(
      `SELECT ms.candidate_user_id, ms.job_offer_id, ${MATCH_COLUMNS("ms")}, ms.score AS cursor_score,
         ${other} AS cursor_id
       FROM match_scores ms WHERE ${conditions.join(" AND ")}
       ORDER BY ms.score DESC, ${other} DESC LIMIT $1`,
      params,
    );
    return rows;
  }
}
