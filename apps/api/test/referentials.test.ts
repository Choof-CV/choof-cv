import { describe, expect, it } from "vitest";
import {
  citiesQuerySchema,
  occupationsQuerySchema,
  skillsQuerySchema,
} from "../src/referentials/referentials.schemas.js";
import {
  ARABIC_BASE,
  ARABIC_VARIANTS,
  FRENCH_ACCENTED,
  FRENCH_PLAIN,
  normalizedSql,
} from "../src/referentials/search-normalization.js";

describe("normalisation de recherche (SQL, sans extension)", () => {
  it("tables de correspondance de même longueur (translate caractère pour caractère)", () => {
    expect([...FRENCH_ACCENTED]).toHaveLength([...FRENCH_PLAIN].length);
    expect([...ARABIC_VARIANTS]).toHaveLength([...ARABIC_BASE].length);
  });

  it("une seule expression, sans extension ni valeur utilisateur intégrée", () => {
    const sql = normalizedSql("$2::text");
    expect(sql).toContain("lower($2::text)");
    expect(sql).not.toMatch(/unaccent|similarity|pg_trgm/i);
  });
});

describe("paramètres de requête", () => {
  const uuid = "3f1c2b3a-1111-4222-8333-944455556666";

  it("valeurs par défaut : limit = 50, q et filtres absents", () => {
    expect(citiesQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(skillsQuerySchema.parse({ q: "  ab  " })).toEqual({ q: "ab", limit: 50 });
  });

  it("valeurs valides acceptées (chaînes d'URL converties)", () => {
    expect(citiesQuerySchema.parse({ regionId: uuid, limit: "100" })).toEqual({
      regionId: uuid,
      limit: 100,
    });
    expect(occupationsQuerySchema.parse({ kind: "FAMILY", parentId: uuid, limit: "1" })).toEqual({
      kind: "FAMILY",
      parentId: uuid,
      limit: 1,
    });
  });

  it("valeurs invalides refusées", () => {
    const invalid = [
      [citiesQuerySchema, { q: "a" }],
      [citiesQuerySchema, { q: "   " }],
      [citiesQuerySchema, { q: "x".repeat(65) }],
      [citiesQuerySchema, { q: ["ab", "cd"] }],
      [citiesQuerySchema, { limit: "0" }],
      [citiesQuerySchema, { limit: "101" }],
      [citiesQuerySchema, { limit: "abc" }],
      [citiesQuerySchema, { limit: "1.5" }],
      [citiesQuerySchema, { regionId: "pas-un-uuid" }],
      [occupationsQuerySchema, { kind: "SECTOR" }],
      [occupationsQuerySchema, { parentId: "123" }],
    ] as const;
    for (const [schema, query] of invalid) {
      expect(schema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
  });
});
