import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import type { CompanyInput, VerificationStatus } from "./company.schemas.js";

export type Queryable = pg.Pool | pg.PoolClient;
type Reference = { id: string; code: string; labelFr: string; labelAr: string };

export interface CompanyRow {
  id: string;
  name: string;
  sector: Reference | null;
  city: (Reference & { regionId: string }) | null;
  size_range: CompanyInput["sizeRange"];
  description: string | null;
  website_url: string | null;
  social_urls: string[];
  logo_key: string | null;
  logo_mime: string | null;
  logo_width: number | null;
  logo_height: number | null;
  verification_status: VerificationStatus;
  verified_at: Date | null;
  verification_reason: string | null;
  first_name: string | null;
  last_name: string | null;
  job_title: string | null;
  professional_email: string | null;
  professional_phone: string | null;
  /** Le recruteur connecté est le représentant (créateur) de l'entreprise. */
  is_representative: boolean;
  open_offers: number;
  created_at: Date;
  updated_at: Date;
}

export interface LogoMetadata {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  sha256: string;
}

const reference = (alias: string) =>
  `CASE WHEN ${alias}.id IS NULL THEN NULL ELSE json_build_object('id', ${alias}.id, 'code', ${alias}.code,
     'labelFr', ${alias}.label_fr, 'labelAr', ${alias}.label_ar) END`;

/**
 * Entreprise du recruteur connecté. L'entreprise est TOUJOURS retrouvée à partir du compte de la session
 * (`company_members.user_id`), jamais d'un identifiant fourni par le client.
 */
@Injectable()
export class CompanyRepository {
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

  /** Entreprise du recruteur (`undefined` s'il n'en a pas encore) ; `lock` : verrou pour la transaction. */
  async companyIdOf(
    recruiterUserId: string,
    db: Queryable = this.pool,
    lock = false,
  ): Promise<string | undefined> {
    const { rows } = await db.query<{ company_id: string }>(
      `SELECT m.company_id FROM company_members m WHERE m.user_id = $1${lock ? " FOR UPDATE" : ""}`,
      [recruiterUserId],
    );
    return rows[0]?.company_id;
  }

  /** Statut de vérification de l'entreprise (Lot 3.K : refus et restriction bloquent les actions sortantes). */
  async verificationStatusOf(
    companyId: string,
    db: Queryable = this.pool,
  ): Promise<string | undefined> {
    const { rows } = await db.query<{ verification_status: string }>(
      "SELECT verification_status FROM companies WHERE id = $1",
      [companyId],
    );
    return rows[0]?.verification_status;
  }

  async find(recruiterUserId: string, db: Queryable = this.pool): Promise<CompanyRow | undefined> {
    const { rows } = await db.query<CompanyRow>(
      `SELECT c.id, c.name, ${reference("s")} AS sector,
         CASE WHEN ci.id IS NULL THEN NULL ELSE json_build_object('id', ci.id, 'code', ci.code,
           'labelFr', ci.label_fr, 'labelAr', ci.label_ar, 'regionId', ci.region_id) END AS city,
         c.size_range, c.description, c.website_url, c.social_urls, c.logo_key, c.logo_mime, c.logo_width,
         c.logo_height, c.verification_status, c.verified_at, c.verification_reason, r.first_name, r.last_name,
         r.job_title,
         r.professional_email, r.professional_phone, m.is_representative,
         (SELECT count(*)::int FROM job_offers j WHERE j.company_id = c.id AND j.status = 'PUBLISHED'
           AND (j.closes_at IS NULL OR j.closes_at > now())) AS open_offers,
         c.created_at, c.updated_at
       FROM company_members m JOIN companies c ON c.id = m.company_id
         LEFT JOIN company_members r ON r.company_id = c.id AND r.is_representative
         LEFT JOIN sectors s ON s.id = c.sector_id LEFT JOIN cities ci ON ci.id = c.city_id
       WHERE m.user_id = $1`,
      [recruiterUserId],
    );
    return rows[0];
  }

  async create(db: Queryable, recruiterUserId: string, input: CompanyInput): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO companies (name, sector_id, city_id, size_range, description, website_url, social_urls)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      companyValues(input),
    );
    const companyId = rows[0]?.id ?? "";
    await db.query(
      `INSERT INTO company_members (company_id, user_id, first_name, last_name, job_title, professional_email,
         professional_phone, is_representative)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true)`,
      [companyId, recruiterUserId, ...representativeValues(input)],
    );
    return companyId;
  }

  async update(
    db: Queryable,
    companyId: string,
    recruiterUserId: string,
    input: CompanyInput,
  ): Promise<void> {
    await db.query(
      `UPDATE companies SET name = $1, sector_id = $2, city_id = $3, size_range = $4, description = $5,
         website_url = $6, social_urls = $7
       WHERE id = $8`,
      [...companyValues(input), companyId],
    );
    await db.query(
      `UPDATE company_members SET first_name = $3, last_name = $4, job_title = $5, professional_email = $6,
         professional_phone = $7
       WHERE company_id = $1 AND user_id = $2 AND is_representative`,
      [companyId, recruiterUserId, ...representativeValues(input)],
    );
  }

  async isActiveSector(db: Queryable, id: string): Promise<boolean> {
    const { rowCount } = await db.query("SELECT 1 FROM sectors WHERE id = $1 AND is_active", [id]);
    return rowCount === 1;
  }

  async isActiveCity(db: Queryable, id: string): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM cities c JOIN regions r ON r.id = c.region_id
       WHERE c.id = $1 AND c.is_active AND r.is_active`,
      [id],
    );
    return rowCount === 1;
  }

  /** Nouveau logo ; l'ancienne clé est mise en file de suppression par le déclencheur (même transaction). */
  async setLogo(db: Queryable, companyId: string, logo: LogoMetadata): Promise<void> {
    await db.query(
      `UPDATE companies SET logo_key = $2, logo_mime = $3, logo_size_bytes = $4, logo_width = $5,
         logo_height = $6, logo_sha256 = $7
       WHERE id = $1`,
      [
        companyId,
        logo.storageKey,
        logo.mimeType,
        logo.sizeBytes,
        logo.width,
        logo.height,
        logo.sha256,
      ],
    );
  }

  /** Retire le logo (clé mise en file par le déclencheur) ; renvoie l'ancienne clé, `null` s'il n'y en avait pas. */
  async removeLogo(db: Queryable, companyId: string): Promise<string | null> {
    const { rows } = await db.query<{ logo_key: string | null }>(
      `UPDATE companies c SET logo_key = NULL, logo_mime = NULL, logo_size_bytes = NULL, logo_width = NULL,
         logo_height = NULL, logo_sha256 = NULL
       FROM companies old WHERE c.id = $1 AND old.id = c.id RETURNING old.logo_key`,
      [companyId],
    );
    return rows[0]?.logo_key ?? null;
  }

  async lockCompany(db: Queryable, companyId: string): Promise<void> {
    await db.query("SELECT 1 FROM companies WHERE id = $1 FOR UPDATE", [companyId]);
  }

  /** Plafond d'offres ouvertes d'une entreprise non vérifiée (`null` : aucun ; décision O-038). */
  async unverifiedMaxOpenOffers(db: Queryable = this.pool): Promise<number | null> {
    const { rows } = await db.query<{ value: number | null }>(
      "SELECT unverified_max_open_offers AS value FROM recruiter_settings WHERE id",
    );
    return rows[0]?.value ?? null;
  }
}

function companyValues(input: CompanyInput): unknown[] {
  return [
    input.name,
    input.sectorId,
    input.cityId,
    input.sizeRange,
    input.description,
    input.websiteUrl,
    input.socialUrls,
  ];
}

function representativeValues(input: CompanyInput): unknown[] {
  const { representative } = input;
  return [
    representative.firstName,
    representative.lastName,
    representative.jobTitle,
    representative.professionalEmail,
    representative.professionalPhone,
  ];
}
