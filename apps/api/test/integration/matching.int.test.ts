import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { hashPassword } from "../../src/auth/credentials.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { encodeCursor } from "../../src/candidate-jobs/pagination.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { TalentDigests } from "../../src/matching/talent-digest.service.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Matching MVP (Lot 8, CDC §8) : API + PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES.
// Comptes, entreprises, profils, référentiels et fichiers : données de TEST uniquement (TEST_*, example.com).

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
type Candidate = "alice" | "bob" | "carol" | "dora" | "eve" | "dan";
type Recruiter = "recruiterA" | "recruiterB" | "recruiterC";
type Staff = "admin" | "moderator";
type Name = Candidate | Recruiter | Staff;
type Method = "get" | "post" | "put" | "delete";
type Json = Record<string, unknown>;
interface Match {
  score: number;
  components: { criterion: string; weight: number; points: number; status: string; code: string }[];
  reasons: { kind: string; criterion: string; code: string }[];
  weightsVersion: number;
  engineVersion: number;
}
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const PASSWORD = "mot-de-passe-test";
const START = "2027-03-01";

describe("matching (API + PostgreSQL + S3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const video = {} as Record<Candidate, string>;
  const jobs: Record<string, string> = {};
  const companies = {} as Record<Recruiter, string>;

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const as = (who: Name, method: Method, path: string) =>
    request(server())[method](`/v1/${path}`).set("Authorization", `Bearer ${accounts[who].token}`);
  const call = async (
    who: Name,
    method: Method,
    path: string,
    status: number,
    body?: Json,
  ): Promise<Json> => {
    const test = as(who, method, path);
    const response = await (body === undefined ? test : test.send(body)).expect(status);
    return response.body as Json;
  };

  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER"): Promise<Account> => {
    await request(server())
      .post("/v1/auth/register")
      .send({
        role,
        identifier,
        password: PASSWORD,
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
  const staff = async (who: Staff, role: "ADMIN" | "MODERATOR"): Promise<Account> => {
    const identifier = `${who}.matching@example.com`;
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at) VALUES ($1, $2, $3, 'ACTIVE', now())
       RETURNING id`,
      [role, identifier, await hashPassword(PASSWORD)],
    );
    const response = await request(server())
      .post("/v1/auth/login")
      .send({ identifier, password: PASSWORD })
      .expect(200);
    return { token: response.body.session.token as string, userId: rows[0]?.id ?? "" };
  };
  const insert = async (table: string, values: Record<string, unknown>) => {
    const columns = Object.keys(values);
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    ref[String(values["code"])] = rows[0]?.id ?? "";
  };
  const profile = (who: Candidate, fields: Json) =>
    call(who, "put", "candidate/profile", 200, {
      firstName: who,
      lastName: "Test",
      visibility: "VISIBLE",
      ...fields,
    });
  const publishVideo = async (who: Candidate, occupation: string, skills: string[]) => {
    const created = await as(who, "post", "candidate/video-cvs")
      .attach("video", mp4(), { filename: "video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "miniature.jpg", contentType: "image/jpeg" })
      .expect(201);
    video[who] = created.body.videoCv.id as string;
    await app?.get(CandidateVideoService).processPending(0);
    await call(who, "put", `candidate/video-cvs/${video[who]}/metadata`, 200, {
      title: `Vidéo ${who}`,
      occupationId: ref[occupation],
      skillIds: skills.map((code) => ref[code]),
    });
    await call(who, "post", `candidate/video-cvs/${video[who]}/publish`, 200);
  };
  const offer = async (key: string, who: Recruiter, fields: Json, publish = true) => {
    const created = await call(who, "post", "recruiter/jobs", 201, {
      title: `Offre ${key}`,
      description: "Description.",
      occupationId: ref["TEST_DEV"],
      cityId: ref["TEST_CASA"],
      contractTypeId: ref["TEST_CDI"],
      ...fields,
    });
    jobs[key] = (created["job"] as { id: string }).id;
    if (publish) await call(who, "post", `recruiter/jobs/${jobs[key]}/publish`, 200);
  };
  const recommendations = async (who: Candidate, query = "") =>
    (await call(who, "get", `candidate/recommendations${query}`, 200)) as {
      items: { job: { id: string }; match: Match }[];
      nextCursor: string | null;
    };
  const scoresOf = async (who: Candidate) =>
    Object.fromEntries(
      (await recommendations(who, "?minScore=0")).items.map((item) => [
        item.job.id,
        item.match.score,
      ]),
    );
  const relevance = async (who: Recruiter, job: string, query = "") =>
    (await call(who, "get", `recruiter/jobs/${jobs[job]}/candidates${query}`, 200)) as {
      items: { candidate: { id: string }; match: Match }[];
      nextCursor: string | null;
    };
  const weights = (values: number[], reason = "Essai de pondération.") => ({
    skills: values[0],
    occupation: values[1],
    location: values[2],
    experience: values[3],
    availability: values[4],
    languagesEducation: values[5],
    reason,
  });

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    db = await connect(postgres);
    const storage = new S3MediaStorage(s3.config);
    app = await createTestApp({
      config: testConfig({
        database: {
          host: postgres.getHost(),
          port: postgres.getPort(),
          database: postgres.getDatabase(),
          user: postgres.getUsername(),
          password: postgres.getPassword(),
        },
        media: s3.config,
      }),
      overrides: [
        { token: VERIFICATION_SENDER, value: sender },
        { token: MEDIA_STORAGE, value: storage },
        { token: VIDEO_PROCESSOR, value: new VerificationVideoProcessor(storage) },
      ],
    });
    for (const who of ["alice", "bob", "carol", "dora", "eve", "dan"] as const) {
      accounts[who] = await signUp(`${who}.matching-it@example.com`, "CANDIDATE");
    }
    for (const who of ["recruiterA", "recruiterB", "recruiterC"] as const) {
      accounts[who] = await signUp(`${who.toLowerCase()}.matching-it@example.com`, "RECRUITER");
    }
    accounts.admin = await staff("admin", "ADMIN");
    accounts.moderator = await staff("moderator", "MODERATOR");

    // Référentiels de TEST : villes réelles (coordonnées) pour la distance.
    await insert("regions", { code: "TEST_R_CASA", label_fr: "Région Casa", label_ar: "جهة" });
    await insert("regions", { code: "TEST_R_MKCH", label_fr: "Région Marrakech", label_ar: "جهة" });
    for (const [code, region, latitude, longitude] of [
      ["TEST_CASA", "TEST_R_CASA", 33.5731, -7.5898],
      ["TEST_MOHA", "TEST_R_CASA", 33.6866, -7.383],
      ["TEST_MKCH", "TEST_R_MKCH", 31.6295, -7.9811],
    ] as const) {
      await insert("cities", {
        code,
        label_fr: code,
        label_ar: "مدينة",
        region_id: ref[region],
        latitude,
        longitude,
      });
    }
    await insert("sectors", { code: "TEST_SECTOR", label_fr: "Secteur test", label_ar: "قطاع" });
    await insert("contract_types", { code: "TEST_CDI", label_fr: "CDI test", label_ar: "عقد" });
    for (const family of ["TEST_FAM_IT", "TEST_FAM_FOOD"]) {
      await insert("occupations", {
        code: family,
        label_fr: family,
        label_ar: "عائلة",
        kind: "FAMILY",
      });
    }
    for (const [code, family] of [
      ["TEST_DEV", "TEST_FAM_IT"],
      ["TEST_DATA", "TEST_FAM_IT"],
      ["TEST_COOK", "TEST_FAM_FOOD"],
    ] as const) {
      await insert("occupations", {
        code,
        label_fr: code,
        label_ar: "مهنة",
        kind: "OCCUPATION",
        parent_id: ref[family],
        parent_kind: "FAMILY",
      });
    }
    for (const code of ["TEST_S1", "TEST_S2", "TEST_S3"]) {
      await insert("skills", { code, label_fr: code, label_ar: "مهارة", status: "APPROVED" });
    }
    await insert("languages", { code: "fr", label_fr: "Français", label_ar: "الفرنسية" });
    for (const [code, sort] of [
      ["TEST_BAC", 1],
      ["TEST_BAC3", 3],
      ["TEST_BAC5", 5],
    ] as const) {
      await insert("education_levels", {
        code,
        label_fr: code,
        label_ar: "مستوى",
        sort_order: sort,
      });
    }

    // Entreprises A et B (recruiterC n'en a pas).
    for (const who of ["recruiterA", "recruiterB"] as const) {
      const created = await call(who, "post", "recruiter/company", 201, {
        name: `Entreprise ${who}`,
        sectorId: ref["TEST_SECTOR"],
        cityId: ref["TEST_CASA"],
        description: "Présentation.",
        representative: {
          firstName: "Rita",
          lastName: "Recrute",
          jobTitle: "RH",
          professionalEmail: `${who.toLowerCase()}.pro@example.com`,
          professionalPhone: "0612345678",
        },
      });
      companies[who] = (created["company"] as { id: string }).id;
    }

    // alice : satisfait tout ; bob : partiel ; carol : rien ; dora : profil masqué ; eve : profil vide ; dan : aucun.
    await profile("alice", { cityId: ref["TEST_CASA"], availability: "IMMEDIATE" });
    for (const skill of ["TEST_S1", "TEST_S2"]) {
      await call("alice", "post", "candidate/skills", 201, { skillId: ref[skill] });
    }
    await call("alice", "post", "candidate/languages", 201, {
      languageId: ref["fr"],
      level: "NATIVE",
    });
    await call("alice", "post", "candidate/educations", 201, {
      kind: "DEGREE",
      title: "Master",
      educationLevelId: ref["TEST_BAC5"],
    });
    await call("alice", "post", "candidate/experiences", 201, {
      jobTitle: "Développeuse",
      startMonth: "2020-01",
      endMonth: "2023-01",
    });
    await publishVideo("alice", "TEST_DEV", ["TEST_S1"]);

    await profile("bob", {
      cityId: ref["TEST_MOHA"],
      availability: "FROM_DATE",
      availableFrom: "2027-03-16",
    });
    await call("bob", "post", "candidate/languages", 201, {
      languageId: ref["fr"],
      level: "FLUENT",
    });
    await call("bob", "post", "candidate/educations", 201, {
      kind: "DEGREE",
      title: "Baccalauréat",
      educationLevelId: ref["TEST_BAC"],
    });
    await call("bob", "post", "candidate/experiences", 201, {
      jobTitle: "Analyste",
      startMonth: "2024-01",
      endMonth: "2025-01",
    });
    await publishVideo("bob", "TEST_DATA", ["TEST_S1"]);

    await profile("carol", {
      cityId: ref["TEST_MKCH"],
      availability: "FROM_DATE",
      availableFrom: "2028-01-01",
    });
    await publishVideo("carol", "TEST_COOK", ["TEST_S3"]);

    await profile("dora", {
      cityId: ref["TEST_CASA"],
      availability: "IMMEDIATE",
      visibility: "HIDDEN",
    });
    await publishVideo("dora", "TEST_DEV", ["TEST_S1"]);
    await profile("eve", {});

    // a1 : précise les 6 critères ; a2 et a3 : identiques, minimales ; a4 : brouillon ; a5 : en pause ; b1 : B.
    await sql().query("UPDATE recruiter_settings SET unverified_max_open_offers = 10");
    await offer("a1", "recruiterA", {
      skills: [
        { skillId: ref["TEST_S1"], required: true },
        { skillId: ref["TEST_S2"], required: false },
      ],
      minExperienceYears: 2,
      startDate: START,
      languages: [{ languageId: ref["fr"], minLevel: "FLUENT", required: true }],
      educationLevelId: ref["TEST_BAC3"],
    });
    await offer("a2", "recruiterA", {});
    await offer("a3", "recruiterA", {});
    await offer("a4", "recruiterA", {}, false);
    await offer("a5", "recruiterA", {});
    await call("recruiterA", "post", `recruiter/jobs/${jobs["a5"]}/pause`, 200);
    await offer("b1", "recruiterB", {
      occupationId: ref["TEST_COOK"],
      cityId: ref["TEST_MKCH"],
      skills: [{ skillId: ref["TEST_S3"], required: true }],
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("permissions (côté API)", () => {
    const routes = (): [Method, string, Json?][] => [
      ["get", "candidate/recommendations"],
      ["get", `candidate/jobs/${jobs["a1"]}/match`],
      ["get", `recruiter/jobs/${jobs["a1"]}/candidates`],
      ["get", "recruiter/matching/candidates"],
      ["get", `recruiter/applications/${UNKNOWN}/match`],
      ["get", "admin/matching/weights"],
      ["put", "admin/matching/weights", weights([30, 20, 15, 15, 10, 10])],
      ["get", `admin/matching/scores?jobOfferId=${UNKNOWN}`],
    ];

    it("sans session : 401 sur toutes les routes", async () => {
      for (const [method, path] of routes()) {
        await request(server())[method](`/v1/${path}`).expect(401);
      }
    });

    it("chaque rôle n'accède qu'à son espace : 403 ailleurs (candidat, recruteur, modérateur, admin)", async () => {
      const allowed: Record<string, Name[]> = {
        candidate: ["alice"],
        recruiter: ["recruiterA"],
        admin: ["admin"],
      };
      for (const [method, path, body] of routes()) {
        const space = path.split("/")[0] ?? "";
        for (const who of ["alice", "recruiterA", "moderator", "admin"] as const) {
          if (allowed[space]?.includes(who) === true) continue;
          const test = as(who, method, path);
          await (body === undefined ? test : test.send(body)).expect(403);
        }
      }
    });

    it("candidat sans profil : 409 profile.required ; recruteur sans entreprise : 409 company.required", async () => {
      const noProfile = await call("dan", "get", "candidate/recommendations", 409);
      expect(noProfile["errors"]).toEqual([{ path: "profile", code: "required" }]);
      const noCompany = await call(
        "recruiterC",
        "get",
        `recruiter/jobs/${jobs["a1"]}/candidates`,
        409,
      );
      expect(noCompany["errors"]).toEqual([{ path: "company", code: "required" }]);
    });
  });

  describe("offre : critères du matching (date de prise de poste, niveau de formation)", () => {
    it("création, relecture, modification sans ces champs (conservés), effacement explicite", async () => {
      const created = (
        await call("recruiterA", "post", "recruiter/jobs", 201, {
          title: "Offre critères",
          description: "Description.",
          startDate: "2027-01-15",
          educationLevelId: ref["TEST_BAC3"],
        })
      )["job"] as { id: string; startDate: string | null; educationLevel: { code: string } | null };
      expect(created.startDate).toBe("2027-01-15");
      expect(created.educationLevel?.code).toBe("TEST_BAC3");
      // Client antérieur au Lot 8 (application mobile) : champs absents → valeurs conservées.
      const kept = (
        await call("recruiterA", "put", `recruiter/jobs/${created.id}`, 200, {
          title: "Offre critères modifiée",
          description: "Description.",
        })
      )["job"] as typeof created;
      expect([kept.startDate, kept.educationLevel?.code]).toEqual(["2027-01-15", "TEST_BAC3"]);
      const cleared = (
        await call("recruiterA", "put", `recruiter/jobs/${created.id}`, 200, {
          title: "Offre critères modifiée",
          description: "Description.",
          startDate: null,
        })
      )["job"] as typeof created;
      expect([cleared.startDate, cleared.educationLevel?.code]).toEqual([null, "TEST_BAC3"]);
      await call("recruiterA", "post", `recruiter/jobs/${created.id}/archive`, 200);
    });

    it("date impossible : 400 ; niveau inconnu : 400 unknown_or_inactive ; visible du candidat", async () => {
      const base = { title: "x", description: "Description." };
      await call("recruiterA", "post", "recruiter/jobs", 400, { ...base, startDate: "2027-02-30" });
      const unknown = await call("recruiterA", "post", "recruiter/jobs", 400, {
        ...base,
        educationLevelId: UNKNOWN,
      });
      expect(unknown["errors"]).toEqual([
        { path: "educationLevelId", code: "unknown_or_inactive" },
      ]);
      const detail = (await call("alice", "get", `candidate/jobs/${jobs["a1"]}`, 200))[
        "job"
      ] as Json;
      expect(detail["startDate"]).toBe(START);
      expect((detail["educationLevel"] as { code: string }).code).toBe("TEST_BAC3");
    });
  });

  describe("recommandations du candidat", () => {
    it("score exact : 100 (tout satisfait), 68 (offre minimale), 18 (autre métier, autre ville)", async () => {
      const page = await recommendations("alice");
      const scores = Object.fromEntries(page.items.map((item) => [item.job.id, item.match.score]));
      expect(scores).toEqual({
        [jobs["a1"] ?? ""]: 100,
        [jobs["a2"] ?? ""]: 68,
        [jobs["a3"] ?? ""]: 68,
        [jobs["b1"] ?? ""]: 18,
      });
      // Brouillon et offre en pause : jamais recommandés.
      expect(Object.keys(scores)).not.toContain(jobs["a4"]);
      expect(Object.keys(scores)).not.toContain(jobs["a5"]);
      const first = page.items[0]?.match;
      expect(first?.components.map((item) => [item.criterion, item.weight, item.points])).toEqual([
        ["skills", 30, 30],
        ["occupation", 20, 20],
        ["location", 15, 15],
        ["experience", 15, 15],
        ["availability", 10, 10],
        ["languagesEducation", 10, 10],
      ]);
      expect(first?.reasons.map((reason) => reason.kind)).toEqual([
        "STRENGTH",
        "STRENGTH",
        "STRENGTH",
      ]);
      expect([first?.weightsVersion, first?.engineVersion]).toEqual([1, 2]);
    });

    it("secteur déclaré lu depuis les préférences : score et preuve métier/secteur de 20 points", async () => {
      await sql().query("UPDATE job_offers SET sector_id = $2 WHERE id = $1", [
        jobs["a1"],
        ref["TEST_SECTOR"],
      ]);
      await call("alice", "put", "candidate/profile/preferences", 200, {
        sectorId: ref["TEST_SECTOR"],
        remoteWork: null,
        contractTypeIds: [],
      });
      const same = (await call("alice", "get", `candidate/jobs/${jobs["a1"]}/match`, 200))[
        "match"
      ] as Match;
      expect(same.components.find((part) => part.criterion === "occupation")).toMatchObject({
        weight: 20,
        points: 20,
        code: "OCCUPATION_SECTOR",
        details: {
          sector: { requiredId: ref["TEST_SECTOR"], declaredId: ref["TEST_SECTOR"], ratio: 1 },
        },
      });
      await call("alice", "put", "candidate/profile/preferences", 200, {
        sectorId: null,
        remoteWork: null,
        contractTypeIds: [],
      });
      const missing = (await call("alice", "get", `candidate/jobs/${jobs["a1"]}/match`, 200))[
        "match"
      ] as Match;
      expect(missing.components.find((part) => part.criterion === "occupation")?.points).toBe(10);
      await sql().query("UPDATE job_offers SET sector_id = NULL WHERE id = $1", [jobs["a1"]]);
      await recommendations("alice");
    });

    it("tri déterministe : score décroissant, égalité départagée par l'identifiant ; appels répétés identiques", async () => {
      const ids = (await recommendations("alice")).items.map((item) => item.job.id);
      const tied = [jobs["a2"] ?? "", jobs["a3"] ?? ""].sort().reverse();
      expect(ids).toEqual([jobs["a1"], ...tied, jobs["b1"]]);
      expect((await recommendations("alice")).items.map((item) => item.job.id)).toEqual(ids);
    });

    it("données partielles ou vides : aucun plantage, calcul déterministe (bob 60, carol et eve faibles)", async () => {
      expect((await scoresOf("bob"))[jobs["a1"] ?? ""]).toBe(60);
      const eve = await scoresOf("eve");
      expect(Object.keys(eve).sort()).toEqual(
        [jobs["a1"], jobs["a2"], jobs["a3"], jobs["b1"]].map(String).sort(),
      );
      // Profil vide : seuls les critères non précisés par l'offre rapportent des points (moitié).
      expect(eve[jobs["a1"] ?? ""]).toBe(0);
      // a2 : compétences 15 + expérience 7,5 + disponibilité 5 + langues/formation 5 = 32,5 → 33.
      expect(eve[jobs["a2"] ?? ""]).toBe(33);
      expect(await scoresOf("eve")).toEqual(eve);
      // Score minimal : 1 par défaut, une offre à 0 n'est pas « recommandée ».
      const recommended = (await recommendations("eve")).items.map((item) => item.job.id);
      expect(recommended).not.toContain(jobs["a1"]);
    });

    it("explication d'une offre : composantes et raisons ; 404 si indisponible ou inconnue", async () => {
      const match = (await call("bob", "get", `candidate/jobs/${jobs["a1"]}/match`, 200))[
        "match"
      ] as Match;
      expect(match.score).toBe(60);
      expect(match.components.map((item) => [item.criterion, item.points, item.code])).toEqual([
        ["skills", 20, "SKILLS_SOME"],
        ["occupation", 10, "OCCUPATION_SAME_FAMILY"],
        ["location", 12, "NEARBY"],
        ["experience", 7.5, "EXPERIENCE_PARTIAL"],
        ["availability", 5, "AVAILABLE_SOON"],
        ["languagesEducation", 5, "LANGUAGES_EDUCATION_PARTIAL"],
      ]);
      for (const job of [jobs["a4"], jobs["a5"], UNKNOWN]) {
        await call("bob", "get", `candidate/jobs/${job}/match`, 404);
      }
      await call("bob", "get", "candidate/jobs/pas-un-uuid/match", 400);
    });

    it("raisons conservées pour l'audit : composantes, raisons, versions des pondérations et des règles", async () => {
      const { rows } = await sql().query<{
        score: number;
        weights_id: number;
        engine_version: number;
        components: unknown[];
        reasons: unknown[];
      }>(
        "SELECT score, weights_id, engine_version, components, reasons FROM match_scores WHERE candidate_user_id = $1 AND job_offer_id = $2",
        [accounts.alice.userId, jobs["a1"]],
      );
      expect(rows[0]).toMatchObject({ score: 100, weights_id: 1, engine_version: 2 });
      expect(rows[0]?.components).toHaveLength(6);
      expect(rows[0]?.reasons.length).toBeGreaterThan(0);
    });

    it("aucune donnée sensible : changer le nom ou la photo ne change pas le score", async () => {
      const before = (await call("alice", "get", `candidate/jobs/${jobs["a1"]}/match`, 200))[
        "match"
      ] as Match;
      await profile("alice", {
        firstName: "Autre",
        lastName: "Nom",
        cityId: ref["TEST_CASA"],
        availability: "IMMEDIATE",
      });
      await as("alice", "put", "candidate/profile/photo")
        .attach("file", jpeg(400, 400), { filename: "photo.jpg", contentType: "image/jpeg" })
        .expect(200);
      const after = (await call("alice", "get", `candidate/jobs/${jobs["a1"]}/match`, 200))[
        "match"
      ] as Match;
      expect(after.components).toEqual(before.components);
      expect(after.score).toBe(100);
    });

    it("pagination : pages sans doublon ni saut ; curseur illisible ou d'une autre liste : 400", async () => {
      const all = (await recommendations("alice", "?minScore=0")).items.map((item) => item.job.id);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = `?minScore=0&limit=1${cursor === null ? "" : `&cursor=${cursor}`}`;
        const page = await recommendations("alice", query);
        expect(page.items).toHaveLength(1);
        seen.push(...page.items.map((item) => item.job.id));
        cursor = page.nextCursor;
      } while (cursor !== null);
      expect(seen).toEqual(all);
      await call("alice", "get", "candidate/recommendations?cursor=%21%21", 400);
      const dated = encodeCursor({ at: "2026-01-01T00:00:00.000000Z", id: UNKNOWN });
      await call("alice", "get", `candidate/recommendations?cursor=${dated}`, 400);
      await call("alice", "get", "candidate/recommendations?limit=0", 400);
      await call("alice", "get", "candidate/recommendations?minScore=101", 400);
      await call("alice", "get", "candidate/recommendations?candidateId=x", 400);
    });

    it("blocage entre le candidat et l'entreprise : offres retirées, explication 404", async () => {
      await sql().query(
        "INSERT INTO blocks (candidate_user_id, company_id, blocked_by) VALUES ($1, $2, 'CANDIDATE')",
        [accounts.alice.userId, companies.recruiterA],
      );
      const ids = (await recommendations("alice", "?minScore=0")).items.map((item) => item.job.id);
      expect(ids).toEqual([jobs["b1"]]);
      await call("alice", "get", `candidate/jobs/${jobs["a1"]}/match`, 404);
      expect(
        (await relevance("recruiterA", "a1")).items.map((item) => item.candidate.id),
      ).not.toContain(video.alice);
      await sql().query("DELETE FROM blocks WHERE candidate_user_id = $1", [accounts.alice.userId]);
    });

    it("entreprise refusée ou restreinte : ses offres ne sont jamais recommandées, même publiées", async () => {
      await sql().query(
        "UPDATE companies SET verification_status = 'RESTRICTED', verification_reason = 'Test.' WHERE id = $1",
        [companies.recruiterB],
      );
      expect((await scoresOf("alice"))[jobs["b1"] ?? ""]).toBeUndefined();
      await call("alice", "get", `candidate/jobs/${jobs["b1"]}/match`, 404);
      await sql().query(
        "UPDATE companies SET verification_status = 'PENDING', verification_reason = NULL WHERE id = $1",
        [companies.recruiterB],
      );
      expect((await scoresOf("alice"))[jobs["b1"] ?? ""]).toBe(18);
    });
  });

  describe("fil classé par meilleure correspondance avec les offres ouvertes", () => {
    const best = async (who: Recruiter, query = "") =>
      (await call(who, "get", `recruiter/matching/candidates${query}`, 200)) as {
        basis: string;
        items: {
          candidate: { id: string };
          match: Match;
          offer: { id: string; title: string } | null;
        }[];
        nextCursor: string | null;
      };

    it("chaque candidat classé par son meilleur score parmi les offres ouvertes, avec l'offre proposée et les raisons", async () => {
      const page = await best("recruiterA");
      expect(page.basis).toBe("OPEN_OFFERS");
      expect(page.items.map((item) => [item.candidate.id, item.match.score])).toEqual([
        [video.alice, 100],
        [video.bob, 60],
        // Aucun point commun avec a1 : proposée pour l'offre minimale où elle obtient le plus (jamais masquée).
        [video.carol, 33],
      ]);
      expect(page.items[0]?.offer).toEqual({ id: jobs["a1"], title: "Offre a1" });
      expect([jobs["a2"], jobs["a3"]]).toContain(page.items[2]?.offer?.id);
      // Brouillon (a4) et offre en pause (a5) jamais retenus.
      for (const item of page.items) expect([jobs["a4"], jobs["a5"]]).not.toContain(item.offer?.id);
      expect(page.items[0]?.match.reasons.length).toBeGreaterThan(0);
      expect(page.items.map((item) => item.candidate.id)).not.toContain(video.dora);
    });

    it("aucune influence de la popularité : des vues n'élèvent pas un candidat moins pertinent", async () => {
      await sql().query(
        "INSERT INTO recruiter_video_views (recruiter_user_id, video_cv_id, views) VALUES ($1, $2, 500)",
        [accounts.recruiterA.userId, video.carol],
      );
      const page = await best("recruiterA");
      expect(page.items.map((item) => item.candidate.id)).toEqual([
        video.alice,
        video.bob,
        video.carol,
      ]);
      await sql().query("DELETE FROM recruiter_video_views WHERE video_cv_id = $1", [video.carol]);
    });

    it("filtres du fil appliqués ; pagination stable ; 400 sur un paramètre inconnu", async () => {
      const casa = await best("recruiterA", `?regionId=${ref["TEST_R_CASA"]}`);
      expect(casa.items.map((item) => item.candidate.id)).toEqual([video.alice, video.bob]);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = `?limit=2${cursor === null ? "" : `&cursor=${cursor}`}`;
        const page = await best("recruiterA", query);
        seen.push(...page.items.map((item) => item.candidate.id));
        cursor = page.nextCursor;
      } while (cursor !== null);
      expect(seen).toEqual([video.alice, video.bob, video.carol]);
      await call("recruiterA", "get", "recruiter/matching/candidates?jobId=x", 400);
      await call("recruiterA", "get", "recruiter/matching/candidates?cursor=abc", 400);
    });

    it("offres d'une autre entreprise jamais utilisées ; sans offre ouverte : profil de l'entreprise ; sans entreprise : 409", async () => {
      // B n'a qu'une offre de cuisine : carol y est la plus pertinente (offres de A ignorées).
      const b = await best("recruiterB");
      expect(b.items[0]?.candidate.id).toBe(video.carol);
      expect(b.items.every((item) => item.offer?.id === jobs["b1"])).toBe(true);
      // Plus aucune offre ouverte : l'algorithme connaît encore l'entreprise (secteur, ville, métier et
      // compétences de ses offres passées) ; la cuisinière reste en tête, sans offre proposée.
      await call("recruiterB", "post", `recruiter/jobs/${jobs["b1"]}/pause`, 200);
      const profile = await best("recruiterB");
      expect(profile.basis).toBe("COMPANY_PROFILE");
      expect(profile.items[0]?.candidate.id).toBe(video.carol);
      expect(profile.items.every((item) => item.offer === null)).toBe(true);
      expect(profile.items.map((item) => item.candidate.id).sort()).toEqual(
        [video.alice, video.bob, video.carol].sort(),
      );
      const scores = profile.items.map((item) => item.match.score);
      expect([...scores].sort((x, y) => y - x)).toEqual(scores);
      // Pagination stable, sans doublon ni saut.
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = `?limit=1${cursor === null ? "" : `&cursor=${cursor}`}`;
        const page = await best("recruiterB", query);
        seen.push(...page.items.map((item) => item.candidate.id));
        cursor = page.nextCursor;
      } while (cursor !== null);
      expect(seen).toEqual(profile.items.map((item) => item.candidate.id));
      await call("recruiterB", "post", `recruiter/jobs/${jobs["b1"]}/resume`, 200);
      const noCompany = await call("recruiterC", "get", "recruiter/matching/candidates", 409);
      expect(noCompany["errors"]).toEqual([{ path: "company", code: "required" }]);
    });
  });

  describe("nouveaux talents pour vous (D-074)", () => {
    // Lundi 1er novembre 2027, 11 h au Maroc (UTC+1) ; publications placées dans la période examinée.
    const at = (iso: string) => new Date(iso);
    const MONDAY = at("2027-11-01T10:00:00Z");
    const day = 24 * 3600_000;
    const shift = (date: Date, ms: number) => new Date(date.getTime() + ms);
    const digests = () => {
      if (!app) throw new Error("application non démarrée");
      return app.get(TalentDigests);
    };
    const published = async (who: Candidate[], when: Date) => {
      await sql().query("UPDATE video_cvs SET published_at = $1 WHERE id = ANY($2::uuid[])", [
        when,
        who.map((name) => video[name]),
      ]);
    };
    const digestsOf = async (who: Recruiter) =>
      (
        await sql().query<{ count: number; job_offer_id: string | null; push_status: string }>(
          `SELECT (data ->> 'count')::int AS count, job_offer_id, push_status FROM notifications
           WHERE user_id = $1 AND type = 'TALENT_DIGEST' ORDER BY notified_at, id`,
          [accounts[who].userId],
        )
      ).rows;
    let original: { id: string; published_at: Date }[] = [];

    beforeAll(async () => {
      original = (
        await sql().query<{ id: string; published_at: Date }>(
          "SELECT id, published_at FROM video_cvs WHERE published_at IS NOT NULL",
        )
      ).rows;
      // Publications anciennes : aucune n'est « nouvelle » au premier passage, sauf celles replacées par un test.
      await published(["alice", "bob", "carol", "dora"], shift(MONDAY, -30 * day));
    });

    afterAll(async () => {
      for (const row of original) {
        await sql().query("UPDATE video_cvs SET published_at = $2 WHERE id = $1", [
          row.id,
          row.published_at,
        ]);
      }
      await sql().query("DELETE FROM notifications WHERE type = 'TALENT_DIGEST'");
      await sql().query("DELETE FROM recruiter_talent_digests");
    });

    it("fréquence du recruteur : chaque semaine par défaut, modifiable ; valeur inconnue 400 ; candidat 403", async () => {
      expect(await call("recruiterA", "get", "recruiter/talent-digest", 200)).toEqual({
        frequency: "WEEKLY",
      });
      expect(
        await call("recruiterA", "put", "recruiter/talent-digest", 200, { frequency: "DAILY" }),
      ).toEqual({ frequency: "DAILY" });
      await call("recruiterA", "put", "recruiter/talent-digest", 400, { frequency: "HOURLY" });
      await call("recruiterA", "put", "recruiter/talent-digest", 400, {
        frequency: "WEEKLY",
        extra: true,
      });
      await call("alice", "get", "recruiter/talent-digest", 403);
      await call("recruiterA", "put", "recruiter/talent-digest", 200, { frequency: "WEEKLY" });
    });

    it("nouveaux CV vidéo compatibles (≥ 50) notifiés avec l'offre du plus pertinent ; profil masqué jamais compté", async () => {
      await published(["alice", "bob", "carol", "dora"], shift(MONDAY, -2 * day));
      // Avant 9 h (heure du Maroc) : la période n'a pas commencé.
      expect(await digests().sendDue(shift(MONDAY, -3 * 3600_000))).toEqual({
        sent: 0,
        checked: 0,
      });
      const first = await digests().sendDue(MONDAY);
      // recruiterA et recruiterB examinés ; recruiterC (sans entreprise), candidats et personnel jamais.
      expect(first.checked).toBe(2);
      // alice (100) et bob (60) ; carol (33) sous le seuil ; dora (profil masqué) jamais visible.
      expect(await digestsOf("recruiterA")).toEqual([
        { count: 2, job_offer_id: jobs["a1"], push_status: "PENDING" },
      ]);
      const page = (await call("recruiterA", "get", "notifications", 200)) as {
        items: Json[];
      };
      const notification = page.items.find((item) => item["type"] === "TALENT_DIGEST");
      expect(notification).toMatchObject({
        count: 2,
        status: null,
        jobTitle: "Offre a1",
        // Vue entreprise : le nom de l'entreprise n'est donné qu'au candidat.
        companyName: null,
        candidateName: null,
        target: { jobOfferId: jobs["a1"] },
      });
      // Même période : rien de plus, même plus tard dans la semaine.
      expect(await digests().sendDue(shift(MONDAY, 2 * day))).toEqual({ sent: 0, checked: 0 });
    });

    it("période suivante : seuls les CV vidéo publiés depuis ; profil ignoré exclu ; fréquence « jamais » respectée", async () => {
      const next = shift(MONDAY, 7 * day);
      await published(["bob"], shift(MONDAY, 3 * day));
      await call("recruiterB", "put", "recruiter/talent-digest", 200, { frequency: "OFF" });
      expect(await digests().sendDue(next)).toEqual({ sent: 1, checked: 1 });
      expect((await digestsOf("recruiterA")).at(-1)).toMatchObject({ count: 1 });
      const bDigests = (await digestsOf("recruiterB")).length;

      // Profil ignoré par le recruteur : jamais compté, la période est tout de même examinée.
      const third = shift(next, 7 * day);
      await published(["bob"], shift(next, 1 * day));
      await call("recruiterA", "post", `recruiter/candidates/${video.bob}/dismiss`, 204);
      expect(await digests().sendDue(third)).toEqual({ sent: 0, checked: 1 });
      await call("recruiterA", "delete", `recruiter/candidates/${video.bob}/dismiss`, 204);
      expect(await digestsOf("recruiterB")).toHaveLength(bDigests);
    });

    it("chaque jour : une notification par jour à partir de 9 h, la popularité n'intervient pas", async () => {
      await call("recruiterA", "put", "recruiter/talent-digest", 200, { frequency: "DAILY" });
      const tuesday = shift(MONDAY, 22 * day);
      await published(["carol", "alice"], shift(tuesday, -3 * 3600_000));
      // 500 vues de carol : sans effet (carol reste sous le seuil, alice seule comptée).
      await sql().query(
        "INSERT INTO recruiter_video_views (recruiter_user_id, video_cv_id, views) VALUES ($1, $2, 500)",
        [accounts.recruiterA.userId, video.carol],
      );
      expect(await digests().sendDue(tuesday)).toEqual({ sent: 1, checked: 1 });
      expect((await digestsOf("recruiterA")).at(-1)).toMatchObject({
        count: 1,
        job_offer_id: jobs["a1"],
      });
      expect(await digests().sendDue(shift(tuesday, 3 * 3600_000))).toEqual({
        sent: 0,
        checked: 0,
      });
      await sql().query("DELETE FROM recruiter_video_views WHERE video_cv_id = $1", [video.carol]);
      await call("recruiterA", "put", "recruiter/talent-digest", 200, { frequency: "WEEKLY" });
    });
  });

  describe("tri par pertinence de l'entreprise", () => {
    it("tous les candidats visibles, du plus pertinent au moins pertinent ; profil masqué jamais listé", async () => {
      const page = await relevance("recruiterA", "a1");
      expect(page.items.map((item) => [item.candidate.id, item.match.score])).toEqual([
        [video.alice, 100],
        [video.bob, 60],
        // Aucun point commun : listé quand même (§8 « sans masquer totalement »).
        [video.carol, 0],
      ]);
      expect(page.items.map((item) => item.candidate.id)).not.toContain(video.dora);
      // Le fil chronologique reste disponible, inchangé.
      const feed = (await call("recruiterA", "get", "recruiter/candidates", 200))["items"] as {
        id: string;
      }[];
      expect(feed.map((item) => item.id).sort()).toEqual(
        [video.alice, video.bob, video.carol].sort(),
      );
    });

    it("filtres du fil appliqués ; pagination par pertinence ; 400 sur un paramètre inconnu", async () => {
      const casa = await relevance("recruiterA", "a1", `?regionId=${ref["TEST_R_CASA"]}`);
      expect(casa.items.map((item) => item.candidate.id)).toEqual([video.alice, video.bob]);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = `?limit=2${cursor === null ? "" : `&cursor=${cursor}`}`;
        const page = await relevance("recruiterA", "a1", query);
        seen.push(...page.items.map((item) => item.candidate.id));
        cursor = page.nextCursor;
      } while (cursor !== null);
      expect(seen).toEqual([video.alice, video.bob, video.carol]);
      await call("recruiterA", "get", `recruiter/jobs/${jobs["a1"]}/candidates?companyId=x`, 400);
      await call("recruiterA", "get", `recruiter/jobs/${jobs["a1"]}/candidates?cursor=abc`, 400);
    });

    it("offre d'une autre entreprise ou inconnue : 404", async () => {
      await call("recruiterA", "get", `recruiter/jobs/${jobs["b1"]}/candidates`, 404);
      await call("recruiterB", "get", `recruiter/jobs/${jobs["a1"]}/candidates`, 404);
      await call("recruiterA", "get", `recruiter/jobs/${UNKNOWN}/candidates`, 404);
    });

    it("score d'une candidature reçue ; candidature d'une autre entreprise : 404", async () => {
      const application = (
        (
          await call("bob", "post", "candidate/applications", 201, {
            jobOfferId: jobs["a1"],
            videoCvId: video.bob,
          })
        )["application"] as { id: string }
      ).id;
      const match = (
        await call("recruiterA", "get", `recruiter/applications/${application}/match`, 200)
      )["match"] as Match;
      expect(match.score).toBe(60);
      await call("recruiterB", "get", `recruiter/applications/${application}/match`, 404);
    });

    it("entreprise restreinte par l'administration : tri par pertinence refusé (403 company.restricted)", async () => {
      await call("admin", "post", `admin/companies/${companies.recruiterB}/restrict`, 200, {
        reason: "Dossier incomplet.",
      });
      const refused = await call(
        "recruiterB",
        "get",
        `recruiter/jobs/${jobs["b1"]}/candidates`,
        403,
      );
      expect(refused["errors"]).toEqual([{ path: "company", code: "restricted" }]);
      // Offre mise en pause par la restriction : plus recommandée.
      expect((await scoresOf("alice"))[jobs["b1"] ?? ""]).toBeUndefined();
    });
  });

  describe("pondérations administrables et audit", () => {
    it("pondérations du CDC à l'origine (version 1)", async () => {
      const body = await call("admin", "get", "admin/matching/weights", 200);
      expect(body["current"]).toMatchObject({
        version: 1,
        skills: 30,
        occupation: 20,
        location: 15,
        experience: 15,
        availability: 10,
        languagesEducation: 10,
      });
    });

    it("réponses invalides : somme ≠ 100 → 422 ; hors bornes, motif absent, champ inconnu → 400", async () => {
      const sum = await call(
        "admin",
        "put",
        "admin/matching/weights",
        422,
        weights([30, 20, 15, 15, 10, 9]),
      );
      expect(sum["errors"]).toEqual([{ path: "weights", code: "sum_must_be_100" }]);
      await call("admin", "put", "admin/matching/weights", 400, weights([101, 0, 0, 0, 0, 0]));
      await call(
        "admin",
        "put",
        "admin/matching/weights",
        400,
        weights([30, 20, 15, 15, 10, 10], ""),
      );
      await call("admin", "put", "admin/matching/weights", 400, {
        ...weights([30, 20, 15, 15, 10, 10]),
        extra: 1,
      });
      expect(
        ((await call("admin", "get", "admin/matching/weights", 200))["current"] as Json)["version"],
      ).toBe(1);
    });

    it("nouvelle version appliquée aux calculs suivants ; historique en ajout seulement", async () => {
      const set = (
        await call("admin", "put", "admin/matching/weights", 200, weights([50, 10, 10, 10, 10, 10]))
      )["weights"] as Json;
      expect(set).toMatchObject({ version: 2, skills: 50, createdByUserId: accounts.admin.userId });
      // a2 (seuls métier et ville précisés) : 25 + 10 + 10 + 5 + 5 + 5 = 60.
      const page = await recommendations("alice");
      const a2 = page.items.find((item) => item.job.id === jobs["a2"])?.match;
      expect([a2?.score, a2?.weightsVersion]).toEqual([60, 2]);
      expect(a2?.components.map((item) => item.weight)).toEqual([50, 10, 10, 10, 10, 10]);
      await expectViolation(
        sql().query("UPDATE matching_weights SET skills = 40 WHERE id = 1"),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query("DELETE FROM matching_weights WHERE id = 1"),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query(
          "INSERT INTO matching_weights (skills, occupation, location, experience, availability, languages_education) VALUES (50, 50, 1, 0, 0, 0)",
        ),
        SQLSTATE.check,
      );
      const restored = (
        await call(
          "admin",
          "put",
          "admin/matching/weights",
          200,
          weights([30, 20, 15, 15, 10, 10], "Retour au CDC."),
        )
      )["weights"] as Json;
      // L'insertion refusée ci-dessus consomme un numéro de la séquence (comportement de PostgreSQL) : la version
      // suivante est celle renvoyée par l'API, postérieure à 2, sans être forcément 3.
      const version = restored["version"] as number;
      expect(version).toBeGreaterThan(2);
      const history = (await call("admin", "get", "admin/matching/weights", 200))[
        "history"
      ] as Json[];
      expect(history.map((item) => item["version"])).toEqual([version, 2, 1]);
      expect((await scoresOf("alice"))[jobs["a2"] ?? ""]).toBe(68);
    });

    it("audit des scores conservés par offre ; filtre exigé (400)", async () => {
      const page = (await call(
        "admin",
        "get",
        `admin/matching/scores?jobOfferId=${jobs["a1"]}`,
        200,
      )) as {
        items: { candidateUserId: string; match: Match }[];
      };
      const byCandidate = Object.fromEntries(
        page.items.map((item) => [item.candidateUserId, item.match.score]),
      );
      expect(byCandidate[accounts.alice.userId]).toBe(100);
      expect(byCandidate[accounts.bob.userId]).toBe(60);
      expect(page.items.map((item) => item.match.score)).toEqual(
        [...page.items.map((item) => item.match.score)].sort((a, b) => b - a),
      );
      await call("admin", "get", "admin/matching/scores", 400);
    });
  });

  describe("erreurs serveur", () => {
    it("panne de la base pendant le calcul : 500 au format RFC 9457, sans détail interne", async () => {
      await sql().query("ALTER TABLE match_scores RENAME TO match_scores_panne");
      try {
        const response = await as("alice", "get", "candidate/recommendations").expect(500);
        expect(response.headers["content-type"]).toContain("application/problem+json");
        expect(response.body["code"]).toBe("INTERNAL_ERROR");
        expect(JSON.stringify(response.body)).not.toContain("match_scores");
      } finally {
        await sql().query("ALTER TABLE match_scores_panne RENAME TO match_scores");
      }
      await call("alice", "get", "candidate/recommendations", 200);
    });
  });
});
