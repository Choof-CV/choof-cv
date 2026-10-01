import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Lecture des référentiels sur une base PostgreSQL 18.6 JETABLE (Testcontainers).
// Toutes les lignes ci-dessous sont des données de TEST (codes `TEST_*`, langues `qaa`–`qtz` réservées
// à l'usage local par ISO 639) : elles ne sont jamais écrites dans `choofcv_dev`.

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

const ENDPOINTS = [
  "regions",
  "cities",
  "occupations",
  "skills",
  "languages",
  "education-levels",
  "contract-types",
  "sectors",
];

type Item = Record<string, unknown> & { code: string };

describe("référentiels /v1/referentials (API + PostgreSQL, Testcontainers)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  const tokens = { candidate: "", recruiter: "" };
  const ids: Record<string, string> = {};

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const get = (path: string, token = tokens.candidate) =>
    request(server()).get(`/v1/referentials/${path}`).set("Authorization", `Bearer ${token}`);
  const codes = async (path: string) =>
    ((await get(path).expect(200)).body.items as Item[]).map((item) => item.code);

  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER") => {
    await request(server())
      .post("/v1/auth/register")
      .send({
        role,
        identifier,
        password: "mot-de-passe-test",
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    const code = sender.sent.findLast((m) => m.to === identifier)?.code ?? "";
    const verified = await request(server())
      .post("/v1/auth/verify")
      .send({ identifier, code })
      .expect(200);
    return verified.body.session.token as string;
  };

  /** Insère une ligne de test et mémorise son identifiant sous son code. */
  const insert = async (table: string, values: Record<string, unknown>) => {
    const columns = Object.keys(values);
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    ids[String(values["code"])] = rows[0]?.id ?? "";
    return rows[0]?.id ?? "";
  };

  beforeAll(async () => {
    container = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(container),
    });
    db = await connect(container);
    app = await createTestApp({
      config: testConfig({
        database: {
          host: container.getHost(),
          port: container.getPort(),
          database: container.getDatabase(),
          user: container.getUsername(),
          password: container.getPassword(),
        },
      }),
      overrides: [{ token: VERIFICATION_SENDER, value: sender }],
    });
    tokens.candidate = await signUp("candidat.referentiels@example.com", "CANDIDATE");
    tokens.recruiter = await signUp("recruteur.referentiels@example.com", "RECRUITER");

    // Régions : ordre d'affichage volontairement inverse de l'ordre alphabétique ; une inactive.
    const north = await insert("regions", {
      code: "TEST_REGION_NORD",
      label_fr: "Région test Nord",
      label_ar: "جهة تجريبية شمال",
      sort_order: 2,
    });
    const south = await insert("regions", {
      code: "TEST_REGION_SUD",
      label_fr: "Région test Sud",
      label_ar: "جهة تجريبية جنوب",
      sort_order: 1,
    });
    const inactiveRegion = await insert("regions", {
      code: "TEST_REGION_INACTIVE",
      label_fr: "Région test inactive",
      label_ar: "جهة تجريبية معطلة",
      is_active: false,
    });

    // Villes : accents, variantes arabes (alif hamza, ta marbuta, alif maqsura, diacritiques), inactives.
    const city = (code: string, fr: string, ar: string, region: string, extra = {}) =>
      insert("cities", {
        code,
        label_fr: fr,
        label_ar: ar,
        region_id: region,
        latitude: 10.5,
        longitude: -20.25,
        ...extra,
      });
    await city("TEST_CITY_FES", "Fès Test", "فاس تجريبية", north);
    await city("TEST_CITY_ACADEMIE", "Éléphant Test", "أكاديمية الاختبار", north);
    await city("TEST_CITY_ECOLE", "École Test", "مَدْرَسَة الاختبار", south);
    await city("TEST_CITY_HOPITAL", "Hôpital Test", "مستشفى الاختبار", south);
    await city("TEST_CITY_INACTIVE", "Fès Inactive Test", "فاس معطلة", north, { is_active: false });
    await city("TEST_CITY_REGION_OFF", "Fès Région Off Test", "فاس خارج", inactiveRegion);
    // 60 villes supplémentaires pour vérifier la limite par défaut (50) et maximale (100).
    await sql().query(
      `INSERT INTO cities (code, label_fr, label_ar, region_id, latitude, longitude, sort_order)
       SELECT 'TEST_CITY_BULK_' || n, 'Ville test ' || lpad(n::text, 3, '0'), 'مدينة رقم ' || n, $1, 0, 0, 10
       FROM generate_series(1, 60) AS n`,
      [south],
    );

    // Métiers : deux familles (une inactive), métiers avec synonymes, métier inactif, métier d'une famille inactive.
    const family = await insert("occupations", {
      code: "TEST_FAMILY_NUM",
      label_fr: "Famille test numérique",
      label_ar: "عائلة تجريبية رقمية",
      kind: "FAMILY",
    });
    const familyOff = await insert("occupations", {
      code: "TEST_FAMILY_OFF",
      label_fr: "Famille test inactive",
      label_ar: "عائلة تجريبية معطلة",
      kind: "FAMILY",
      is_active: false,
    });
    const occupation = (code: string, fr: string, parent: string, extra = {}) =>
      insert("occupations", {
        code,
        label_fr: fr,
        label_ar: "مهنة تجريبية",
        kind: "OCCUPATION",
        parent_id: parent,
        parent_kind: "FAMILY",
        ...extra,
      });
    await occupation("TEST_OCC_DEV", "Développeur test", family, {
      synonyms_fr: ["Codeur test"],
      synonyms_ar: ["مبرمج"],
    });
    await occupation("TEST_OCC_INACTIVE", "Métier test inactif", family, { is_active: false });
    await occupation("TEST_OCC_ORPHAN", "Métier test famille inactive", familyOff);

    // Compétences : APPROVED, PENDING, REJECTED, APPROVED inactive.
    const skill = (code: string, fr: string, status: string, extra = {}) =>
      insert("skills", { code, label_fr: fr, label_ar: "مهارة تجريبية", status, ...extra });
    await skill("TEST_SKILL_OK", "Compétence test validée", "APPROVED", {
      synonyms_fr: ["Savoir-faire test"],
      synonyms_ar: ["برمجة"],
    });
    await skill("TEST_SKILL_PENDING", "Compétence test en attente", "PENDING");
    await skill("TEST_SKILL_REJECTED", "Compétence test refusée", "REJECTED");
    await skill("TEST_SKILL_OFF", "Compétence test inactive", "APPROVED", { is_active: false });

    await insert("languages", {
      code: "qaa",
      label_fr: "Langue test A",
      label_ar: "لغة تجريبية أ",
    });
    await insert("languages", {
      code: "qab",
      label_fr: "Langue test B",
      label_ar: "لغة تجريبية ب",
      is_active: false,
    });
    await insert("education_levels", {
      code: "TEST_EDU_2",
      label_fr: "Niveau test 2",
      label_ar: "مستوى تجريبي ٢",
      sort_order: 2,
    });
    await insert("education_levels", {
      code: "TEST_EDU_1",
      label_fr: "Niveau test 1",
      label_ar: "مستوى تجريبي ١",
      sort_order: 1,
    });
    await insert("contract_types", {
      code: "TEST_CONTRACT",
      label_fr: "Contrat test",
      label_ar: "عقد تجريبي",
    });
    await insert("sectors", { code: "TEST_SECTOR", label_fr: "Secteur test", label_ar: "قطاع" });
    await insert("sectors", {
      code: "TEST_SECTOR_OFF",
      label_fr: "Secteur inactif",
      label_ar: "قطاع",
      is_active: false,
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await container?.stop();
  });

  describe("sécurité", () => {
    it("toutes les routes exigent une session : 401 sans jeton, jeton inconnu ou révoqué", async () => {
      for (const path of ENDPOINTS) {
        const anonymous = await request(server()).get(`/v1/referentials/${path}`).expect(401);
        expect(anonymous.body.code, path).toBe("UNAUTHORIZED");
        await get(path, "x".repeat(43)).expect(401);
      }
    });

    it("CANDIDAT et RECRUTEUR : 200, cache privé de 5 min uniquement", async () => {
      for (const path of ENDPOINTS) {
        for (const token of [tokens.candidate, tokens.recruiter]) {
          const response = await get(path, token).expect(200);
          expect(response.headers["cache-control"], path).toBe("private, max-age=300");
          expect(Array.isArray(response.body.items), path).toBe(true);
        }
      }
    });

    it("OpenAPI : chaque route documente Bearer, 200 et 401 ; les routes filtrées documentent 400", async () => {
      const document = (await request(server()).get("/openapi.json").expect(200)).body as {
        paths: Record<string, { get: { responses: Record<string, unknown>; security?: unknown } }>;
      };
      for (const path of ENDPOINTS) {
        const operation = document.paths[`/v1/referentials/${path}`]?.get;
        expect(operation, path).toBeDefined();
        expect(Object.keys(operation?.responses ?? {}), path).toEqual(
          expect.arrayContaining(["200", "401"]),
        );
        expect(operation?.security, path).toEqual([{ bearer: [] }]);
      }
      for (const path of ["cities", "occupations", "skills"]) {
        expect(document.paths[`/v1/referentials/${path}`]?.get.responses, path).toHaveProperty(
          "400",
        );
      }
    });
  });

  describe("contenu et contrat", () => {
    it("régions : lignes actives, tri par ordre d'affichage puis libellé, champs du contrat", async () => {
      const response = await get("regions").expect(200);
      expect(response.body.items).toEqual([
        {
          id: ids["TEST_REGION_SUD"],
          code: "TEST_REGION_SUD",
          labelFr: "Région test Sud",
          labelAr: "جهة تجريبية جنوب",
          sortOrder: 1,
        },
        {
          id: ids["TEST_REGION_NORD"],
          code: "TEST_REGION_NORD",
          labelFr: "Région test Nord",
          labelAr: "جهة تجريبية شمال",
          sortOrder: 2,
        },
      ]);
    });

    it("villes : région renvoyée, coordonnées GPS jamais renvoyées, inactives et région inactive exclues", async () => {
      const items = (await get("cities?limit=100").expect(200)).body.items as Item[];
      const codesFound = items.map((item) => item.code);
      expect(codesFound).toContain("TEST_CITY_FES");
      expect(codesFound).not.toContain("TEST_CITY_INACTIVE");
      expect(codesFound).not.toContain("TEST_CITY_REGION_OFF");
      for (const item of items) {
        expect(Object.keys(item).sort()).toEqual([
          "code",
          "id",
          "labelAr",
          "labelFr",
          "regionId",
          "sortOrder",
        ]);
      }
      const fes = items.find((item) => item.code === "TEST_CITY_FES");
      expect(fes).toMatchObject({
        labelFr: "Fès Test",
        labelAr: "فاس تجريبية",
        regionId: ids["TEST_REGION_NORD"],
      });
    });

    it("villes : filtre regionId", async () => {
      const response = await get(`cities?regionId=${ids["TEST_REGION_NORD"] ?? ""}`).expect(200);
      expect((response.body.items as Item[]).map((item) => item.code).sort()).toEqual([
        "TEST_CITY_ACADEMIE",
        "TEST_CITY_FES",
      ]);
    });

    it("métiers : familles et métiers actifs, kind, parentId, famille inactive exclue avec ses métiers", async () => {
      // Même ordre d'affichage (0) : tri par libellé français (« Développeur… » avant « Famille… »).
      expect(await codes("occupations")).toEqual(["TEST_OCC_DEV", "TEST_FAMILY_NUM"]);
      const families = (await get("occupations?kind=FAMILY").expect(200)).body.items as Item[];
      expect(families).toEqual([
        {
          id: ids["TEST_FAMILY_NUM"],
          code: "TEST_FAMILY_NUM",
          labelFr: "Famille test numérique",
          labelAr: "عائلة تجريبية رقمية",
          sortOrder: 0,
          kind: "FAMILY",
          parentId: null,
        },
      ]);
      const children = (
        await get(`occupations?parentId=${ids["TEST_FAMILY_NUM"] ?? ""}`).expect(200)
      ).body.items as Item[];
      expect(children.map((item) => [item.code, item["kind"], item["parentId"]])).toEqual([
        ["TEST_OCC_DEV", "OCCUPATION", ids["TEST_FAMILY_NUM"]],
      ]);
      expect(await codes("occupations?kind=OCCUPATION")).toEqual(["TEST_OCC_DEV"]);
    });

    it("compétences : APPROVED et actives uniquement (ni PENDING, ni REJECTED, ni inactive)", async () => {
      expect(await codes("skills")).toEqual(["TEST_SKILL_OK"]);
    });

    it("langues, niveaux d'études (ordre de l'échelle), types de contrat : lignes actives", async () => {
      expect(await codes("languages")).toEqual(["qaa"]);
      expect(await codes("education-levels")).toEqual(["TEST_EDU_1", "TEST_EDU_2"]);
      expect(await codes("contract-types")).toEqual(["TEST_CONTRACT"]);
    });

    it("secteurs d'activité (Lot 4, fiche entreprise) : lignes actives", async () => {
      expect(await codes("sectors")).toEqual(["TEST_SECTOR"]);
    });

    it("limite : 50 par défaut, 1 et 100 acceptés", async () => {
      expect((await get("cities").expect(200)).body.items).toHaveLength(50);
      expect((await get("cities?limit=1").expect(200)).body.items).toHaveLength(1);
      expect((await get("cities?limit=100").expect(200)).body.items).toHaveLength(64);
    });
  });

  describe("recherche", () => {
    const search = async (path: string, term: string) =>
      codes(`${path}?q=${encodeURIComponent(term)}&limit=100`);

    it("français : insensible à la casse et aux accents (« fes » trouve « Fès »)", async () => {
      for (const term of ["fes", "FES", "Fès", "fès"]) {
        expect(await search("cities", term), term).toEqual(["TEST_CITY_FES"]);
      }
      expect(await search("cities", "elephant")).toEqual(["TEST_CITY_ACADEMIE"]);
      expect(await search("cities", "ecole")).toEqual(["TEST_CITY_ECOLE"]);
      expect(await search("cities", "hopital")).toEqual(["TEST_CITY_HOPITAL"]);
    });

    it("arabe : variantes d'alif, ta marbuta / ha, alif maqsura / ya, diacritiques", async () => {
      expect(await search("cities", "اكاديميه")).toEqual(["TEST_CITY_ACADEMIE"]);
      expect(await search("cities", "أكاديمية")).toEqual(["TEST_CITY_ACADEMIE"]);
      expect(await search("cities", "تجريبيه")).toEqual(["TEST_CITY_FES"]);
      expect(await search("cities", "مستشفي")).toEqual(["TEST_CITY_HOPITAL"]);
      expect(await search("cities", "مدرسة")).toEqual(["TEST_CITY_ECOLE"]);
      expect(await search("cities", "مَدْرَسَه")).toEqual(["TEST_CITY_ECOLE"]);
    });

    it("synonymes FR et AR (métiers, compétences)", async () => {
      expect(await search("occupations", "codeur")).toEqual(["TEST_OCC_DEV"]);
      expect(await search("occupations", "مبرمج")).toEqual(["TEST_OCC_DEV"]);
      expect(await search("skills", "savoir-faire")).toEqual(["TEST_SKILL_OK"]);
      expect(await search("skills", "برمجه")).toEqual(["TEST_SKILL_OK"]);
    });

    it("recherche combinée aux filtres et aux statuts (jamais de ligne exclue par la recherche)", async () => {
      expect(await search("skills", "compétence test")).toEqual(["TEST_SKILL_OK"]);
      expect(
        await codes(`cities?q=test&regionId=${ids["TEST_REGION_SUD"] ?? ""}&limit=100`),
      ).not.toContain("TEST_CITY_FES");
      expect(await search("cities", "inactive")).toEqual([]);
      expect(await search("cities", "%_")).toEqual([]);
    });
  });

  describe("paramètres invalides : 400 VALIDATION_FAILED", () => {
    it.each([
      "cities?q=a",
      "cities?q=%20%20",
      `cities?q=${"x".repeat(65)}`,
      "cities?limit=0",
      "cities?limit=101",
      "cities?limit=abc",
      "cities?regionId=pas-un-uuid",
      "occupations?kind=SECTOR",
      "occupations?parentId=123",
      "skills?limit=-1",
      "skills?q=ab&q=cd",
    ])("%s", async (path) => {
      const response = await get(path).expect(400);
      expect(response.body.code).toBe("VALIDATION_FAILED");
      expect(Array.isArray(response.body.errors)).toBe(true);
    });
  });
});
