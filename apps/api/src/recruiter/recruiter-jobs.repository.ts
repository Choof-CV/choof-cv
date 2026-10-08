import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { after, OPEN_JOB } from "../candidate-jobs/candidate-jobs.repository.js";
import type { ApplicationStatus } from "../candidate-jobs/candidate-jobs.schemas.js";
import { CURSOR_AT } from "../candidate-jobs/pagination.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { Queryable } from "./company.repository.js";
import type {
  JobOfferInput,
  JobOfferStatus,
  RecruiterJobsQuery,
  RecruiterJobView,
} from "./recruiter-jobs.schemas.js";

type Reference = { id: string; code: string; labelFr: string; labelAr: string };

export interface RecruiterJobRow {
  id: string;
  company_id: string;
  status: JobOfferStatus;
  open: boolean;
  title: string;
  description: string;
  missions: string | null;
  occupation: Reference | null;
  sector: Reference | null;
  city: (Reference & { regionId: string }) | null;
  contract_type: Reference | null;
  min_experience_years: number | null;
  remote_possible: boolean;
  requires_mobility: boolean;
  closes_at: Date | null;
  starts_on: string | null;
  education_level: Reference | null;
  skills: RecruiterJobView["skills"];
  languages: RecruiterJobView["languages"];
  application_counts: Partial<Record<ApplicationStatus, number>> | null;
  published_at: Date | null;
  closed_at: Date | null;
  archived_at: Date | null;
  /** Retrait par l'administration (Lot 10, §10) : motif communiqué à l'entreprise. */
  removed_at: Date | null;
  removal_reason: string | null;
  created_at: Date;
  updated_at: Date;
}

const reference = (alias: string) =>
  `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE json_build_object('id', ${alias}.id, 'code', ${alias}.code,
     'labelFr', ${alias}.label_fr, 'labelAr', ${alias}.label_ar) END`;

/** Offre complète vue par son entreprise (alias `j`). */
const select = (
  extra = "",
) => `SELECT j.id, j.company_id, j.status, ${OPEN_JOB("j")} AS open, j.title, j.description, j.missions,
    ${reference("o")} AS occupation, ${reference("se")} AS sector,
    CASE WHEN ci.id IS NULL THEN NULL ELSE json_build_object('id', ci.id, 'code', ci.code, 'labelFr', ci.label_fr,
      'labelAr', ci.label_ar, 'regionId', ci.region_id) END AS city,
    ${reference("ct")} AS contract_type, j.min_experience_years, j.remote_possible, j.requires_mobility, j.closes_at,
    to_char(j.starts_on, 'YYYY-MM-DD') AS starts_on, ${reference("el")} AS education_level,
    COALESCE((SELECT json_agg(json_build_object('id', s.id, 'code', s.code, 'labelFr', s.label_fr,
                'labelAr', s.label_ar, 'required', js.is_required) ORDER BY js.is_required DESC, s.label_fr, s.code)
              FROM job_offer_skills js JOIN skills s ON s.id = js.skill_id WHERE js.job_offer_id = j.id),
             '[]'::json) AS skills,
    COALESCE((SELECT json_agg(json_build_object('id', l.id, 'code', l.code, 'labelFr', l.label_fr,
                'labelAr', l.label_ar, 'minLevel', jl.min_level, 'required', jl.is_required)
                ORDER BY jl.is_required DESC, l.label_fr, l.code)
              FROM job_offer_languages jl JOIN languages l ON l.id = jl.language_id WHERE jl.job_offer_id = j.id),
             '[]'::json) AS languages,
    (SELECT json_object_agg(counts.status, counts.n) FROM (
       SELECT a.status, count(*)::int AS n FROM applications a WHERE a.job_offer_id = j.id GROUP BY a.status
     ) AS counts) AS application_counts,
    j.published_at, j.closed_at, j.archived_at, j.removed_at, j.removal_reason, j.created_at,
    j.updated_at${extra}
  FROM job_offers j
    LEFT JOIN occupations o ON o.id = j.occupation_id LEFT JOIN sectors se ON se.id = j.sector_id
    LEFT JOIN cities ci ON ci.id = j.city_id LEFT JOIN contract_types ct ON ct.id = j.contract_type_id
    LEFT JOIN education_levels el ON el.id = j.education_level_id`;

type Paged<Row> = Row & { cursor_at: string; cursor_id: string };

/** Offres d'UNE entreprise : toute requête est filtrée par `company_id` (entreprise du compte de la session). */
@Injectable()
export class RecruiterJobsRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async find(
    companyId: string,
    jobId: string,
    db: Queryable = this.pool,
  ): Promise<RecruiterJobRow | undefined> {
    const { rows } = await db.query<RecruiterJobRow>(
      `${select()} WHERE j.id = $1 AND j.company_id = $2`,
      [jobId, companyId],
    );
    return rows[0];
  }

  /** Offres de l'entreprise, les plus récemment créées d'abord ; filtre de statut facultatif. */
  async list(companyId: string, query: RecruiterJobsQuery): Promise<Paged<RecruiterJobRow>[]> {
    const params: unknown[] = [companyId, query.limit + 1];
    const add = (value: unknown) => {
      params.push(value);
      return `$${String(params.length)}`;
    };
    const conditions = ["j.company_id = $1"];
    if (query.status !== undefined) conditions.push(`j.status = ${add(query.status)}`);
    if (query.cursor !== undefined)
      conditions.push(after("j.created_at", "j.id", query.cursor, add));
    const { rows } = await this.pool.query<Paged<RecruiterJobRow>>(
      `${select(`, ${CURSOR_AT("j.created_at")} AS cursor_at, j.id AS cursor_id`)}
       WHERE ${conditions.join(" AND ")}
       ORDER BY j.created_at DESC, j.id DESC LIMIT $2`,
      params,
    );
    return rows;
  }

  /** Verrouille l'offre de l'entreprise pour la transaction ; statut et champs de publication actuels. */
  async lock(
    db: Queryable,
    companyId: string,
    jobId: string,
  ): Promise<
    | {
        status: JobOfferStatus;
        occupation_id: string | null;
        city_id: string | null;
        contract_type_id: string | null;
        closes_at: Date | null;
        removed: boolean;
      }
    | undefined
  > {
    const { rows } = await db.query<{
      status: JobOfferStatus;
      occupation_id: string | null;
      city_id: string | null;
      contract_type_id: string | null;
      closes_at: Date | null;
      removed: boolean;
    }>(
      `SELECT status, occupation_id, city_id, contract_type_id, closes_at, removed_at IS NOT NULL AS removed
       FROM job_offers
       WHERE id = $1 AND company_id = $2 FOR UPDATE`,
      [jobId, companyId],
    );
    return rows[0];
  }

  async insert(db: Queryable, companyId: string, input: JobOfferInput): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO job_offers (company_id, title, description, missions, occupation_id, sector_id, city_id,
         contract_type_id, min_experience_years, remote_possible, requires_mobility, closes_at, starts_on,
         education_level_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
      [companyId, ...fieldValues(input), input.startDate ?? null, input.educationLevelId ?? null],
    );
    const id = rows[0]?.id ?? "";
    await this.replaceCriteria(db, id, input);
    return id;
  }

  async update(
    db: Queryable,
    companyId: string,
    jobId: string,
    input: JobOfferInput,
  ): Promise<void> {
    await db.query(
      `UPDATE job_offers SET title = $3, description = $4, missions = $5, occupation_id = $6, sector_id = $7,
         city_id = $8, contract_type_id = $9, min_experience_years = $10, remote_possible = $11,
         requires_mobility = $12, closes_at = $13,
         starts_on = CASE WHEN $14::boolean THEN $15::date ELSE starts_on END,
         education_level_id = CASE WHEN $16::boolean THEN $17::uuid ELSE education_level_id END
       WHERE id = $1 AND company_id = $2`,
      [
        jobId,
        companyId,
        ...fieldValues(input),
        input.startDate !== undefined,
        input.startDate ?? null,
        input.educationLevelId !== undefined,
        input.educationLevelId ?? null,
      ],
    );
    await this.replaceCriteria(db, jobId, input);
  }

  /** Changement de statut avec ses dates (contraintes `job_offers_*_check`). */
  async setStatus(
    db: Queryable,
    companyId: string,
    jobId: string,
    status: "PUBLISHED" | "PAUSED" | "CLOSED" | "ARCHIVED",
  ): Promise<void> {
    const dates = {
      PUBLISHED: "published_at = COALESCE(published_at, now())",
      PAUSED: "published_at = published_at",
      CLOSED: "closed_at = now()",
      ARCHIVED: "archived_at = now()",
    }[status];
    await db.query(
      `UPDATE job_offers SET status = $3, ${dates} WHERE id = $1 AND company_id = $2`,
      [jobId, companyId, status],
    );
  }

  /** Copie en brouillon (§7.4 « dupliquer ») : champs et critères, jamais les candidatures ni les dates. */
  async duplicate(db: Queryable, companyId: string, jobId: string): Promise<string | undefined> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO job_offers (company_id, title, description, missions, occupation_id, sector_id, city_id,
         contract_type_id, min_experience_years, remote_possible, requires_mobility, education_level_id)
       SELECT company_id, title, description, missions, occupation_id, sector_id, city_id, contract_type_id,
         min_experience_years, remote_possible, requires_mobility, education_level_id
       FROM job_offers WHERE id = $1 AND company_id = $2 AND removed_at IS NULL RETURNING id`,
      [jobId, companyId],
    );
    const copy = rows[0]?.id;
    if (copy === undefined) return undefined;
    await db.query(
      `INSERT INTO job_offer_skills (job_offer_id, skill_id, is_required)
       SELECT $2, skill_id, is_required FROM job_offer_skills WHERE job_offer_id = $1`,
      [jobId, copy],
    );
    await db.query(
      `INSERT INTO job_offer_languages (job_offer_id, language_id, min_level, is_required)
       SELECT $2, language_id, min_level, is_required FROM job_offer_languages WHERE job_offer_id = $1`,
      [jobId, copy],
    );
    return copy;
  }

  /** Nombre d'offres ouvertes de l'entreprise (plafond des entreprises non vérifiées). */
  async openOffers(db: Queryable, companyId: string): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM job_offers j WHERE j.company_id = $1 AND ${OPEN_JOB("j")}`,
      [companyId],
    );
    return rows[0]?.n ?? 0;
  }

  async verificationStatus(db: Queryable, companyId: string): Promise<string | undefined> {
    const { rows } = await db.query<{ verification_status: string }>(
      "SELECT verification_status FROM companies WHERE id = $1",
      [companyId],
    );
    return rows[0]?.verification_status;
  }

  // Référentiels sélectionnables (actifs ; compétences validées ; métier dont la famille est active).

  async unselectable(
    db: Queryable,
    input: JobOfferInput,
  ): Promise<{ path: string; code: string }[]> {
    const issues: { path: string; code: string }[] = [];
    const check = async (path: string, id: string | null, sql: string) => {
      if (id === null) return;
      const { rowCount } = await db.query(sql, [id]);
      if (rowCount !== 1) issues.push({ path, code: "unknown_or_inactive" });
    };
    await check(
      "occupationId",
      input.occupationId,
      `SELECT 1 FROM occupations o LEFT JOIN occupations p ON p.id = o.parent_id
       WHERE o.id = $1 AND o.is_active AND (o.parent_id IS NULL OR p.is_active)`,
    );
    await check("sectorId", input.sectorId, "SELECT 1 FROM sectors WHERE id = $1 AND is_active");
    await check(
      "cityId",
      input.cityId,
      `SELECT 1 FROM cities c JOIN regions r ON r.id = c.region_id WHERE c.id = $1 AND c.is_active AND r.is_active`,
    );
    await check(
      "contractTypeId",
      input.contractTypeId,
      "SELECT 1 FROM contract_types WHERE id = $1 AND is_active",
    );
    await check(
      "educationLevelId",
      input.educationLevelId ?? null,
      "SELECT 1 FROM education_levels WHERE id = $1 AND is_active",
    );
    for (const [index, item] of input.skills.entries()) {
      await check(
        `skills.${String(index)}.skillId`,
        item.skillId,
        "SELECT 1 FROM skills WHERE id = $1 AND is_active AND status = 'APPROVED'",
      );
    }
    for (const [index, item] of input.languages.entries()) {
      await check(
        `languages.${String(index)}.languageId`,
        item.languageId,
        "SELECT 1 FROM languages WHERE id = $1 AND is_active",
      );
    }
    return issues;
  }

  private async replaceCriteria(db: Queryable, jobId: string, input: JobOfferInput): Promise<void> {
    await db.query("DELETE FROM job_offer_skills WHERE job_offer_id = $1", [jobId]);
    await db.query("DELETE FROM job_offer_languages WHERE job_offer_id = $1", [jobId]);
    for (const item of input.skills) {
      await db.query(
        "INSERT INTO job_offer_skills (job_offer_id, skill_id, is_required) VALUES ($1, $2, $3)",
        [jobId, item.skillId, item.required],
      );
    }
    for (const item of input.languages) {
      await db.query(
        `INSERT INTO job_offer_languages (job_offer_id, language_id, min_level, is_required)
         VALUES ($1, $2, $3, $4)`,
        [jobId, item.languageId, item.minLevel, item.required],
      );
    }
  }
}

function fieldValues(input: JobOfferInput): unknown[] {
  return [
    input.title,
    input.description,
    input.missions,
    input.occupationId,
    input.sectorId,
    input.cityId,
    input.contractTypeId,
    input.minExperienceYears,
    input.remotePossible,
    input.requiresMobility,
    input.closesAt,
  ];
}
