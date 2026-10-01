import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { SQLSTATE, connect, connectionConfig, expectViolation, startPostgres } from "./database.js";

// Contraintes des 8 référentiels du LOT 08 sur une base PostgreSQL 18.6 jetable.
// Les valeurs ci-dessous sont des valeurs de test, jamais persistées hors du conteneur.
const TABLES = [
  "regions",
  "cities",
  "languages",
  "contract_types",
  "education_levels",
  "sectors",
  "occupations",
  "skills",
] as const;
type Table = (typeof TABLES)[number];
type Row = Record<string, unknown> & { id: string; created_at: Date; updated_at: Date };

const LABEL_FR = "Libellé de test";
const LABEL_AR = "تسمية اختبار";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("référentiels LOT 08 : structure et contraintes (Testcontainers)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let client: pg.Client | undefined;
  let sequence = 0;

  const db = () => {
    if (!client) {
      throw new Error("base non démarrée");
    }
    return client;
  };

  /** Code unique au format de la table : ISO 639 (minuscules) pour les langues, sinon majuscules. */
  const uniqueCode = (table: Table) => {
    sequence += 1;
    if (table === "languages") {
      const letter = (n: number) => String.fromCharCode(97 + (n % 26));
      return (
        letter(Math.floor(sequence / 676)) + letter(Math.floor(sequence / 26)) + letter(sequence)
      );
    }
    return `TEST_${sequence}`;
  };

  const insertInto = async (table: Table, values: Record<string, unknown>): Promise<Row> => {
    const columns = Object.keys(values);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    const result = await db().query<Row>(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING *`,
      Object.values(values),
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error(`insertion dans ${table} sans ligne renvoyée`);
    }
    return row;
  };

  /** Colonnes propres à chaque table, en plus des colonnes communes. */
  const specificColumns = async (table: Table): Promise<Record<string, unknown>> => {
    switch (table) {
      case "cities":
        return { region_id: (await insert("regions")).id, latitude: 10.5, longitude: -20.25 };
      case "occupations":
        return { kind: "FAMILY" };
      case "skills":
        return { status: "APPROVED" };
      default:
        return {};
    }
  };

  /** Ligne valide minimale, modifiable par `overrides` (une valeur `undefined` retire la colonne). */
  const valuesFor = async (table: Table, overrides: Record<string, unknown> = {}) => {
    const values: Record<string, unknown> = {
      code: uniqueCode(table),
      label_fr: LABEL_FR,
      label_ar: LABEL_AR,
      ...(await specificColumns(table)),
      ...overrides,
    };
    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
  };

  const insert = async (table: Table, overrides: Record<string, unknown> = {}) =>
    insertInto(table, await valuesFor(table, overrides));

  /** Même insertion, utilisée pour les cas qui doivent être refusés. */
  const attempt = insert;

  /** Garantit un horodatage de transaction postérieur, même à la milliseconde près côté JavaScript. */
  const pause = () => db().query("SELECT pg_sleep(0.01)");

  beforeAll(async () => {
    container = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(container),
    });
    client = await connect(container);
  });

  afterAll(async () => {
    await client?.end();
    await container?.stop();
  });

  describe("colonnes communes", () => {
    it("les 8 tables ont id, code, label_fr, label_ar, is_active, sort_order, created_at, updated_at", async () => {
      const result = await db().query<{
        table_name: string;
        column_name: string;
        data_type: string;
        is_nullable: string;
        column_default: string | null;
      }>(
        `SELECT table_name, column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = ANY($1)
           AND column_name IN ('id', 'code', 'label_fr', 'label_ar', 'is_active', 'sort_order', 'created_at', 'updated_at')
         ORDER BY table_name, column_name`,
        [[...TABLES]],
      );
      const expected = {
        code: { data_type: "text", is_nullable: "NO", column_default: null },
        created_at: {
          data_type: "timestamp with time zone",
          is_nullable: "NO",
          column_default: "now()",
        },
        id: { data_type: "uuid", is_nullable: "NO", column_default: "gen_random_uuid()" },
        is_active: { data_type: "boolean", is_nullable: "NO", column_default: "true" },
        label_ar: { data_type: "text", is_nullable: "NO", column_default: null },
        label_fr: { data_type: "text", is_nullable: "NO", column_default: null },
        sort_order: { data_type: "integer", is_nullable: "NO", column_default: "0" },
        updated_at: {
          data_type: "timestamp with time zone",
          is_nullable: "NO",
          column_default: "now()",
        },
      };
      expect(result.rows).toHaveLength(TABLES.length * Object.keys(expected).length);
      for (const row of result.rows) {
        const { table_name, column_name, ...definition } = row;
        expect(definition, `${table_name}.${column_name}`).toEqual(
          expected[column_name as keyof typeof expected],
        );
      }
    });

    it("toutes les clés étrangères sont ON DELETE RESTRICT", async () => {
      const result = await db().query<{ conname: string; confdeltype: string }>(
        "SELECT conname, confdeltype FROM pg_constraint WHERE contype = 'f' AND conrelid::regclass::text = ANY($1) ORDER BY 1",
        [[...TABLES]],
      );
      expect(result.rows).toEqual([
        { conname: "cities_region_id_fkey", confdeltype: "r" },
        { conname: "occupations_parent_fkey", confdeltype: "r" },
      ]);
    });

    it("index des clés étrangères présents", async () => {
      const result = await db().query<{ indexname: string }>(
        "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = ANY($1) AND indexname LIKE '%\\_idx' ORDER BY 1",
        [[...TABLES]],
      );
      expect(result.rows.map((row) => row.indexname)).toEqual([
        "cities_region_id_idx",
        "occupations_parent_id_idx",
      ]);
    });
  });

  describe.each(TABLES)("%s", (table) => {
    it("insertion minimale : UUID v4 généré, horodatages, is_active = true, sort_order = 0", async () => {
      const row = await insert(table);
      expect(row.id).toMatch(UUID_V4);
      expect(row.created_at).toBeInstanceOf(Date);
      expect(row.updated_at).toEqual(row.created_at);
      expect(row.is_active).toBe(true);
      expect(row.sort_order).toBe(0);
    });

    it("PK : un identifiant déjà utilisé est refusé", async () => {
      const row = await insert(table);
      await expectViolation(attempt(table, { id: row.id }), SQLSTATE.unique, `${table}_pkey`);
    });

    it("code : obligatoire, unique et au format contrôlé", async () => {
      const row = await insert(table);
      await expectViolation(
        attempt(table, { code: row["code"] }),
        SQLSTATE.unique,
        `${table}_code_key`,
      );
      await expectViolation(attempt(table, { code: null }), SQLSTATE.notNull);
      const invalid =
        table === "languages"
          ? ["", "FR", "f", "fran", "fr-", " fr"]
          : ["", "test", "TEST 1", "TEST__1", "-TEST", "É"];
      for (const code of invalid) {
        await expectViolation(attempt(table, { code }), SQLSTATE.check, `${table}_code_check`);
      }
    });

    it("label_fr et label_ar : obligatoires, non vides, non blancs, 200 caractères au plus", async () => {
      for (const column of ["label_fr", "label_ar"]) {
        await expectViolation(attempt(table, { [column]: null }), SQLSTATE.notNull);
        for (const value of ["", "   ", "\t\n", "x".repeat(201)]) {
          await expectViolation(
            attempt(table, { [column]: value }),
            SQLSTATE.check,
            `${table}_${column}_check`,
          );
        }
      }
      const row = await insert(table, {
        label_fr: "Ç'est « accentué »",
        label_ar: "الدار البيضاء",
      });
      expect(row["label_fr"]).toBe("Ç'est « accentué »");
      expect(row["label_ar"]).toBe("الدار البيضاء");
    });

    it("sort_order : entier positif ou nul", async () => {
      await expectViolation(
        attempt(table, { sort_order: -1 }),
        SQLSTATE.check,
        `${table}_sort_order_check`,
      );
      expect((await insert(table, { sort_order: 7 }))["sort_order"]).toBe(7);
    });

    it("horodatages : updated_at suit les modifications, created_at est immuable", async () => {
      const row = await insert(table);
      await pause();
      const changed = await db().query<Row>(
        `UPDATE ${table} SET label_fr = 'Libellé modifié', created_at = '2000-01-01T00:00:00Z' WHERE id = $1 RETURNING *`,
        [row.id],
      );
      expect(changed.rows[0]?.created_at).toEqual(row.created_at);
      expect(changed.rows[0]?.updated_at.getTime()).toBeGreaterThan(row.updated_at.getTime());

      // Mise à jour sans changement réel, ou tentative de fixer updated_at : aucun effet sur updated_at.
      const updatedAt = changed.rows[0]?.updated_at;
      const noop = await db().query<Row>(
        `UPDATE ${table} SET label_fr = label_fr, updated_at = '2100-01-01T00:00:00Z' WHERE id = $1 RETURNING *`,
        [row.id],
      );
      expect(noop.rows[0]?.updated_at).toEqual(updatedAt);
    });

    it("suppression logique : is_active = false conserve la ligne", async () => {
      const row = await insert(table);
      await pause();
      await db().query(`UPDATE ${table} SET is_active = false WHERE id = $1`, [row.id]);
      const kept = await db().query<Row>(`SELECT * FROM ${table} WHERE id = $1`, [row.id]);
      expect(kept.rows).toHaveLength(1);
      expect(kept.rows[0]?.["is_active"]).toBe(false);
      expect(kept.rows[0]?.updated_at.getTime()).toBeGreaterThan(row.updated_at.getTime());
      await expectViolation(
        db().query(`UPDATE ${table} SET is_active = NULL WHERE id = $1`, [row.id]),
        SQLSTATE.notNull,
      );
    });
  });

  describe("cities : région et coordonnées", () => {
    it("région obligatoire et existante", async () => {
      await expectViolation(attempt("cities", { region_id: null }), SQLSTATE.notNull);
      await expectViolation(
        attempt("cities", { region_id: "00000000-0000-4000-8000-000000000000" }),
        SQLSTATE.foreignKey,
        "cities_region_id_fkey",
      );
    });

    it("une région référencée ne peut pas être supprimée (RESTRICT), mais peut être désactivée", async () => {
      const city = await insert("cities");
      await expectViolation(
        db().query("DELETE FROM regions WHERE id = $1", [city["region_id"]]),
        SQLSTATE.restrict,
        "cities_region_id_fkey",
      );
      await db().query("UPDATE regions SET is_active = false WHERE id = $1", [city["region_id"]]);
      const region = await db().query("SELECT is_active FROM regions WHERE id = $1", [
        city["region_id"],
      ]);
      expect(region.rows).toEqual([{ is_active: false }]);
    });

    it("une région non référencée peut être supprimée physiquement (F.3)", async () => {
      const region = await insert("regions");
      const result = await db().query("DELETE FROM regions WHERE id = $1", [region.id]);
      expect(result.rowCount).toBe(1);
    });

    it("coordonnées obligatoires, bornes incluses, NaN et infinis refusés", async () => {
      await expectViolation(attempt("cities", { latitude: null }), SQLSTATE.notNull);
      await expectViolation(attempt("cities", { longitude: null }), SQLSTATE.notNull);
      for (const latitude of [90.000001, -90.5, "NaN", "Infinity", "-Infinity"]) {
        await expectViolation(
          attempt("cities", { latitude }),
          SQLSTATE.check,
          "cities_latitude_check",
        );
      }
      for (const longitude of [180.5, -180.000001, "NaN"]) {
        await expectViolation(
          attempt("cities", { longitude }),
          SQLSTATE.check,
          "cities_longitude_check",
        );
      }
      const edge = await insert("cities", { latitude: -90, longitude: 180 });
      expect([edge["latitude"], edge["longitude"]]).toEqual([-90, 180]);
    });
  });

  describe("languages : code ISO 639", () => {
    it("accepte un code à 2 lettres (639-1) ou à 3 lettres (639-2/3) en minuscules", async () => {
      for (const code of ["zz", "zzz"]) {
        expect((await insert("languages", { code }))["code"]).toBe(code);
      }
    });
  });

  describe("skills : statut et synonymes", () => {
    it("statut obligatoire parmi APPROVED, PENDING, REJECTED", async () => {
      await expectViolation(attempt("skills", { status: null }), SQLSTATE.notNull);
      await expectViolation(
        attempt("skills", { status: "VALIDATED" }),
        SQLSTATE.check,
        "skills_status_check",
      );
      await expectViolation(
        attempt("skills", { status: "approved" }),
        SQLSTATE.check,
        "skills_status_check",
      );
      for (const status of ["APPROVED", "PENDING", "REJECTED"]) {
        expect((await insert("skills", { status }))["status"]).toBe(status);
      }
    });

    it("synonymes FR/AR : tableau vide par défaut, valeurs conservées", async () => {
      const empty = await insert("skills");
      expect([empty["synonyms_fr"], empty["synonyms_ar"]]).toEqual([[], []]);
      const row = await insert("skills", {
        synonyms_fr: ["Synonyme un", "Synonyme deux"],
        synonyms_ar: ["مرادف"],
      });
      expect([row["synonyms_fr"], row["synonyms_ar"]]).toEqual([
        ["Synonyme un", "Synonyme deux"],
        ["مرادف"],
      ]);
    });

    it("synonymes refusés : NULL, élément vide, blanc, NULL, doublon, trop long, tableau à 2 dimensions", async () => {
      await expectViolation(attempt("skills", { synonyms_fr: null }), SQLSTATE.notNull);
      for (const column of ["synonyms_fr", "synonyms_ar"]) {
        for (const value of [[""], ["  "], [null], ["a", "a"], ["x".repeat(201)], [["a"], ["b"]]]) {
          await expectViolation(
            attempt("skills", { [column]: value }),
            SQLSTATE.check,
            `skills_${column}_check`,
          );
        }
      }
    });
  });

  describe("occupations : hiérarchie famille → métier et synonymes", () => {
    const family = () => insert("occupations", { kind: "FAMILY" });
    const occupationUnder = async (parentId: string) =>
      insert("occupations", { kind: "OCCUPATION", parent_id: parentId, parent_kind: "FAMILY" });

    it("un métier est rattaché à une famille", async () => {
      const parent = await family();
      const child = await occupationUnder(parent.id);
      expect([child["kind"], child["parent_id"]]).toEqual(["OCCUPATION", parent.id]);
    });

    it("kind contrôlé : famille sans parent, métier avec parent de type famille", async () => {
      const parent = await family();
      const invalid = [
        { kind: "GROUP" },
        { kind: "FAMILY", parent_id: parent.id, parent_kind: "FAMILY" },
        { kind: "OCCUPATION" },
        { kind: "OCCUPATION", parent_id: parent.id },
        { kind: "OCCUPATION", parent_id: parent.id, parent_kind: "OCCUPATION" },
      ];
      for (const overrides of invalid) {
        await expectViolation(
          attempt("occupations", overrides),
          SQLSTATE.check,
          "occupations_kind_check",
        );
      }
      await expectViolation(attempt("occupations", { kind: null }), SQLSTATE.notNull);
    });

    it("deux niveaux au plus : un métier ne peut pas être le parent d'un métier", async () => {
      const child = await occupationUnder((await family()).id);
      await expectViolation(
        occupationUnder(child.id),
        SQLSTATE.foreignKey,
        "occupations_parent_fkey",
      );
    });

    it("famille inexistante refusée", async () => {
      await expectViolation(
        occupationUnder("00000000-0000-4000-8000-000000000000"),
        SQLSTATE.foreignKey,
        "occupations_parent_fkey",
      );
    });

    it("une famille avec des métiers ne peut être ni supprimée (RESTRICT) ni transformée en métier", async () => {
      const parent = await family();
      await occupationUnder(parent.id);
      const other = await family();
      await expectViolation(
        db().query("DELETE FROM occupations WHERE id = $1", [parent.id]),
        SQLSTATE.restrict,
        "occupations_parent_fkey",
      );
      await expectViolation(
        db().query(
          "UPDATE occupations SET kind = 'OCCUPATION', parent_id = $2, parent_kind = 'FAMILY' WHERE id = $1",
          [parent.id, other.id],
        ),
        SQLSTATE.foreignKey,
        "occupations_parent_fkey",
      );
    });

    it("synonymes FR/AR contrôlés comme pour les compétences", async () => {
      const row = await insert("occupations", {
        synonyms_fr: ["Intitulé voisin"],
        synonyms_ar: ["مسمى"],
      });
      expect([row["synonyms_fr"], row["synonyms_ar"]]).toEqual([["Intitulé voisin"], ["مسمى"]]);
      await expectViolation(
        attempt("occupations", { synonyms_ar: ["مسمى", "مسمى"] }),
        SQLSTATE.check,
        "occupations_synonyms_ar_check",
      );
    });
  });
});
