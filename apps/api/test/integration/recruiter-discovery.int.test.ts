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
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Fil de découverte des candidats (Lot 3.H) : API + PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES. Comptes,
// entreprises, profils, référentiels et fichiers : données de TEST uniquement (TEST_*, example.com, synthétiques).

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
type Candidate = "alice" | "bob" | "carol" | "dave" | "erin";
type Recruiter = "recruiterA" | "recruiterB" | "rookie";
type Name = Candidate | Recruiter;
type Method = "get" | "post" | "put" | "delete";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

describe("fil recruteur de découverte des candidats (API + PostgreSQL + S3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: ObservedStorage | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const video = {} as Record<Candidate, string>;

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
  const feed = async (who: Recruiter, query = "") =>
    (await as(who, "get", `recruiter/candidates${query}`).expect(200)).body as {
      items: { id: string; candidate: { firstName: string }; isFavorite: boolean }[];
      nextCursor: string | null;
    };
  const names = async (who: Recruiter, query = "") =>
    (await feed(who, query)).items.map((item) => item.candidate.firstName).sort();
  const binary = (test: request.Test) =>
    test.buffer(true).parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => done(null, Buffer.concat(chunks)));
    });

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
       VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    ref[String(values["code"])] = rows[0]?.id ?? "";
  };
  /** Profil, rubriques et CV vidéo (publié ou non) d'un candidat, par les routes réelles. */
  const candidate = async (
    who: Candidate,
    profile: Record<string, unknown>,
    sections: {
      skills?: string[];
      languages?: { code: string; level: string }[];
      education?: string;
      experience?: [string, string];
    },
    videoCv: { title: string; occupation: string; skill: string; publish: boolean },
  ) => {
    await as(who, "put", "candidate/profile")
      .send({ firstName: who, lastName: "Test", ...profile })
      .expect(200);
    for (const skill of sections.skills ?? []) {
      await as(who, "post", "candidate/skills").send({ skillId: ref[skill] }).expect(201);
    }
    for (const language of sections.languages ?? []) {
      await as(who, "post", "candidate/languages")
        .send({ languageId: ref[language.code], level: language.level })
        .expect(201);
    }
    if (sections.education !== undefined) {
      await as(who, "post", "candidate/educations")
        .send({ kind: "DEGREE", title: "Diplôme test", educationLevelId: ref[sections.education] })
        .expect(201);
    }
    if (sections.experience !== undefined) {
      await as(who, "post", "candidate/experiences")
        .send({
          jobTitle: "Poste test",
          startMonth: sections.experience[0],
          endMonth: sections.experience[1],
        })
        .expect(201);
    }
    const created = await as(who, "post", "candidate/video-cvs")
      .attach("video", mp4(), { filename: "video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "miniature.jpg", contentType: "image/jpeg" })
      .expect(201);
    video[who] = created.body.videoCv.id as string;
    await app?.get(CandidateVideoService).processPending(0);
    await as(who, "put", `candidate/video-cvs/${video[who]}/metadata`)
      .send({
        title: videoCv.title,
        occupationId: ref[videoCv.occupation],
        skillIds: [ref[videoCv.skill]],
      })
      .expect(200);
    if (videoCv.publish)
      await as(who, "post", `candidate/video-cvs/${video[who]}/publish`).expect(200);
  };

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    db = await connect(postgres);
    storage = new ObservedStorage(new S3MediaStorage(s3.config));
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
    for (const who of ["alice", "bob", "carol", "dave", "erin"] as const) {
      accounts[who] = await signUp(`${who}.decouverte@example.com`, "CANDIDATE");
    }
    for (const who of ["recruiterA", "recruiterB", "rookie"] as const) {
      accounts[who] = await signUp(`${who.toLowerCase()}.decouverte@example.com`, "RECRUITER");
    }

    await insert("regions", { code: "TEST_R1", label_fr: "Région 1", label_ar: "جهة" });
    await insert("regions", { code: "TEST_R2", label_fr: "Région 2", label_ar: "جهة" });
    for (const [code, region] of [
      ["TEST_C1", "TEST_R1"],
      ["TEST_C2", "TEST_R2"],
    ] as const) {
      await insert("cities", {
        code,
        label_fr: `Ville ${code}`,
        label_ar: "مدينة",
        region_id: ref[region],
        latitude: 0,
        longitude: 0,
      });
    }
    await insert("sectors", { code: "TEST_SECTOR", label_fr: "Secteur test", label_ar: "قطاع" });
    await insert("contract_types", { code: "TEST_CDI", label_fr: "CDI test", label_ar: "عقد" });
    await insert("occupations", {
      code: "TEST_FAM",
      label_fr: "Famille test",
      label_ar: "عائلة",
      kind: "FAMILY",
    });
    for (const [code, label] of [
      ["TEST_DEV", "Développement web"],
      ["TEST_SALES", "Vente conseil"],
    ] as const) {
      await insert("occupations", {
        code,
        label_fr: label,
        label_ar: "مهنة",
        kind: "OCCUPATION",
        parent_id: ref["TEST_FAM"],
        parent_kind: "FAMILY",
      });
    }
    for (const [code, label] of [
      ["TEST_S1", "JavaScript"],
      ["TEST_S2", "Négociation"],
    ] as const) {
      await insert("skills", { code, label_fr: label, label_ar: "مهارة", status: "APPROVED" });
    }
    await insert("languages", { code: "qaa", label_fr: "Langue test", label_ar: "لغة" });
    await insert("education_levels", {
      code: "TEST_E1",
      label_fr: "Niveau 1",
      label_ar: "مستوى",
      sort_order: 1,
    });
    await insert("education_levels", {
      code: "TEST_E2",
      label_fr: "Niveau 2",
      label_ar: "مستوى",
      sort_order: 2,
    });

    // Entreprises A et B ; « rookie » n'a pas d'entreprise.
    for (const [who, name] of [
      ["recruiterA", "Entreprise A"],
      ["recruiterB", "Entreprise B"],
    ] as const) {
      await as(who, "post", "recruiter/company")
        .send({
          name,
          sectorId: ref["TEST_SECTOR"],
          cityId: ref["TEST_C1"],
          description: "Présentation.",
          representative: {
            firstName: "Rita",
            lastName: "Recrute",
            jobTitle: "RH",
            professionalEmail: `${who.toLowerCase()}.pro@example.com`,
            professionalPhone: "0612345678",
          },
        })
        .expect(201);
    }

    await candidate(
      "alice",
      {
        headline: "Développeuse front",
        cityId: ref["TEST_C1"],
        mobilityRegionIds: [ref["TEST_R2"]],
        availability: "IMMEDIATE",
        workTypes: ["FULL_TIME"],
        visibility: "VISIBLE",
      },
      {
        skills: ["TEST_S1"],
        languages: [{ code: "qaa", level: "FLUENT" }],
        education: "TEST_E2",
        experience: ["2020-01", "2023-01"],
      },
      { title: "Alice présente React", occupation: "TEST_DEV", skill: "TEST_S1", publish: true },
    );
    await candidate(
      "bob",
      {
        headline: "Conseiller de vente",
        cityId: ref["TEST_C2"],
        availability: "FROM_DATE",
        availableFrom: "2030-01-01",
        workTypes: ["INTERNSHIP"],
        visibility: "VISIBLE",
      },
      { skills: ["TEST_S2"], languages: [{ code: "qaa", level: "BASIC" }], education: "TEST_E1" },
      { title: "Bob en boutique", occupation: "TEST_SALES", skill: "TEST_S2", publish: true },
    );
    await candidate(
      "carol",
      { headline: "Profil masqué", cityId: ref["TEST_C1"], visibility: "HIDDEN" },
      {},
      { title: "Carol masquée", occupation: "TEST_DEV", skill: "TEST_S1", publish: true },
    );
    await candidate(
      "dave",
      { headline: "Chef de projet", cityId: ref["TEST_C1"], visibility: "ON_APPLICATION_ONLY" },
      { experience: ["2015-01", "2025-01"] },
      { title: "Dave après candidature", occupation: "TEST_DEV", skill: "TEST_S1", publish: true },
    );
    await candidate(
      "erin",
      { headline: "Brouillon", cityId: ref["TEST_C1"], visibility: "VISIBLE" },
      {},
      { title: "Erin brouillon", occupation: "TEST_DEV", skill: "TEST_S1", publish: false },
    );

    // Dave postule à une offre de l'entreprise A : visible de A seulement (« visible après candidature »).
    const job = await as("recruiterA", "post", "recruiter/jobs")
      .send({
        title: "Offre A",
        description: "Description.",
        occupationId: ref["TEST_DEV"],
        cityId: ref["TEST_C1"],
        contractTypeId: ref["TEST_CDI"],
      })
      .expect(201);
    // This suite tests discovery; its fixture explicitly configures the unrelated finite publication cap.
    await sql().query("UPDATE recruiter_settings SET unverified_max_open_offers = 10");
    await as("recruiterA", "post", `recruiter/jobs/${job.body.job.id as string}/publish`).expect(
      200,
    );
    await as("dave", "post", "candidate/applications")
      .send({ jobOfferId: job.body.job.id, videoCvId: video.dave })
      .expect(201);
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("préférences déclarées : secteur, télétravail et contrats du référentiel filtrent réellement, sans fuite de propriétaire", async () => {
    const baseline = (await names("recruiterA")).length;
    expect(baseline).toBeGreaterThan(0);
    const input = {
      sectorId: ref["TEST_SECTOR"],
      remoteWork: true,
      contractTypeIds: [ref["TEST_CDI"]],
    };
    for (const code of ["TEST_CDD", "TEST_ALTERNANCE"]) {
      await insert("contract_types", {
        code,
        label_fr: `Test-only ${code}`,
        label_ar: "test-only supplied label",
      });
      input.contractTypeIds.push(ref[code]);
    }
    await as("alice", "put", "candidate/profile/preferences").send(input).expect(200);
    expect(
      (await as("alice", "get", "candidate/profile/preferences").expect(200)).body.preferences,
    ).toMatchObject({ sectorId: input.sectorId, remoteWork: true });
    expect(
      (await as("bob", "get", "candidate/profile/preferences").expect(200)).body.preferences,
    ).toEqual({
      sectorId: null,
      remoteWork: null,
      contractTypeIds: [],
      responsibilityLevelId: null,
      educationDomainId: null,
    });
    expect(
      (await as("alice", "get", "account/data-export").expect(200)).body.searchPreferences,
    ).toMatchObject({
      sectorId: input.sectorId,
      remoteWork: true,
      contractTypeIds: expect.arrayContaining(input.contractTypeIds),
    });
    expect(
      (await as("bob", "get", "account/data-export").expect(200)).body.searchPreferences,
    ).toBeNull();
    expect(await names("recruiterA", `?sectorId=${ref["TEST_SECTOR"]}&remoteWork=true`)).toEqual([
      "alice",
    ]);
    for (const contractTypeId of input.contractTypeIds)
      expect(await names("recruiterA", `?contractTypeId=${contractTypeId}`)).toEqual(["alice"]);
    expect(await names("recruiterA", "?remoteWork=false")).toEqual([]);
    await as("alice", "put", "candidate/profile/preferences")
      .send({ ...input, remoteWork: false })
      .expect(200);
    expect(await names("recruiterA", "?remoteWork=false")).toEqual(["alice"]);
    await as("alice", "put", "candidate/profile/preferences")
      .send({ ...input, userId: accounts.bob.userId })
      .expect(400);
    await as("alice", "put", "candidate/profile/preferences")
      .send({ ...input, sectorId: UNKNOWN })
      .expect(400);
    await as("alice", "put", "candidate/profile/preferences")
      .send({ ...input, contractTypeIds: [UNKNOWN] })
      .expect(400);
    await as("alice", "put", "candidate/profile/preferences")
      .send({ ...input, contractTypeIds: [input.contractTypeIds[0], input.contractTypeIds[0]] })
      .expect(400);
    await as("recruiterA", "put", "candidate/profile/preferences").send(input).expect(403);
    await request(server()).get("/v1/candidate/profile/preferences").expect(401);
    expect(await names("recruiterA", "?educationQuery=Diplome")).toContain("alice");
    expect(await names("recruiterA", "?certificationQuery=Diplome")).toEqual([]);
  });

  describe("accès", () => {
    const routes: [Method, string][] = [
      ["get", "recruiter/candidates"],
      ["get", `recruiter/candidates/${UNKNOWN}`],
      ["get", `recruiter/candidates/${UNKNOWN}/video`],
      ["get", `recruiter/candidates/${UNKNOWN}/thumbnail`],
      ["get", `recruiter/candidates/${UNKNOWN}/photo`],
      ["post", `recruiter/candidates/${UNKNOWN}/favorite`],
      ["delete", `recruiter/candidates/${UNKNOWN}/favorite`],
      ["get", "recruiter/candidate-favorites"],
    ];

    it("sans session : 401 ; candidat : 403 ; recruteur sans entreprise : 409 company.required", async () => {
      for (const [method, path] of routes) {
        await request(server())[method](`/v1/${path}`).expect(401);
        await as("alice", method, path).expect(403);
        const rookie = await as("rookie", method, path).expect(409);
        expect(rookie.body.errors).toEqual([{ path: "company", code: "required" }]);
      }
    });
  });

  describe("visibilité et publication", () => {
    it("fil : CV vidéo publiés et profils visibles ; « visible après candidature » pour l'entreprise concernée seulement", async () => {
      expect(await names("recruiterA")).toEqual(["alice", "bob", "dave"]);
      expect(await names("recruiterB")).toEqual(["alice", "bob"]);
    });

    it("profil masqué, CV vidéo en brouillon, en traitement, refusé ou archivé : jamais visibles", async () => {
      const hidden = [video.carol, video.erin];
      for (const status of ["PROCESSING", "REFUSED", "ARCHIVED"]) {
        await sql().query(
          `UPDATE video_cvs SET status = $2, published_at = NULL,
             refusal_reason = CASE WHEN $2 = 'REFUSED' THEN 'PROCESSING_FAILED' END,
             archived_at = CASE WHEN $2 = 'ARCHIVED' THEN now() END,
             processed_at = CASE WHEN $2 = 'PROCESSING' THEN NULL ELSE processed_at END
           WHERE id = $1`,
          [video.erin, status],
        );
        expect(await names("recruiterA"), status).toEqual(["alice", "bob", "dave"]);
        for (const id of hidden) {
          await as("recruiterA", "get", `recruiter/candidates/${id}`).expect(404);
          await as("recruiterA", "get", `recruiter/candidates/${id}/video`).expect(404);
        }
      }
      await as("recruiterB", "get", `recruiter/candidates/${video.dave}`).expect(404);
    });

    it("un candidat qui masque son profil disparaît aussitôt ; le retrait d'une candidature retire l'accès", async () => {
      await sql().query("UPDATE candidate_profiles SET visibility = 'HIDDEN' WHERE user_id = $1", [
        accounts.bob.userId,
      ]);
      expect(await names("recruiterA")).toEqual(["alice", "dave"]);
      await sql().query("UPDATE candidate_profiles SET visibility = 'VISIBLE' WHERE user_id = $1", [
        accounts.bob.userId,
      ]);
      await sql().query(
        "UPDATE applications SET status = 'WITHDRAWN', withdrawn_at = now() WHERE user_id = $1",
        [accounts.dave.userId],
      );
      expect(await names("recruiterA")).toEqual(["alice", "bob"]);
      await sql().query("DELETE FROM applications WHERE user_id = $1", [accounts.dave.userId]);
      const offer = await sql().query<{ id: string }>(
        "SELECT id FROM job_offers WHERE title = 'Offre A'",
      );
      await as("dave", "post", "candidate/applications")
        .send({ jobOfferId: offer.rows[0]?.id, videoCvId: video.dave })
        .expect(201);
      expect(await names("recruiterA")).toEqual(["alice", "bob", "dave"]);
    });

    it("informations professionnelles, sans coordonnées ni identifiant de compte", async () => {
      const alice = (await feed("recruiterA", "?q=react")).items[0];
      expect(alice).toMatchObject({
        id: video.alice,
        video: {
          title: "Alice présente React",
          occupation: { code: "TEST_DEV" },
          skills: [{ code: "TEST_S1" }],
          durationMs: 45_000,
        },
        candidate: {
          firstName: "alice",
          headline: "Développeuse front",
          city: { code: "TEST_C1", regionId: ref["TEST_R1"] },
          mobilityRegions: [{ code: "TEST_R2" }],
          availability: "IMMEDIATE",
          workTypes: ["FULL_TIME"],
          experienceYears: 3,
          skills: [{ code: "TEST_S1" }],
          languages: [{ language: { code: "qaa" }, level: "FLUENT" }],
          hasPhoto: false,
        },
        isFavorite: false,
      });
      const body = JSON.stringify(await feed("recruiterA"));
      for (const secret of [accounts.alice.userId, "alice.decouverte@example.com", "visibility"]) {
        expect(body).not.toContain(secret);
      }
      const detail = await as("recruiterA", "get", `recruiter/candidates/${video.alice}`).expect(
        200,
      );
      expect(detail.body.candidate).toMatchObject({
        experiences: [{ jobTitle: "Poste test", startMonth: "2020-01", endMonth: "2023-01" }],
        educations: [{ kind: "DEGREE", educationLevel: { code: "TEST_E2" } }],
      });
    });
  });

  describe("recherche et filtres", () => {
    it("mot-clé : titre, CV vidéo, métier, compétences ; casse et accents", async () => {
      expect(await names("recruiterA", "?q=DEVELOPPEUSE")).toEqual(["alice"]);
      expect(await names("recruiterA", "?q=boutique")).toEqual(["bob"]);
      expect(await names("recruiterA", "?q=vente%20conseil")).toEqual(["bob"]);
      expect(await names("recruiterA", "?q=negociation")).toEqual(["bob"]);
      expect(await names("recruiterA", "?q=javascript")).toEqual(["alice", "dave"]);
      expect(await names("recruiterA", "?q=introuvable")).toEqual([]);
    });

    it("chaque filtre : métier (et famille), compétences, ville, région ou mobilité, expérience, disponibilité, type de poste, langue, formation", async () => {
      expect(await names("recruiterA", `?occupationId=${ref["TEST_SALES"]}`)).toEqual(["bob"]);
      expect(await names("recruiterA", `?occupationId=${ref["TEST_FAM"]}`)).toEqual([
        "alice",
        "bob",
        "dave",
      ]);
      expect(await names("recruiterA", `?skillIds=${ref["TEST_S2"]}`)).toEqual(["bob"]);
      expect(await names("recruiterA", `?skillIds=${ref["TEST_S1"]},${ref["TEST_S2"]}`)).toEqual(
        [],
      );
      expect(await names("recruiterA", `?cityId=${ref["TEST_C2"]}`)).toEqual(["bob"]);
      // Région 2 : ville de Bob, zone de mobilité d'Alice.
      expect(await names("recruiterA", `?regionId=${ref["TEST_R2"]}`)).toEqual(["alice", "bob"]);
      expect(await names("recruiterA", "?minExperienceYears=3")).toEqual(["alice", "dave"]);
      expect(await names("recruiterA", "?minExperienceYears=5")).toEqual(["dave"]);
      expect(await names("recruiterA", "?maxExperienceYears=0")).toEqual(["bob"]);
      expect(await names("recruiterA", "?immediateOnly=true")).toEqual(["alice"]);
      expect(await names("recruiterA", "?availableBy=2029-12-31")).toEqual(["alice"]);
      expect(await names("recruiterA", "?availableBy=2030-01-01")).toEqual(["alice", "bob"]);
      expect(await names("recruiterA", "?workType=INTERNSHIP")).toEqual(["bob"]);
      expect(await names("recruiterA", `?languageId=${ref["qaa"]}`)).toEqual(["alice", "bob"]);
      expect(
        await names("recruiterA", `?languageId=${ref["qaa"]}&languageMinLevel=INTERMEDIATE`),
      ).toEqual(["alice"]);
      expect(await names("recruiterA", `?educationLevelId=${ref["TEST_E1"]}`)).toEqual([
        "alice",
        "bob",
      ]);
      expect(await names("recruiterA", `?educationLevelId=${ref["TEST_E2"]}`)).toEqual(["alice"]);
    });

    it("combinaison de filtres ; état vide", async () => {
      expect(
        await names(
          "recruiterA",
          `?q=javascript&cityId=${ref["TEST_C1"]}&minExperienceYears=5&occupationId=${ref["TEST_DEV"]}`,
        ),
      ).toEqual(["dave"]);
      expect(await feed("recruiterA", `?cityId=${ref["TEST_C2"]}&immediateOnly=true`)).toEqual({
        items: [],
        nextCursor: null,
      });
    });

    it("paramètres invalides ou inconnus (dont un identifiant de candidat ou d'entreprise) : 400", async () => {
      for (const query of [
        `?candidateId=${UNKNOWN}`,
        `?companyId=${UNKNOWN}`,
        "?q=a",
        "?skillIds=pas-un-uuid",
        "?minExperienceYears=5&maxExperienceYears=2",
        "?languageMinLevel=FLUENT",
        "?availableBy=2026-02-30",
        "?workType=REMOTE",
        "?limit=51",
        "?cursor=forge",
      ]) {
        const response = await as("recruiterA", "get", `recruiter/candidates${query}`).expect(400);
        expect(response.body.code, query).toBe("VALIDATION_FAILED");
      }
    });

    it("pagination : ordre stable, aucun doublon, aucun candidat perdu", async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page = await feed(
          "recruiterA",
          cursor === null ? "?limit=1" : `?limit=1&cursor=${cursor}`,
        );
        seen.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor !== null && pages < 10);
      expect(pages).toBe(3);
      expect(new Set(seen).size).toBe(3);
      expect(seen).toEqual((await feed("recruiterA")).items.map((item) => item.id));
    });
  });

  describe("favoris de profils", () => {
    it("ajout (201) puis idempotent (200) ; un seul favori en base ; marqué dans le fil", async () => {
      const first = await as(
        "recruiterA",
        "post",
        `recruiter/candidates/${video.alice}/favorite`,
      ).expect(201);
      const again = await as(
        "recruiterA",
        "post",
        `recruiter/candidates/${video.alice}/favorite`,
      ).expect(200);
      expect(again.body.favorite).toEqual(first.body.favorite);
      const { rows } = await sql().query(
        "SELECT recruiter_user_id FROM recruiter_candidate_favorites WHERE candidate_user_id = $1",
        [accounts.alice.userId],
      );
      expect(rows).toEqual([{ recruiter_user_id: accounts.recruiterA.userId }]);
      await expectViolation(
        sql().query(
          `INSERT INTO recruiter_candidate_favorites (recruiter_user_id, company_id, candidate_user_id)
           SELECT recruiter_user_id, company_id, candidate_user_id FROM recruiter_candidate_favorites`,
        ),
        SQLSTATE.unique,
        "recruiter_candidate_favorites_pkey",
      );
      const alice = (await feed("recruiterA")).items.find((item) => item.id === video.alice);
      expect(alice?.isFavorite).toBe(true);
      const list = await as("recruiterA", "get", "recruiter/candidate-favorites").expect(200);
      expect(
        list.body.items.map((item: { candidate: { id: string } }) => item.candidate.id),
      ).toEqual([video.alice]);
    });

    it("isolation : le recruteur B ne voit ni ne retire les favoris de A ; profil non visible : 404", async () => {
      expect(
        (await as("recruiterB", "get", "recruiter/candidate-favorites").expect(200)).body,
      ).toEqual({
        items: [],
        nextCursor: null,
      });
      expect(
        (await feed("recruiterB")).items.find((item) => item.id === video.alice)?.isFavorite,
      ).toBe(false);
      await as("recruiterB", "delete", `recruiter/candidates/${video.alice}/favorite`).expect(204);
      expect(
        (await as("recruiterA", "get", "recruiter/candidate-favorites").expect(200)).body.items,
      ).toHaveLength(1);
      await as("recruiterB", "post", `recruiter/candidates/${video.dave}/favorite`).expect(404);
      await as("recruiterA", "post", `recruiter/candidates/${video.carol}/favorite`).expect(404);
      await as("recruiterA", "post", `recruiter/candidates/${UNKNOWN}/favorite`).expect(404);
      await as("recruiterA", "post", "recruiter/candidates/pas-un-uuid/favorite").expect(400);
    });

    it("liste : candidats encore visibles seulement, pagination ; retrait idempotent", async () => {
      await as("recruiterA", "post", `recruiter/candidates/${video.dave}/favorite`).expect(201);
      const first = await as("recruiterA", "get", "recruiter/candidate-favorites?limit=1").expect(
        200,
      );
      expect(first.body.items[0].candidate.id).toBe(video.dave);
      const next = await as(
        "recruiterA",
        "get",
        `recruiter/candidate-favorites?limit=1&cursor=${first.body.nextCursor as string}`,
      ).expect(200);
      expect(next.body.items[0].candidate.id).toBe(video.alice);
      expect(next.body.nextCursor).toBeNull();
      await sql().query("UPDATE candidate_profiles SET visibility = 'HIDDEN' WHERE user_id = $1", [
        accounts.alice.userId,
      ]);
      const hidden = await as("recruiterA", "get", "recruiter/candidate-favorites").expect(200);
      expect(
        hidden.body.items.map((item: { candidate: { id: string } }) => item.candidate.id),
      ).toEqual([video.dave]);
      await sql().query("UPDATE candidate_profiles SET visibility = 'VISIBLE' WHERE user_id = $1", [
        accounts.alice.userId,
      ]);
      for (const id of [video.alice, video.dave]) {
        await as("recruiterA", "delete", `recruiter/candidates/${id}/favorite`).expect(204);
        await as("recruiterA", "delete", `recruiter/candidates/${id}/favorite`).expect(204);
      }
      expect(
        (await as("recruiterA", "get", "recruiter/candidate-favorites").expect(200)).body.items,
      ).toEqual([]);
    });
  });

  it("responsibility and education domain persist and constrain actual discovery results", async () => {
    await insert("responsibility_levels", {
      code: "TEST_RESP",
      label_fr: "Test responsibility",
      label_ar: "test",
    });
    await insert("education_domains", {
      code: "TEST_DOMAIN",
      label_fr: "Test domain",
      label_ar: "test",
    });
    const input = {
      sectorId: null,
      remoteWork: null,
      contractTypeIds: [],
      responsibilityLevelId: ref["TEST_RESP"],
      educationDomainId: ref["TEST_DOMAIN"],
    };
    await as("alice", "put", "candidate/profile/preferences").send(input).expect(200);
    expect(
      (await as("alice", "get", "candidate/profile/preferences").expect(200)).body.preferences,
    ).toEqual(input);
    expect(
      await names("recruiterB", `?responsibilityLevelId=${input.responsibilityLevelId}`),
    ).toEqual(["alice"]);
    expect(await names("recruiterB", `?educationDomainId=${input.educationDomainId}`)).toEqual([
      "alice",
    ]);
    expect(
      await names(
        "recruiterB",
        `?responsibilityLevelId=${input.responsibilityLevelId}&educationDomainId=${UNKNOWN}`,
      ),
    ).toEqual([]);
    await as("alice", "put", "candidate/profile/preferences")
      .send({ ...input, educationDomainId: UNKNOWN })
      .expect(400);
    await sql().query("UPDATE responsibility_levels SET is_active=false WHERE id=$1", [
      input.responsibilityLevelId,
    ]);
    await as("alice", "put", "candidate/profile/preferences").send(input).expect(400);
    await sql().query("UPDATE responsibility_levels SET is_active=true WHERE id=$1", [
      input.responsibilityLevelId,
    ]);
    await as("alice", "put", "candidate/profile/preferences")
      .send({ sectorId: null, remoteWork: null, contractTypeIds: [] })
      .expect(200);
  });

  describe("lecture des CV vidéo", () => {
    it("vidéo entière (200) et par plage (206), miniature ; photo : 404 puis 200 ; privé", async () => {
      const row = (
        await sql().query<{ video_key: string }>("SELECT video_key FROM video_cvs WHERE id = $1", [
          video.alice,
        ])
      ).rows[0];
      const stored = await storage?.inner.get(row?.video_key ?? "");
      const full = await binary(
        as("recruiterB", "get", `recruiter/candidates/${video.alice}/video`),
      ).expect(200);
      expect(full.body).toEqual(stored);
      expect(full.headers["cache-control"]).toBe("private, no-store");
      const part = await binary(
        as("recruiterB", "get", `recruiter/candidates/${video.alice}/video`).set(
          "Range",
          "bytes=0-9",
        ),
      ).expect(206);
      expect(part.body).toEqual(stored?.subarray(0, 10));
      await as("recruiterB", "get", `recruiter/candidates/${video.alice}/video`)
        .set("Range", "bytes=999999999-")
        .expect(416);
      await as("recruiterB", "get", `recruiter/candidates/${video.alice}/thumbnail`).expect(200);
      await as("recruiterB", "get", `recruiter/candidates/${video.alice}/photo`).expect(404);
      await as("alice", "put", "candidate/profile/photo")
        .attach("file", jpeg(300, 300), { filename: "photo.jpg", contentType: "image/jpeg" })
        .expect(200);
      await as("recruiterB", "get", `recruiter/candidates/${video.alice}/photo`).expect(200);
      expect((await feed("recruiterB", "?q=react")).items[0]).toMatchObject({
        candidate: { hasPhoto: true },
      });
      // Dave (visible de A seulement) : fichiers refusés à B.
      for (const media of ["video", "thumbnail", "photo"]) {
        await as("recruiterB", "get", `recruiter/candidates/${video.dave}/${media}`).expect(404);
      }
    });
  });
});
