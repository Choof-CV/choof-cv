import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import type { ProfileInput } from "./candidate-profile.schemas.js";
import type { SearchPreferences } from "./search-preferences.schemas.js";

export interface ProfileRow {
  user_id: string;
  first_name: string;
  last_name: string;
  headline: string | null;
  city: { id: string; code: string; labelFr: string; labelAr: string; regionId: string } | null;
  mobility_regions: { id: string; code: string; labelFr: string; labelAr: string }[];
  availability: "IMMEDIATE" | "FROM_DATE" | null;
  available_from: string | null;
  work_types: ("FULL_TIME" | "PART_TIME" | "INTERNSHIP" | "MISSION")[];
  visibility: "VISIBLE" | "HIDDEN" | "ON_APPLICATION_ONLY";
  created_at: Date;
  updated_at: Date;
}

type Queryable = pg.Pool | pg.PoolClient;

/**
 * Accès SQL au profil de base. Toutes les requêtes sont filtrées par le propriétaire (`user_id` issu de
 * la session, jamais de la requête) ; les contrôles d'appartenance restent appliqués par le service.
 */
@Injectable()
export class CandidateProfileRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async preferences(userId: string, db: Queryable = this.pool): Promise<SearchPreferences> {
    const { rows } = await db.query<SearchPreferences>(
      `SELECT sector_id AS "sectorId", remote_work AS "remoteWork", responsibility_level_id AS "responsibilityLevelId", education_domain_id AS "educationDomainId",
         ARRAY(SELECT contract_type_id::text FROM candidate_contract_preferences c WHERE c.user_id = p.user_id ORDER BY 1) AS "contractTypeIds"
       FROM candidate_search_preferences p WHERE user_id = $1`,
      [userId],
    );
    return (
      rows[0] ?? {
        sectorId: null,
        remoteWork: null,
        contractTypeIds: [],
        responsibilityLevelId: null,
        educationDomainId: null,
      }
    );
  }

  async savePreferences(db: Queryable, userId: string, input: SearchPreferences): Promise<void> {
    await db.query(
      "INSERT INTO candidate_search_preferences(user_id, sector_id, remote_work, responsibility_level_id, education_domain_id) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET sector_id = EXCLUDED.sector_id, remote_work = EXCLUDED.remote_work, responsibility_level_id = EXCLUDED.responsibility_level_id, education_domain_id = EXCLUDED.education_domain_id",
      [
        userId,
        input.sectorId,
        input.remoteWork,
        input.responsibilityLevelId,
        input.educationDomainId,
      ],
    );
    await db.query("DELETE FROM candidate_contract_preferences WHERE user_id = $1", [userId]);
    await db.query(
      "INSERT INTO candidate_contract_preferences(user_id, contract_type_id) SELECT $1, id FROM unnest($2::uuid[]) id",
      [userId, input.contractTypeIds],
    );
  }

  async invalidPreferences(db: Queryable, input: SearchPreferences): Promise<boolean> {
    const { rows } = await db.query<{ invalid: boolean }>(
      `SELECT ($1::uuid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sectors WHERE id = $1 AND is_active))
         OR EXISTS(SELECT 1 FROM unnest($2::uuid[]) AS requested(id) WHERE NOT EXISTS(SELECT 1 FROM contract_types t WHERE t.id = requested.id AND t.is_active))
         OR ($3::uuid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM responsibility_levels WHERE id=$3 AND is_active))
         OR ($4::uuid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM education_domains WHERE id=$4 AND is_active)) AS invalid`,
      [input.sectorId, input.contractTypeIds, input.responsibilityLevelId, input.educationDomainId],
    );
    return rows[0]?.invalid ?? true;
  }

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

  async findByOwner(ownerUserId: string, db: Queryable = this.pool): Promise<ProfileRow | null> {
    const { rows } = await db.query<ProfileRow>(
      `SELECT p.user_id, p.first_name, p.last_name, p.headline,
         CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object(
           'id', c.id, 'code', c.code, 'labelFr', c.label_fr, 'labelAr', c.label_ar, 'regionId', c.region_id)
         END AS city,
         COALESCE((
           SELECT json_agg(json_build_object('id', r.id, 'code', r.code, 'labelFr', r.label_fr, 'labelAr', r.label_ar)
                           ORDER BY r.sort_order, r.label_fr, r.code)
           FROM candidate_mobility_regions m JOIN regions r ON r.id = m.region_id
           WHERE m.user_id = p.user_id), '[]'::json) AS mobility_regions,
         p.availability, to_char(p.available_from, 'YYYY-MM-DD') AS available_from,
         p.work_types, p.visibility, p.created_at, p.updated_at
       FROM candidate_profiles p LEFT JOIN cities c ON c.id = p.city_id
       WHERE p.user_id = $1`,
      [ownerUserId],
    );
    return rows[0] ?? null;
  }

  /** Ville existante, active, dans une région active. */
  async isActiveCity(db: Queryable, cityId: string): Promise<boolean> {
    const { rowCount } = await db.query(
      `SELECT 1 FROM cities c JOIN regions r ON r.id = c.region_id
       WHERE c.id = $1 AND c.is_active AND r.is_active`,
      [cityId],
    );
    return rowCount === 1;
  }

  /** Identifiants de région inconnus ou inactifs parmi ceux demandés. */
  async invalidRegionIds(db: Queryable, regionIds: string[]): Promise<string[]> {
    if (regionIds.length === 0) {
      return [];
    }
    const { rows } = await db.query<{ id: string }>(
      `SELECT requested.id FROM unnest($1::uuid[]) AS requested(id)
       WHERE NOT EXISTS (SELECT 1 FROM regions r WHERE r.id = requested.id AND r.is_active)`,
      [regionIds],
    );
    return rows.map((row) => row.id);
  }

  /** Crée ou remplace le profil de base du propriétaire ; la zone de mobilité est remplacée entièrement. */
  async upsert(db: Queryable, ownerUserId: string, input: ProfileInput): Promise<void> {
    await db.query(
      `INSERT INTO candidate_profiles
         (user_id, first_name, last_name, headline, city_id, availability, available_from, work_types, visibility)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id) DO UPDATE SET
         first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, headline = EXCLUDED.headline,
         city_id = EXCLUDED.city_id, availability = EXCLUDED.availability,
         available_from = EXCLUDED.available_from, work_types = EXCLUDED.work_types,
         visibility = EXCLUDED.visibility`,
      [
        ownerUserId,
        input.firstName,
        input.lastName,
        input.headline,
        input.cityId,
        input.availability,
        input.availableFrom,
        input.workTypes,
        input.visibility,
      ],
    );
    await db.query(
      `DELETE FROM candidate_mobility_regions WHERE user_id = $1 AND region_id <> ALL($2::uuid[])`,
      [ownerUserId, input.mobilityRegionIds],
    );
    await db.query(
      `INSERT INTO candidate_mobility_regions (user_id, region_id)
       SELECT $1, region_id FROM unnest($2::uuid[]) AS region_id
       ON CONFLICT (user_id, region_id) DO NOTHING`,
      [ownerUserId, input.mobilityRegionIds],
    );
  }
}
