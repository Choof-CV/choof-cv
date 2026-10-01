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
import { proposalKeySql } from "../../src/candidate-profile/candidate-sections.repository.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Expériences, formations, compétences, langues (Lot 3.C) sur une base PostgreSQL 18.6 JETABLE.
// Référentiels et comptes : données de TEST uniquement (codes `TEST_*`, langues `qaa`–`qtz` réservées à
// l'usage local par l'ISO 639-2, domaine example.com), jamais écrites dans `choofcv_dev`.

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

interface Account {
  token: string;
  userId: string;
}

type Name = "alice" | "bob" | "carol" | "recruiter";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const FORGED_KEYS = ["candidateId", "userId", "ownerId", "profileOwnerId"];

describe("profil candidat : expériences, formations, compétences, langues (API + PostgreSQL)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const as = (who: Name) => {
    const auth = (test: request.Test) => test.set("Authorization", `Bearer ${accounts[who].token}`);
    return {
      get: (path: string) => auth(request(server()).get(`/v1/candidate/${path}`)),
      post: (path: string, body: object) =>
        auth(request(server()).post(`/v1/candidate/${path}`)).send(body),
      put: (path: string, body: object) =>
        auth(request(server()).put(`/v1/candidate/${path}`)).send(body),
      delete: (path: string) => auth(request(server()).delete(`/v1/candidate/${path}`)),
    };
  };

  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER"): Promise<Account> => {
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
    return {
      token: verified.body.session.token as string,
      userId: verified.body.user.id as string,
    };
  };

  const insert = async (table: string, values: Record<string, unknown>) => {
    const columns = Object.keys(values);
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    ref[String(values["code"])] = rows[0]?.id ?? "";
  };

  const experience = (extra: object = {}) => ({
    jobTitle: "Poste test",
    companyName: "Entreprise test",
    startMonth: "2020-01",
    endMonth: "2021-06",
    isCurrent: false,
    description: "Mission test 1\nMission test 2",
    ...extra,
  });
  const education = (extra: object = {}) => ({
    kind: "DEGREE",
    title: "Diplôme test",
    institution: "Établissement test",
    educationLevelId: ref["TEST_LEVEL_A"],
    startYear: 2015,
    endYear: 2018,
    ...extra,
  });
  const errorsOf = (response: request.Response) =>
    (response.body.errors as { path: string; code: string }[] | undefined) ?? [];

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
    accounts.alice = await signUp("alice.sections@example.com", "CANDIDATE");
    accounts.bob = await signUp("bob.sections@example.com", "CANDIDATE");
    accounts.carol = await signUp("carol.sections@example.com", "CANDIDATE");
    accounts.recruiter = await signUp("recruteur.sections@example.com", "RECRUITER");
    for (const who of ["alice", "bob"] as const) {
      await as(who)
        .put("profile", { firstName: who, lastName: "Test", visibility: "HIDDEN" })
        .expect(200);
    }

    await insert("education_levels", {
      code: "TEST_LEVEL_A",
      label_fr: "Niveau test A",
      label_ar: "مستوى تجريبي",
    });
    await insert("education_levels", {
      code: "TEST_LEVEL_OFF",
      label_fr: "Niveau test inactif",
      label_ar: "مستوى معطل",
      is_active: false,
    });
    const skill = (code: string, labelFr: string, status: string, extra = {}) =>
      insert("skills", { code, label_fr: labelFr, label_ar: "مهارة تجريبية", status, ...extra });
    await skill("TEST_SKILL_A", "Compétence test A", "APPROVED", {
      synonyms_fr: ["savoir-faire test"],
    });
    await skill("TEST_SKILL_B", "Compétence test B", "APPROVED");
    await skill("TEST_SKILL_PENDING", "Compétence test en attente", "PENDING");
    await skill("TEST_SKILL_REJECTED", "Compétence test refusée", "REJECTED");
    await skill("TEST_SKILL_OFF", "Compétence test inactive", "APPROVED", { is_active: false });
    await insert("languages", { code: "qaa", label_fr: "Langue test A", label_ar: "لغة أ" });
    await insert("languages", { code: "qab", label_fr: "Langue test B", label_ar: "لغة ب" });
    await insert("languages", {
      code: "qac",
      label_fr: "Langue test inactive",
      label_ar: "لغة معطلة",
      is_active: false,
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await container?.stop();
  });

  describe("authentification", () => {
    const routes: [string, string][] = [
      ["get", "experiences"],
      ["post", "experiences"],
      ["put", `experiences/${UNKNOWN}`],
      ["delete", `experiences/${UNKNOWN}`],
      ["get", "educations"],
      ["post", "educations"],
      ["put", `educations/${UNKNOWN}`],
      ["delete", `educations/${UNKNOWN}`],
      ["get", "skills"],
      ["post", "skills"],
      ["delete", `skills/${UNKNOWN}`],
      ["get", "languages"],
      ["post", "languages"],
      ["put", `languages/${UNKNOWN}`],
      ["delete", `languages/${UNKNOWN}`],
      ["get", "skill-proposals"],
      ["post", "skill-proposals"],
      ["delete", `skill-proposals/${UNKNOWN}`],
    ];

    it("sans session : 401 ; recruteur : 403 ; sur toutes les routes", async () => {
      for (const [method, path] of routes) {
        const anonymous = await (
          request(server()) as unknown as Record<string, (url: string) => request.Test>
        )[method]?.(`/v1/candidate/${path}`);
        expect(anonymous?.status, `${method} ${path}`).toBe(401);
        const recruiter = await (
          as("recruiter") as unknown as Record<string, (url: string, body: object) => request.Test>
        )[method]?.(path, {});
        expect(recruiter?.status, `${method} ${path}`).toBe(403);
        expect(recruiter?.body.code).toBe("FORBIDDEN");
      }
    });

    it("candidat : accès ; listes vides au départ, y compris sans profil de base", async () => {
      for (const who of ["alice", "carol"] as const) {
        for (const path of ["experiences", "educations", "skills", "languages"]) {
          expect((await as(who).get(path).expect(200)).body, `${who} ${path}`).toEqual({
            items: [],
          });
        }
      }
    });

    it("sans profil de base : ajout refusé (409 CONFLICT, profile.required), rien n'est écrit", async () => {
      const cases: [string, object][] = [
        ["experiences", experience()],
        ["educations", education()],
        ["skills", { skillId: ref["TEST_SKILL_A"] }],
        ["languages", { languageId: ref["qaa"], level: "BASIC" }],
        ["skill-proposals", { label: "Compétence libre test" }],
      ];
      for (const [path, body] of cases) {
        const response = await as("carol").post(path, body).expect(409);
        expect(response.body.code, path).toBe("CONFLICT");
        expect(errorsOf(response)).toEqual([{ path: "profile", code: "required" }]);
      }
      for (const table of ["experiences", "educations", "skills", "languages", "skill_proposals"]) {
        const { rows } = await sql().query<{ n: number }>(
          `SELECT count(*)::int AS n FROM candidate_${table} WHERE user_id = $1`,
          [accounts.carol.userId],
        );
        expect(rows[0]?.n, table).toBe(0);
      }
    });
  });

  describe("expériences professionnelles", () => {
    it("CRUD complet : ajout (201), lecture, remplacement (PUT), suppression (204)", async () => {
      const created = await as("alice").post("experiences", experience()).expect(201);
      const item = created.body.experience as Record<string, unknown>;
      expect(item).toMatchObject({
        jobTitle: "Poste test",
        companyName: "Entreprise test",
        startMonth: "2020-01",
        endMonth: "2021-06",
        isCurrent: false,
        description: "Mission test 1\nMission test 2",
      });
      expect(Object.keys(item)).not.toContain("userId");
      const id = String(item["id"]);
      expect((await as("alice").get("experiences").expect(200)).body.items).toEqual([item]);

      const replaced = await as("alice")
        .put(`experiences/${id}`, {
          jobTitle: "Poste test modifié",
          startMonth: "2023-02",
          isCurrent: true,
        })
        .expect(200);
      expect(replaced.body.experience).toMatchObject({
        id,
        jobTitle: "Poste test modifié",
        companyName: null,
        startMonth: "2023-02",
        endMonth: null,
        isCurrent: true,
        description: null,
      });

      await as("alice").delete(`experiences/${id}`).expect(204);
      expect((await as("alice").get("experiences").expect(200)).body.items).toEqual([]);
      await as("alice").delete(`experiences/${id}`).expect(404);
      await as("alice").put(`experiences/${id}`, experience()).expect(404);
    });

    it("ordre stable : actuelles d'abord, puis date de début décroissante", async () => {
      const add = async (jobTitle: string, extra: object) =>
        as("bob")
          .post("experiences", experience({ jobTitle, ...extra }))
          .expect(201);
      await add("Ancienne", { startMonth: "2015-01", endMonth: "2016-01" });
      await add("Récente", { startMonth: "2022-01", endMonth: "2023-01" });
      await add("Actuelle", { startMonth: "2019-05", endMonth: null, isCurrent: true });
      await add("Intermédiaire", { startMonth: "2018-01", endMonth: "2024-12" });
      const titles = (await as("bob").get("experiences").expect(200)).body.items.map(
        (e: { jobTitle: string }) => e.jobTitle,
      );
      expect(titles).toEqual(["Actuelle", "Récente", "Intermédiaire", "Ancienne"]);
    });

    it("validation : poste, bornes, dates, expérience actuelle (400, rien n'est écrit)", async () => {
      const cases: [object, string, string?][] = [
        [experience({ jobTitle: " " }), "jobTitle"],
        [experience({ jobTitle: undefined }), "jobTitle"],
        [experience({ companyName: "x".repeat(121) }), "companyName"],
        [experience({ description: "x".repeat(2001) }), "description"],
        [experience({ startMonth: "2020-13" }), "startMonth"],
        [experience({ endMonth: "2019-12" }), "endMonth", "custom"],
        [experience({ endMonth: null }), "endMonth", "custom"],
        [experience({ isCurrent: true }), "endMonth", "custom"],
      ];
      const before = (await as("alice").get("experiences").expect(200)).body.items.length;
      for (const [body, path, code] of cases) {
        const response = await as("alice").post("experiences", body).expect(400);
        expect(response.body.code).toBe("VALIDATION_FAILED");
        expect(
          errorsOf(response).map((e) => e.path),
          path,
        ).toContain(path);
        if (code !== undefined) {
          expect(errorsOf(response).find((e) => e.path === path)?.code).toBe(code);
        }
      }
      expect((await as("alice").get("experiences").expect(200)).body.items).toHaveLength(before);
      await as("alice").put("experiences/pas-un-uuid", experience()).expect(400);
      await as("alice").delete("experiences/pas-un-uuid").expect(400);
    });

    it("base : dates et expérience actuelle incohérentes refusées par PostgreSQL", async () => {
      const row = (values: string) =>
        sql().query(
          `INSERT INTO candidate_experiences (user_id, job_title, start_month, end_month, is_current)
           VALUES ($1, 'P', ${values})`,
          [accounts.alice.userId],
        );
      await expect(row("'2020-05-01', '2020-04-01', false")).rejects.toMatchObject({
        constraint: "candidate_experiences_dates_check",
      });
      await expect(row("'2020-05-01', '2020-06-01', true")).rejects.toMatchObject({
        constraint: "candidate_experiences_current_check",
      });
      await expect(row("'2020-05-15', NULL, true")).rejects.toMatchObject({
        constraint: "candidate_experiences_start_month_check",
      });
    });
  });

  describe("formations", () => {
    it("CRUD complet avec le référentiel des niveaux (libellés FR/AR)", async () => {
      const created = await as("alice").post("educations", education()).expect(201);
      const item = created.body.education as Record<string, unknown>;
      expect(item).toMatchObject({
        kind: "DEGREE",
        title: "Diplôme test",
        institution: "Établissement test",
        educationLevel: {
          id: ref["TEST_LEVEL_A"],
          code: "TEST_LEVEL_A",
          labelFr: "Niveau test A",
          labelAr: "مستوى تجريبي",
        },
        startYear: 2015,
        endYear: 2018,
      });
      const id = String(item["id"]);
      expect((await as("alice").get("educations").expect(200)).body.items).toEqual([item]);

      const replaced = await as("alice")
        .put(`educations/${id}`, { kind: "CERTIFICATION", title: "Certification test" })
        .expect(200);
      expect(replaced.body.education).toMatchObject({
        id,
        kind: "CERTIFICATION",
        title: "Certification test",
        institution: null,
        educationLevel: null,
        startYear: null,
        endYear: null,
      });
      await as("alice").delete(`educations/${id}`).expect(204);
      expect((await as("alice").get("educations").expect(200)).body.items).toEqual([]);
    });

    it("ordre stable : années de fin puis de début décroissantes, années inconnues en dernier", async () => {
      await as("bob")
        .post("educations", education({ title: "Sans année", startYear: null, endYear: null }))
        .expect(201);
      await as("bob")
        .post("educations", education({ title: "2010", startYear: 2008, endYear: 2010 }))
        .expect(201);
      await as("bob")
        .post("educations", education({ title: "2020", startYear: 2018, endYear: 2020 }))
        .expect(201);
      const titles = (await as("bob").get("educations").expect(200)).body.items.map(
        (e: { title: string }) => e.title,
      );
      expect(titles).toEqual(["2020", "2010", "Sans année"]);
    });

    it("validation : type, bornes, années, niveau inconnu ou inactif, niveau d'une certification", async () => {
      const cases: [object, string][] = [
        [education({ kind: "TRAINING" }), "kind"],
        [education({ title: "" }), "title"],
        [education({ institution: "x".repeat(151) }), "institution"],
        [education({ endYear: 2014 }), "endYear"],
        [education({ startYear: 1800 }), "startYear"],
        [education({ educationLevelId: "bac" }), "educationLevelId"],
        [education({ kind: "CERTIFICATION" }), "educationLevelId"],
        [education({ educationLevelId: UNKNOWN }), "educationLevelId"],
        [education({ educationLevelId: ref["TEST_LEVEL_OFF"] }), "educationLevelId"],
      ];
      for (const [body, path] of cases) {
        const response = await as("alice").post("educations", body).expect(400);
        expect(response.body.code).toBe("VALIDATION_FAILED");
        expect(
          errorsOf(response).map((e) => e.path),
          path,
        ).toContain(path);
      }
      const levelOff = await as("alice")
        .post("educations", education({ educationLevelId: ref["TEST_LEVEL_OFF"] }))
        .expect(400);
      expect(errorsOf(levelOff)).toEqual([
        { path: "educationLevelId", code: "unknown_or_inactive" },
      ]);
      expect((await as("alice").get("educations").expect(200)).body.items).toEqual([]);
    });
  });

  describe("compétences", () => {
    it("recherche (référentiel 3.A.2) : APPROVED et actives uniquement, normalisation et synonymes", async () => {
      const search = async (q: string) =>
        (
          await request(server())
            .get("/v1/referentials/skills")
            .query({ q })
            .set("Authorization", `Bearer ${accounts.alice.token}`)
            .expect(200)
        ).body.items.map((s: { code: string }) => s.code);
      expect(await search("competence test")).toEqual(["TEST_SKILL_A", "TEST_SKILL_B"]);
      expect(await search("SAVOIR-FAIRE")).toEqual(["TEST_SKILL_A"]);
    });

    it("sélection d'une compétence APPROVED (201), doublon refusé (409), suppression (204)", async () => {
      const added = await as("alice").post("skills", { skillId: ref["TEST_SKILL_B"] }).expect(201);
      expect(added.body.skill).toEqual({
        id: ref["TEST_SKILL_B"],
        code: "TEST_SKILL_B",
        labelFr: "Compétence test B",
        labelAr: "مهارة تجريبية",
      });
      await as("alice").post("skills", { skillId: ref["TEST_SKILL_A"] }).expect(201);
      const duplicate = await as("alice")
        .post("skills", { skillId: ref["TEST_SKILL_B"] })
        .expect(409);
      expect(duplicate.body.code).toBe("CONFLICT");
      expect(errorsOf(duplicate)).toEqual([{ path: "skillId", code: "already_added" }]);
      // Ordre d'ajout.
      expect(
        (await as("alice").get("skills").expect(200)).body.items.map(
          (s: { code: string }) => s.code,
        ),
      ).toEqual(["TEST_SKILL_B", "TEST_SKILL_A"]);

      await as("alice").delete(`skills/${ref["TEST_SKILL_B"]}`).expect(204);
      await as("alice").delete(`skills/${ref["TEST_SKILL_B"]}`).expect(404);
      expect(
        (await as("alice").get("skills").expect(200)).body.items.map(
          (s: { code: string }) => s.code,
        ),
      ).toEqual(["TEST_SKILL_A"]);
    });

    it("compétence PENDING, REJECTED, inactive ou inconnue : refusée (400), jamais ajoutée", async () => {
      for (const code of ["TEST_SKILL_PENDING", "TEST_SKILL_REJECTED", "TEST_SKILL_OFF"]) {
        const response = await as("bob").post("skills", { skillId: ref[code] }).expect(400);
        expect(errorsOf(response), code).toEqual([
          { path: "skillId", code: "unknown_or_inactive" },
        ]);
      }
      await as("bob").post("skills", { skillId: UNKNOWN }).expect(400);
      await as("bob").post("skills", { skillId: "html" }).expect(400);
      await as("bob").post("skills", { skillId: ref["TEST_SKILL_A"], label: "Libre" }).expect(400);
      expect((await as("bob").get("skills").expect(200)).body.items).toEqual([]);
    });
  });

  describe("langues", () => {
    it("déclaration (201), libellés FR/AR, doublon refusé (409), niveau modifié, suppression", async () => {
      const added = await as("alice")
        .post("languages", { languageId: ref["qaa"], level: "NATIVE" })
        .expect(201);
      expect(added.body.language).toMatchObject({
        language: { id: ref["qaa"], code: "qaa", labelFr: "Langue test A", labelAr: "لغة أ" },
        level: "NATIVE",
      });
      const duplicate = await as("alice")
        .post("languages", { languageId: ref["qaa"], level: "BASIC" })
        .expect(409);
      expect(errorsOf(duplicate)).toEqual([{ path: "languageId", code: "already_added" }]);

      const changed = await as("alice")
        .put(`languages/${ref["qaa"]}`, { level: "FLUENT" })
        .expect(200);
      expect(changed.body.language.level).toBe("FLUENT");
      await as("alice").post("languages", { languageId: ref["qab"], level: "BASIC" }).expect(201);
      expect(
        (await as("alice").get("languages").expect(200)).body.items.map(
          (l: { language: { code: string }; level: string }) => [l.language.code, l.level],
        ),
      ).toEqual([
        ["qaa", "FLUENT"],
        ["qab", "BASIC"],
      ]);
      await as("alice").delete(`languages/${ref["qab"]}`).expect(204);
      await as("alice").put(`languages/${ref["qab"]}`, { level: "NATIVE" }).expect(404);
    });

    it("langue inactive ou inconnue, niveau hors échelle : refusés (400)", async () => {
      const inactive = await as("bob")
        .post("languages", { languageId: ref["qac"], level: "BASIC" })
        .expect(400);
      expect(errorsOf(inactive)).toEqual([{ path: "languageId", code: "unknown_or_inactive" }]);
      await as("bob").post("languages", { languageId: UNKNOWN, level: "BASIC" }).expect(400);
      const level = await as("bob")
        .post("languages", { languageId: ref["qaa"], level: "C2" })
        .expect(400);
      expect(errorsOf(level).map((e) => e.path)).toEqual(["level"]);
      await as("bob").put(`languages/${ref["qaa"]}`, { level: "EXPERT" }).expect(400);
      expect((await as("bob").get("languages").expect(200)).body.items).toEqual([]);
    });
  });

  describe("propositions de compétences (ajout manuel contrôlé)", () => {
    const propose = (who: Name, label: string, extra: object = {}) =>
      as(who).post("skill-proposals", { label, ...extra });
    let aliceProposal = "";

    it("création PENDING (201) ; ni dans le catalogue ni dans les compétences du profil", async () => {
      const skillsBefore = (await as("alice").get("skills").expect(200)).body.items;
      const created = await propose("alice", "  Compétence   proposée  test ").expect(201);
      const proposal = created.body.proposal as Record<string, unknown>;
      expect(proposal).toMatchObject({ label: "Compétence proposée test", status: "PENDING" });
      expect(Object.keys(proposal).sort()).toEqual(
        ["createdAt", "id", "label", "status", "updatedAt"].sort(),
      );
      aliceProposal = String(proposal["id"]);
      expect((await as("alice").get("skill-proposals").expect(200)).body.items).toEqual([proposal]);

      // Catalogue officiel inchangé : la proposition n'y figure pas, même en recherche.
      const catalog = await request(server())
        .get("/v1/referentials/skills")
        .query({ q: "proposée" })
        .set("Authorization", `Bearer ${accounts.alice.token}`)
        .expect(200);
      expect(catalog.body.items).toEqual([]);
      const official = await sql().query("SELECT 1 FROM skills WHERE label_fr ILIKE '%proposée%'");
      expect(official.rowCount).toBe(0);
      // Compétences du profil inchangées ; la proposition n'est pas sélectionnable comme compétence.
      expect((await as("alice").get("skills").expect(200)).body.items).toEqual(skillsBefore);
      const asSkill = await as("alice").post("skills", { skillId: aliceProposal }).expect(400);
      expect(errorsOf(asSkill)).toEqual([{ path: "skillId", code: "unknown_or_inactive" }]);
      await expect(
        sql().query("INSERT INTO candidate_skills (user_id, skill_id) VALUES ($1, $2)", [
          accounts.alice.userId,
          aliceProposal,
        ]),
      ).rejects.toMatchObject({ code: "23503" });
    });

    it("doublons (même candidat) : texte, casse, espaces, accents, arabe → 409 already_proposed", async () => {
      for (const label of [
        "Compétence proposée test",
        "COMPÉTENCE PROPOSÉE TEST",
        "competence   proposee test",
        " Compétence proposée test ",
      ]) {
        const response = await propose("alice", label).expect(409);
        expect(response.body.code, label).toBe("CONFLICT");
        expect(errorsOf(response), label).toEqual([{ path: "label", code: "already_proposed" }]);
      }
      await propose("alice", "مهارة إضافية").expect(201);
      const arabic = await propose("alice", "مهاره اضافيه").expect(409);
      expect(errorsOf(arabic)).toEqual([{ path: "label", code: "already_proposed" }]);
      // Un autre candidat peut proposer le même texte.
      await propose("bob", "Compétence proposée test").expect(201);
      expect((await as("alice").get("skill-proposals").expect(200)).body.items).toHaveLength(2);
    });

    it("compétence déjà au catalogue (libellé ou synonyme, normalisés) → 409 in_catalog", async () => {
      for (const label of ["compétence test a", "COMPETENCE TEST B", "Savoir-Faire  Test"]) {
        const response = await propose("alice", label).expect(409);
        expect(errorsOf(response), label).toEqual([{ path: "label", code: "in_catalog" }]);
      }
    });

    it("validation : vide, trop long, trop court, caractère de contrôle, statut forgé → 400", async () => {
      const cases: [object, string][] = [
        [{ label: "" }, "label"],
        [{ label: "   " }, "label"],
        [{ label: "x".repeat(81) }, "label"],
        [{ label: "a" }, "label"],
        [{ label: "a\u0007b" }, "label"],
        [{ label: "a\nb" }, "label"],
        [{ label: "--" }, "label"],
        [{}, "label"],
        [{ label: "Statut forgé", status: "APPROVED" }, ""],
      ];
      for (const [body, path] of cases) {
        const response = await as("alice").post("skill-proposals", body).expect(400);
        expect(response.body.code).toBe("VALIDATION_FAILED");
        expect(
          errorsOf(response).map((e) => e.path),
          JSON.stringify(body),
        ).toContain(path);
      }
      expect((await as("alice").get("skill-proposals").expect(200)).body.items).toHaveLength(2);
    });

    it("propriété : A ne voit ni ne retire les propositions de B (404) ; identifiants forgés refusés ou ignorés", async () => {
      const bob = (await as("bob").get("skill-proposals").expect(200)).body.items as {
        id: string;
      }[];
      const bobProposal = bob[0]?.id ?? "";
      const aliceList = JSON.stringify((await as("alice").get("skill-proposals").expect(200)).body);
      expect(aliceList).not.toContain(bobProposal);
      const other = await as("alice").delete(`skill-proposals/${bobProposal}`).expect(404);
      const missing = await as("alice").delete(`skill-proposals/${UNKNOWN}`).expect(404);
      expect(other.body.code).toBe(missing.body.code);
      expect((await as("bob").get("skill-proposals").expect(200)).body.items).toHaveLength(1);

      for (const key of FORGED_KEYS) {
        const response = await propose("alice", `Forgée ${key}`, {
          [key]: accounts.bob.userId,
        }).expect(400);
        expect(errorsOf(response)).toContainEqual({ path: "", code: "unrecognized_keys" });
      }
      const created = await request(server())
        .post(
          `/v1/candidate/skill-proposals?candidateId=${accounts.bob.userId}&userId=${accounts.bob.userId}`,
        )
        .set("Authorization", `Bearer ${accounts.alice.token}`)
        .set("X-Candidate-Id", accounts.bob.userId)
        .set("X-User-Id", accounts.bob.userId)
        .send({ label: "Proposition forgée" })
        .expect(201);
      const { rows } = await sql().query<{ user_id: string }>(
        "SELECT user_id FROM candidate_skill_proposals WHERE id = $1",
        [created.body.proposal.id],
      );
      expect(rows).toEqual([{ user_id: accounts.alice.userId }]);
      await as("alice")
        .delete(`skill-proposals/${String(created.body.proposal.id)}`)
        .expect(204);
    });

    it("retrait : en attente ou refusée (204) ; acceptée non retirable (409) ; refusée ⇒ nouvelle proposition possible", async () => {
      // Statuts posés directement en base : la modération (lot Admin) n'existe pas encore.
      await sql().query("UPDATE candidate_skill_proposals SET status = 'APPROVED' WHERE id = $1", [
        aliceProposal,
      ]);
      const approved = await as("alice").delete(`skill-proposals/${aliceProposal}`).expect(409);
      expect(errorsOf(approved)).toEqual([{ path: "", code: "not_withdrawable" }]);
      // Acceptée : toujours un doublon, et toujours absente du catalogue et des compétences du profil.
      await propose("alice", "Compétence proposée test").expect(409);
      expect(
        (await sql().query("SELECT 1 FROM candidate_skills WHERE skill_id = $1", [aliceProposal]))
          .rowCount,
      ).toBe(0);

      await sql().query("UPDATE candidate_skill_proposals SET status = 'REJECTED' WHERE id = $1", [
        aliceProposal,
      ]);
      const again = await propose("alice", "Compétence proposée test").expect(201);
      expect(again.body.proposal.status).toBe("PENDING");
      await as("alice").delete(`skill-proposals/${aliceProposal}`).expect(204);
      await as("alice")
        .delete(`skill-proposals/${String(again.body.proposal.id)}`)
        .expect(204);
      await as("alice").delete(`skill-proposals/${aliceProposal}`).expect(404);
      expect(
        (await as("alice").get("skill-proposals").expect(200)).body.items.map(
          (p: { label: string }) => p.label,
        ),
      ).toEqual(["مهارة إضافية"]);
    });

    it("base : clé normalisée générée identique à la normalisation 3.A.2, statut contrôlé, propriétaire immuable", async () => {
      for (const label of ["Œuvre  Élégante", "الإنجليزيَّة", "Déjà-Vu  C++"]) {
        const { rows } = await sql().query<{ stored: string; expected: string }>(
          `WITH p AS (INSERT INTO candidate_skill_proposals (user_id, label) VALUES ($1, $2)
             RETURNING id, normalized_label)
           SELECT p.normalized_label AS stored, ${proposalKeySql("$2::text")} AS expected FROM p`,
          [accounts.bob.userId, label.replace(/\s+/gu, " ")],
        );
        expect(rows[0]?.stored, label).toBe(rows[0]?.expected);
      }
      const stored = await sql().query<{ normalized_label: string; status: string }>(
        "SELECT normalized_label, status FROM candidate_skill_proposals WHERE label = 'Œuvre Élégante'",
      );
      expect(stored.rows).toEqual([{ normalized_label: "oeuvre elegante", status: "PENDING" }]);
      await expect(
        sql().query(
          "INSERT INTO candidate_skill_proposals (user_id, label, status) VALUES ($1, 'Autre', 'VALIDATED')",
          [accounts.bob.userId],
        ),
      ).rejects.toMatchObject({ constraint: "candidate_skill_proposals_status_check" });
      await expect(
        sql().query(
          "INSERT INTO candidate_skill_proposals (user_id, label, normalized_label) VALUES ($1, 'Autre', 'x')",
          [accounts.bob.userId],
        ),
      ).rejects.toMatchObject({ code: "428C9" });
      await expect(
        sql().query("UPDATE candidate_skill_proposals SET user_id = $1 WHERE user_id = $2", [
          accounts.alice.userId,
          accounts.bob.userId,
        ]),
      ).rejects.toMatchObject({ code: "23514" });
      await expect(
        sql().query("INSERT INTO candidate_skill_proposals (user_id, label) VALUES ($1, 'Autre')", [
          accounts.recruiter.userId,
        ]),
      ).rejects.toMatchObject({ code: "23503" });
    });
  });

  describe("propriété (ownership 3.A.3)", () => {
    it("A ne lit, ne modifie ni ne supprime jamais les éléments de B (404 identique à l'absence)", async () => {
      const exp = (
        await as("bob")
          .post("experiences", experience({ jobTitle: "De Bob" }))
          .expect(201)
      ).body.experience.id as string;
      const edu = (
        await as("bob")
          .post("educations", education({ title: "De Bob" }))
          .expect(201)
      ).body.education.id as string;
      await as("bob").post("skills", { skillId: ref["TEST_SKILL_B"] }).expect(201);
      await as("bob").post("languages", { languageId: ref["qab"], level: "BASIC" }).expect(201);

      // Lecture : les listes d'Alice ne contiennent rien de Bob.
      const aliceItems = JSON.stringify([
        (await as("alice").get("experiences").expect(200)).body,
        (await as("alice").get("educations").expect(200)).body,
      ]);
      expect(aliceItems).not.toContain("De Bob");
      expect(aliceItems).not.toContain(exp);

      // Modification et suppression : même 404 qu'un élément inexistant.
      const other = await as("alice").put(`experiences/${exp}`, experience()).expect(404);
      const missing = await as("alice").put(`experiences/${UNKNOWN}`, experience()).expect(404);
      expect({ ...other.body, instance: undefined, requestId: undefined }).toEqual({
        ...missing.body,
        instance: undefined,
        requestId: undefined,
      });
      await as("alice").delete(`experiences/${exp}`).expect(404);
      await as("alice").put(`educations/${edu}`, education()).expect(404);
      await as("alice").delete(`educations/${edu}`).expect(404);
      // Alice n'a ni la compétence B ni la langue B : ce sont celles de Bob, intactes.
      await as("alice").delete(`skills/${ref["TEST_SKILL_B"]}`).expect(404);
      await as("alice").put(`languages/${ref["qab"]}`, { level: "NATIVE" }).expect(404);
      await as("alice").delete(`languages/${ref["qab"]}`).expect(404);

      const bob = await as("bob").get("experiences").expect(200);
      expect(bob.body.items.map((e: { id: string }) => e.id)).toContain(exp);
      const bobEdu = await as("bob").get("educations").expect(200);
      expect(bobEdu.body.items.find((e: { id: string }) => e.id === edu)?.title).toBe("De Bob");
      expect((await as("bob").get("skills").expect(200)).body.items).toHaveLength(1);
      expect((await as("bob").get("languages").expect(200)).body.items[0].level).toBe("BASIC");
    });

    it("identifiant de propriétaire dans le corps : refusé (400), rien n'est créé chez B", async () => {
      const bodies: [string, object][] = [
        ["experiences", experience()],
        ["educations", education()],
        ["skills", { skillId: ref["TEST_SKILL_A"] }],
        ["languages", { languageId: ref["qaa"], level: "BASIC" }],
      ];
      for (const [path, body] of bodies) {
        for (const key of FORGED_KEYS) {
          const response = await as("carol")
            .post(path, { ...body, [key]: accounts.bob.userId })
            .expect(400);
          expect(errorsOf(response), `${path} ${key}`).toContainEqual({
            path: "",
            code: "unrecognized_keys",
          });
        }
      }
    });

    it("identifiants forgés en paramètres, en-têtes et chemin : ignorés, l'élément appartient au compte de la session", async () => {
      const created = await request(server())
        .post(
          `/v1/candidate/experiences?candidateId=${accounts.bob.userId}&userId=${accounts.bob.userId}`,
        )
        .set("Authorization", `Bearer ${accounts.alice.token}`)
        .set("X-Candidate-Id", accounts.bob.userId)
        .set("X-User-Id", accounts.bob.userId)
        .send(experience({ jobTitle: "Forgée" }))
        .expect(201);
      const { rows } = await sql().query<{ user_id: string }>(
        "SELECT user_id FROM candidate_experiences WHERE id = $1",
        [created.body.experience.id],
      );
      expect(rows).toEqual([{ user_id: accounts.alice.userId }]);
      // Aucune route n'accepte un identifiant de candidat dans le chemin.
      await as("alice").get(`experiences/${accounts.bob.userId}`).expect(404);
      await as("alice").get(`${accounts.bob.userId}/experiences`).expect(404);
    });

    it("base : propriétaire immuable, profil candidat obligatoire, suppression en cascade avec le profil", async () => {
      const { rows } = await sql().query<{ id: string }>(
        "SELECT id FROM candidate_experiences WHERE user_id = $1 LIMIT 1",
        [accounts.bob.userId],
      );
      await expect(
        sql().query("UPDATE candidate_experiences SET user_id = $1 WHERE id = $2", [
          accounts.alice.userId,
          rows[0]?.id,
        ]),
      ).rejects.toMatchObject({ code: "23514" });
      for (const table of ["candidate_skills", "candidate_languages", "candidate_educations"]) {
        await expect(
          sql().query(`UPDATE ${table} SET user_id = $1 WHERE user_id = $2`, [
            accounts.alice.userId,
            accounts.bob.userId,
          ]),
          table,
        ).rejects.toMatchObject({ code: "23514" });
      }
      // Compte recruteur ou candidat sans profil : aucune ligne possible.
      await expect(
        sql().query("INSERT INTO candidate_skills (user_id, skill_id) VALUES ($1, $2)", [
          accounts.recruiter.userId,
          ref["TEST_SKILL_A"],
        ]),
      ).rejects.toMatchObject({ code: "23503" });
      // Référentiel utilisé : suppression physique impossible (ON DELETE RESTRICT : restrict_violation).
      await expect(
        sql().query("DELETE FROM skills WHERE id = $1", [ref["TEST_SKILL_B"]]),
      ).rejects.toMatchObject({ code: "23001" });

      // Profil supprimé (hors API) : tous ses éléments disparaissent avec lui.
      await sql().query("DELETE FROM candidate_profiles WHERE user_id = $1", [accounts.bob.userId]);
      for (const table of ["experiences", "educations", "skills", "languages", "skill_proposals"]) {
        const count = await sql().query<{ n: number }>(
          `SELECT count(*)::int AS n FROM candidate_${table} WHERE user_id = $1`,
          [accounts.bob.userId],
        );
        expect(count.rows[0]?.n, table).toBe(0);
      }
    });
  });

  describe("limites", () => {
    it("nombre maximal de langues atteint : 409 CONFLICT limit_reached", async () => {
      await as("carol")
        .put("profile", { firstName: "Carol", lastName: "Test", visibility: "HIDDEN" })
        .expect(200);
      const ids: string[] = [];
      for (let i = 0; i < 20; i += 1) {
        const code = `q${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(100 + (i % 20))}`;
        await insert("languages", { code, label_fr: `Langue ${code}`, label_ar: "لغة" });
        ids.push(ref[code] ?? "");
      }
      for (const id of ids) {
        await as("carol").post("languages", { languageId: id, level: "BASIC" }).expect(201);
      }
      const response = await as("carol")
        .post("languages", { languageId: ref["qaa"], level: "BASIC" })
        .expect(409);
      expect(errorsOf(response)).toEqual([{ path: "", code: "limit_reached" }]);
    });
  });

  describe("OpenAPI", () => {
    it("routes documentées : Bearer, 401, 403 ; création 201/400/409 ; modification et suppression 404", async () => {
      const document = (await request(server()).get("/openapi.json").expect(200)).body as {
        paths: Record<
          string,
          Record<string, { responses: Record<string, unknown>; security?: unknown }>
        >;
      };
      for (const section of [
        "experiences",
        "educations",
        "skills",
        "skill-proposals",
        "languages",
      ]) {
        const list = document.paths[`/v1/candidate/${section}`] ?? {};
        for (const method of ["get", "post"]) {
          expect(Object.keys(list[method]?.responses ?? {}), `${method} ${section}`).toEqual(
            expect.arrayContaining(["401", "403"]),
          );
          expect(list[method]?.security).toEqual([{ bearer: [] }]);
        }
        expect(Object.keys(list["post"]?.responses ?? {})).toEqual(
          expect.arrayContaining(["201", "400", "409"]),
        );
        const itemPath = Object.keys(document.paths).find((path) =>
          path.startsWith(`/v1/candidate/${section}/{`),
        );
        expect(itemPath, section).toBeDefined();
        expect(Object.keys(document.paths[itemPath ?? ""]?.["delete"]?.responses ?? {})).toEqual(
          expect.arrayContaining(["204", "401", "403", "404"]),
        );
      }
    });
  });
});
