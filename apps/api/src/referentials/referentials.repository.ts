import { Inject, Injectable } from "@nestjs/common";
import type pg from "pg";
import { DATABASE_POOL } from "../database/database.module.js";
import type { CityItem, OccupationItem, ReferentialItem } from "./referentials.schemas.js";
import { searchCondition } from "./search-normalization.js";

/** Référentiels simples (colonnes communes du LOT 08), lus en entier : quelques dizaines de lignes. */
const SIMPLE_TABLES = [
  "regions",
  "languages",
  "education_levels",
  "contract_types",
  "sectors",
  "responsibility_levels",
  "education_domains",
] as const;
export type SimpleReferential = (typeof SIMPLE_TABLES)[number];

const ITEM_COLUMNS = (alias: string) =>
  `${alias}.id, ${alias}.code, ${alias}.label_fr AS "labelFr", ${alias}.label_ar AS "labelAr", ${alias}.sort_order AS "sortOrder"`;

/** Tri déterministe : ordre d'affichage, libellé français, puis code (unique). */
const ORDER = (alias: string) =>
  `ORDER BY ${alias}.sort_order ASC, ${alias}.label_fr ASC, ${alias}.code ASC`;

/** Lecture seule des référentiels : lignes actives uniquement, requêtes paramétrées. */
@Injectable()
export class ReferentialsRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  async listSimple(table: SimpleReferential): Promise<ReferentialItem[]> {
    if (!SIMPLE_TABLES.includes(table)) {
      throw new Error(`Référentiel inconnu : ${table}`);
    }
    const { rows } = await this.pool.query<ReferentialItem>(
      `SELECT ${ITEM_COLUMNS("t")} FROM ${table} t WHERE t.is_active ${ORDER("t")}`,
    );
    return rows;
  }

  /** Villes actives d'une région active ; jamais de coordonnées dans la réponse. */
  async listCities(filters: { regionId?: string; q?: string; limit: number }): Promise<CityItem[]> {
    const params: unknown[] = [filters.limit];
    const conditions = ["c.is_active", "r.is_active"];
    if (filters.regionId !== undefined) {
      params.push(filters.regionId);
      conditions.push(`c.region_id = $${params.length}`);
    }
    if (filters.q !== undefined) {
      params.push(filters.q);
      conditions.push(searchCondition("c", `$${params.length}::text`, { synonyms: false }));
    }
    const { rows } = await this.pool.query<CityItem>(
      `SELECT ${ITEM_COLUMNS("c")}, c.region_id AS "regionId"
       FROM cities c JOIN regions r ON r.id = c.region_id
       WHERE ${conditions.join(" AND ")} ${ORDER("c")} LIMIT $1`,
      params,
    );
    return rows;
  }

  /** Familles et métiers actifs ; un métier n'est proposé que si sa famille est active. */
  async listOccupations(filters: {
    q?: string;
    kind?: "FAMILY" | "OCCUPATION";
    parentId?: string;
    limit: number;
  }): Promise<OccupationItem[]> {
    const params: unknown[] = [filters.limit];
    const conditions = ["o.is_active", "(o.parent_id IS NULL OR p.is_active)"];
    if (filters.kind !== undefined) {
      params.push(filters.kind);
      conditions.push(`o.kind = $${params.length}`);
    }
    if (filters.parentId !== undefined) {
      params.push(filters.parentId);
      conditions.push(`o.parent_id = $${params.length}`);
    }
    if (filters.q !== undefined) {
      params.push(filters.q);
      conditions.push(searchCondition("o", `$${params.length}::text`, { synonyms: true }));
    }
    const { rows } = await this.pool.query<OccupationItem>(
      `SELECT ${ITEM_COLUMNS("o")}, o.kind, o.parent_id AS "parentId"
       FROM occupations o LEFT JOIN occupations p ON p.id = o.parent_id
       WHERE ${conditions.join(" AND ")} ${ORDER("o")} LIMIT $1`,
      params,
    );
    return rows;
  }

  /** Compétences validées (APPROVED) et actives uniquement : ni PENDING, ni REJECTED. */
  async listSkills(filters: { q?: string; limit: number }): Promise<ReferentialItem[]> {
    const params: unknown[] = [filters.limit];
    const conditions = ["s.is_active", "s.status = 'APPROVED'"];
    if (filters.q !== undefined) {
      params.push(filters.q);
      conditions.push(searchCondition("s", `$${params.length}::text`, { synonyms: true }));
    }
    const { rows } = await this.pool.query<ReferentialItem>(
      `SELECT ${ITEM_COLUMNS("s")} FROM skills s
       WHERE ${conditions.join(" AND ")} ${ORDER("s")} LIMIT $1`,
      params,
    );
    return rows;
  }
}
