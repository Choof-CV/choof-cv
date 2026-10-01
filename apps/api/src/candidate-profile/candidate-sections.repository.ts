import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import { normalizedSql } from "../referentials/search-normalization.js";
import type {
  EducationInput,
  ExperienceInput,
  LanguageLevel,
  SECTION_LIMITS,
  SKILL_PROPOSAL_STATUSES,
} from "./candidate-sections.schemas.js";

type Queryable = pg.Pool | pg.PoolClient;
type Reference = { id: string; code: string; labelFr: string; labelAr: string };
export type Section = keyof typeof SECTION_LIMITS;

export interface ExperienceRow {
  id: string;
  user_id: string;
  job_title: string;
  company_name: string | null;
  start_month: string;
  end_month: string | null;
  is_current: boolean;
  description: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface EducationRow {
  id: string;
  user_id: string;
  kind: "DEGREE" | "CERTIFICATION";
  title: string;
  institution: string | null;
  education_level: Reference | null;
  start_year: number | null;
  end_year: number | null;
  created_at: Date;
  updated_at: Date;
}

export interface SkillRow {
  user_id: string;
  skill: Reference;
}

export interface SkillProposalRow {
  id: string;
  user_id: string;
  label: string;
  status: (typeof SKILL_PROPOSAL_STATUSES)[number];
  created_at: Date;
  updated_at: Date;
}

export interface LanguageRow {
  user_id: string;
  language: Reference;
  level: LanguageLevel;
  created_at: Date;
  updated_at: Date;
}

const SECTION_TABLES: Record<Section, string> = {
  experiences: "candidate_experiences",
  educations: "candidate_educations",
  skills: "candidate_skills",
  languages: "candidate_languages",
  skillProposals: "candidate_skill_proposals",
};

/**
 * Clé de doublon d'un libellé : normalisation de la recherche des référentiels (3.A.2), espaces réduits.
 * Identique à la colonne générée `candidate_skill_proposals.normalized_label` (vérifié par les tests).
 */
export const proposalKeySql = (expression: string) =>
  `btrim(regexp_replace(${normalizedSql(expression)}, '[[:space:]]+', ' ', 'g'))`;

const PROPOSAL_COLUMNS = "p.id, p.user_id, p.label, p.status, p.created_at, p.updated_at";

const reference = (alias: string) =>
  `json_build_object('id', ${alias}.id, 'code', ${alias}.code, 'labelFr', ${alias}.label_fr, 'labelAr', ${alias}.label_ar)`;

const EXPERIENCE_COLUMNS = `e.id, e.user_id, e.job_title, e.company_name,
  to_char(e.start_month, 'YYYY-MM') AS start_month, to_char(e.end_month, 'YYYY-MM') AS end_month,
  e.is_current, e.description, e.created_at, e.updated_at`;
/** Ordre stable : expériences actuelles, puis début décroissant, puis la plus récemment ajoutée, puis id. */
const EXPERIENCE_ORDER = "ORDER BY e.is_current DESC, e.start_month DESC, e.created_at DESC, e.id";

const EDUCATION_COLUMNS = `e.id, e.user_id, e.kind, e.title, e.institution,
  CASE WHEN l.id IS NULL THEN NULL ELSE ${reference("l")} END AS education_level,
  e.start_year, e.end_year, e.created_at, e.updated_at`;
/** Ordre stable : fin puis début décroissants (années inconnues en dernier), ajout le plus récent, id. */
const EDUCATION_ORDER =
  "ORDER BY e.end_year DESC NULLS LAST, e.start_year DESC NULLS LAST, e.created_at DESC, e.id";

const month = (parameter: string) => `(${parameter}::text || '-01')::date`;

/**
 * Accès SQL aux éléments du profil (expériences, formations, compétences, langues). Toutes les requêtes
 * sont filtrées par le propriétaire (`user_id` issu de la session, jamais de la requête), y compris pour
 * lire, modifier ou supprimer un élément désigné par son identifiant.
 */
@Injectable()
export class CandidateSectionsRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  /** Verrouille le profil du propriétaire pour la transaction ; `false` s'il n'existe pas. */
  async lockProfile(db: Queryable, ownerUserId: string): Promise<boolean> {
    const { rowCount } = await db.query(
      "SELECT 1 FROM candidate_profiles WHERE user_id = $1 FOR UPDATE",
      [ownerUserId],
    );
    return rowCount === 1;
  }

  async count(db: Queryable, section: Section, ownerUserId: string): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${SECTION_TABLES[section]} WHERE user_id = $1`,
      [ownerUserId],
    );
    return rows[0]?.n ?? 0;
  }

  // Expériences.

  async listExperiences(ownerUserId: string): Promise<ExperienceRow[]> {
    const { rows } = await this.pool.query<ExperienceRow>(
      `SELECT ${EXPERIENCE_COLUMNS} FROM candidate_experiences e WHERE e.user_id = $1 ${EXPERIENCE_ORDER}`,
      [ownerUserId],
    );
    return rows;
  }

  async insertExperience(
    db: Queryable,
    ownerUserId: string,
    input: ExperienceInput,
  ): Promise<ExperienceRow | undefined> {
    const { rows } = await db.query<ExperienceRow>(
      `INSERT INTO candidate_experiences AS e
         (user_id, job_title, company_name, start_month, end_month, is_current, description)
       VALUES ($1, $2, $3, ${month("$4")}, ${month("$5")}, $6, $7)
       RETURNING ${EXPERIENCE_COLUMNS}`,
      [ownerUserId, ...experienceValues(input)],
    );
    return rows[0];
  }

  /** Remplace une expérience du propriétaire ; `undefined` si elle n'existe pas ou appartient à un autre. */
  async updateExperience(
    db: Queryable,
    ownerUserId: string,
    id: string,
    input: ExperienceInput,
  ): Promise<ExperienceRow | undefined> {
    const { rows } = await db.query<ExperienceRow>(
      `UPDATE candidate_experiences AS e SET
         job_title = $3, company_name = $4, start_month = ${month("$5")}, end_month = ${month("$6")},
         is_current = $7, description = $8
       WHERE e.id = $1 AND e.user_id = $2
       RETURNING ${EXPERIENCE_COLUMNS}`,
      [id, ownerUserId, ...experienceValues(input)],
    );
    return rows[0];
  }

  // Formations.

  async listEducations(ownerUserId: string): Promise<EducationRow[]> {
    const { rows } = await this.pool.query<EducationRow>(
      `SELECT ${EDUCATION_COLUMNS}
       FROM candidate_educations e LEFT JOIN education_levels l ON l.id = e.education_level_id
       WHERE e.user_id = $1 ${EDUCATION_ORDER}`,
      [ownerUserId],
    );
    return rows;
  }

  async insertEducation(
    db: Queryable,
    ownerUserId: string,
    input: EducationInput,
  ): Promise<EducationRow | undefined> {
    const { rows } = await db.query<EducationRow>(
      `WITH e AS (
         INSERT INTO candidate_educations
           (user_id, kind, title, institution, education_level_id, start_year, end_year)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *)
       SELECT ${EDUCATION_COLUMNS} FROM e LEFT JOIN education_levels l ON l.id = e.education_level_id`,
      [ownerUserId, ...educationValues(input)],
    );
    return rows[0];
  }

  async updateEducation(
    db: Queryable,
    ownerUserId: string,
    id: string,
    input: EducationInput,
  ): Promise<EducationRow | undefined> {
    const { rows } = await db.query<EducationRow>(
      `WITH e AS (
         UPDATE candidate_educations SET
           kind = $3, title = $4, institution = $5, education_level_id = $6, start_year = $7, end_year = $8
         WHERE id = $1 AND user_id = $2 RETURNING *)
       SELECT ${EDUCATION_COLUMNS} FROM e LEFT JOIN education_levels l ON l.id = e.education_level_id`,
      [id, ownerUserId, ...educationValues(input)],
    );
    return rows[0];
  }

  /** Niveau d'études existant et actif. */
  async isActiveEducationLevel(db: Queryable, id: string): Promise<boolean> {
    const { rowCount } = await db.query(
      "SELECT 1 FROM education_levels WHERE id = $1 AND is_active",
      [id],
    );
    return rowCount === 1;
  }

  /** Supprime un élément identifié par `id` (expérience ou formation) du propriétaire. */
  async deleteById(
    section: "experiences" | "educations",
    ownerUserId: string,
    id: string,
  ): Promise<{ user_id: string } | undefined> {
    const { rows } = await this.pool.query<{ user_id: string }>(
      `DELETE FROM ${SECTION_TABLES[section]} WHERE id = $1 AND user_id = $2 RETURNING user_id`,
      [id, ownerUserId],
    );
    return rows[0];
  }

  // Compétences.

  async listSkills(ownerUserId: string, db: Queryable = this.pool): Promise<SkillRow[]> {
    const { rows } = await db.query<SkillRow>(
      `SELECT cs.user_id, ${reference("s")} AS skill
       FROM candidate_skills cs JOIN skills s ON s.id = cs.skill_id
       WHERE cs.user_id = $1
       ORDER BY cs.created_at, s.label_fr, s.code`,
      [ownerUserId],
    );
    return rows;
  }

  /** Compétence sélectionnable : existante, active et validée (APPROVED) ; ni PENDING, ni REJECTED. */
  async isSelectableSkill(db: Queryable, skillId: string): Promise<boolean> {
    const { rowCount } = await db.query(
      "SELECT 1 FROM skills WHERE id = $1 AND is_active AND status = 'APPROVED'",
      [skillId],
    );
    return rowCount === 1;
  }

  /** Ajoute une compétence ; `undefined` si le propriétaire l'a déjà. */
  async insertSkill(
    db: Queryable,
    ownerUserId: string,
    skillId: string,
  ): Promise<SkillRow | undefined> {
    const { rows } = await db.query<SkillRow>(
      `WITH cs AS (
         INSERT INTO candidate_skills (user_id, skill_id) VALUES ($1, $2)
         ON CONFLICT (user_id, skill_id) DO NOTHING RETURNING user_id, skill_id)
       SELECT cs.user_id, ${reference("s")} AS skill FROM cs JOIN skills s ON s.id = cs.skill_id`,
      [ownerUserId, skillId],
    );
    return rows[0];
  }

  async deleteSkill(
    ownerUserId: string,
    skillId: string,
  ): Promise<{ user_id: string } | undefined> {
    const { rows } = await this.pool.query<{ user_id: string }>(
      "DELETE FROM candidate_skills WHERE user_id = $1 AND skill_id = $2 RETURNING user_id",
      [ownerUserId, skillId],
    );
    return rows[0];
  }

  // Propositions de compétences (ajout manuel contrôlé) : jamais dans `skills` ni `candidate_skills`.

  async listSkillProposals(ownerUserId: string): Promise<SkillProposalRow[]> {
    const { rows } = await this.pool.query<SkillProposalRow>(
      `SELECT ${PROPOSAL_COLUMNS} FROM candidate_skill_proposals p
       WHERE p.user_id = $1 ORDER BY p.created_at DESC, p.id`,
      [ownerUserId],
    );
    return rows;
  }

  /** Le libellé correspond (après normalisation) à une compétence sélectionnable du catalogue. */
  async isInSkillCatalog(db: Queryable, label: string): Promise<boolean> {
    const key = proposalKeySql("$1::text");
    const { rowCount } = await db.query(
      `SELECT 1 FROM skills s
       WHERE s.is_active AND s.status = 'APPROVED'
         AND (${proposalKeySql("s.label_fr")} = ${key} OR ${proposalKeySql("s.label_ar")} = ${key}
              OR EXISTS (SELECT 1 FROM unnest(s.synonyms_fr || s.synonyms_ar) AS synonym(value)
                         WHERE ${proposalKeySql("synonym.value")} = ${key}))
       LIMIT 1`,
      [label],
    );
    return rowCount === 1;
  }

  /** Le propriétaire a déjà une proposition équivalente en attente (PENDING) ou acceptée (APPROVED). */
  async hasActiveSkillProposal(
    db: Queryable,
    ownerUserId: string,
    label: string,
  ): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM candidate_skill_proposals
       WHERE user_id = $1 AND status IN ('PENDING', 'APPROVED')
         AND normalized_label = ${proposalKeySql("$2::text")}`,
      [ownerUserId, label],
    );
    return rowCount === 1;
  }

  /** Nouvelle proposition, toujours PENDING (valeur par défaut de la table, jamais fournie par le client). */
  async insertSkillProposal(
    db: Queryable,
    ownerUserId: string,
    label: string,
  ): Promise<SkillProposalRow | undefined> {
    const { rows } = await db.query<SkillProposalRow>(
      `INSERT INTO candidate_skill_proposals AS p (user_id, label) VALUES ($1, $2)
       RETURNING ${PROPOSAL_COLUMNS}`,
      [ownerUserId, label],
    );
    return rows[0];
  }

  /** Proposition du propriétaire (verrouillée pour la transaction) ; `undefined` sinon. */
  async findSkillProposal(
    db: Queryable,
    ownerUserId: string,
    id: string,
  ): Promise<SkillProposalRow | undefined> {
    const { rows } = await db.query<SkillProposalRow>(
      `SELECT ${PROPOSAL_COLUMNS} FROM candidate_skill_proposals p
       WHERE p.id = $1 AND p.user_id = $2 FOR UPDATE`,
      [id, ownerUserId],
    );
    return rows[0];
  }

  async deleteSkillProposal(db: Queryable, ownerUserId: string, id: string): Promise<void> {
    await db.query("DELETE FROM candidate_skill_proposals WHERE id = $1 AND user_id = $2", [
      id,
      ownerUserId,
    ]);
  }

  // Langues.

  async listLanguages(ownerUserId: string): Promise<LanguageRow[]> {
    const { rows } = await this.pool.query<LanguageRow>(
      `SELECT cl.user_id, ${reference("l")} AS language, cl.level, cl.created_at, cl.updated_at
       FROM candidate_languages cl JOIN languages l ON l.id = cl.language_id
       WHERE cl.user_id = $1
       ORDER BY cl.created_at, l.label_fr, l.code`,
      [ownerUserId],
    );
    return rows;
  }

  async isActiveLanguage(db: Queryable, languageId: string): Promise<boolean> {
    const { rowCount } = await db.query("SELECT 1 FROM languages WHERE id = $1 AND is_active", [
      languageId,
    ]);
    return rowCount === 1;
  }

  /** Déclare une langue ; `undefined` si le propriétaire l'a déjà déclarée. */
  async insertLanguage(
    db: Queryable,
    ownerUserId: string,
    languageId: string,
    level: LanguageLevel,
  ): Promise<LanguageRow | undefined> {
    const { rows } = await db.query<LanguageRow>(
      `WITH cl AS (
         INSERT INTO candidate_languages (user_id, language_id, level) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, language_id) DO NOTHING RETURNING *)
       SELECT cl.user_id, ${reference("l")} AS language, cl.level, cl.created_at, cl.updated_at
       FROM cl JOIN languages l ON l.id = cl.language_id`,
      [ownerUserId, languageId, level],
    );
    return rows[0];
  }

  async updateLanguageLevel(
    ownerUserId: string,
    languageId: string,
    level: LanguageLevel,
  ): Promise<LanguageRow | undefined> {
    const { rows } = await this.pool.query<LanguageRow>(
      `WITH cl AS (
         UPDATE candidate_languages SET level = $3
         WHERE user_id = $1 AND language_id = $2 RETURNING *)
       SELECT cl.user_id, ${reference("l")} AS language, cl.level, cl.created_at, cl.updated_at
       FROM cl JOIN languages l ON l.id = cl.language_id`,
      [ownerUserId, languageId, level],
    );
    return rows[0];
  }

  async deleteLanguage(
    ownerUserId: string,
    languageId: string,
  ): Promise<{ user_id: string } | undefined> {
    const { rows } = await this.pool.query<{ user_id: string }>(
      "DELETE FROM candidate_languages WHERE user_id = $1 AND language_id = $2 RETURNING user_id",
      [ownerUserId, languageId],
    );
    return rows[0];
  }
}

function experienceValues(input: ExperienceInput): unknown[] {
  return [
    input.jobTitle,
    input.companyName,
    input.startMonth,
    input.endMonth,
    input.isCurrent,
    input.description,
  ];
}

function educationValues(input: EducationInput): unknown[] {
  return [
    input.kind,
    input.title,
    input.institution,
    input.educationLevelId,
    input.startYear,
    input.endYear,
  ];
}
