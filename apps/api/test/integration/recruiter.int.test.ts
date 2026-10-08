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
import { jpeg, mp4, pdf, png } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Espace recruteur (Lot 4) : API + PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES. Comptes, entreprises,
// offres, référentiels et fichiers : données de TEST uniquement (codes TEST_*, example.com, fichiers synthétiques).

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
type Name = "alice" | "bob" | "recruiterA" | "recruiterB" | "rookie";
type Method = "get" | "post" | "put" | "delete";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

describe("espace recruteur : entreprise, offres, candidatures reçues (API + PostgreSQL + S3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: ObservedStorage | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const videoOf: Partial<Record<Name, string>> = {};

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const store = () => {
    if (!storage) throw new Error("stockage non démarré");
    return storage;
  };
  const as = (who: Name, method: Method, path: string) =>
    request(server())[method](`/v1/${path}`).set("Authorization", `Bearer ${accounts[who].token}`);
  const recruiter = (who: Name, method: Method, path: string) =>
    as(who, method, `recruiter/${path}`);
  const candidate = (who: Name, method: Method, path: string) =>
    as(who, method, `candidate/${path}`);
  const errorsOf = (response: request.Response) =>
    (response.body.errors as { path: string; code: string }[] | undefined) ?? [];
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
  const companyInput = (name: string, extra: Record<string, unknown> = {}) => ({
    name,
    sectorId: ref["TEST_SECTOR"],
    cityId: ref["TEST_CITY"],
    description: "Présentation de l'entreprise de test.\nDeuxième ligne.",
    representative: {
      firstName: "Rita",
      lastName: "Recrute",
      jobTitle: "Responsable RH",
      professionalEmail: "RH@Example.com",
      professionalPhone: "06 12 34 56 78",
    },
    ...extra,
  });
  const jobInput = (title: string, extra: Record<string, unknown> = {}) => ({
    title,
    description: "Description de l'offre de test.",
    occupationId: ref["TEST_OCC"],
    cityId: ref["TEST_CITY"],
    contractTypeId: ref["TEST_CDI"],
    minExperienceYears: 1,
    skills: [{ skillId: ref["TEST_SKILL"], required: true }],
    languages: [{ languageId: ref["qaa"], minLevel: "FLUENT", required: false }],
    ...extra,
  });
  const createJob = async (who: Name, title: string, extra: Record<string, unknown> = {}) =>
    (await recruiter(who, "post", "jobs").send(jobInput(title, extra)).expect(201)).body.job as {
      id: string;
      status: string;
    };
  const publish = async (who: Name, title: string, extra: Record<string, unknown> = {}) => {
    const job = await createJob(who, title, extra);
    await recruiter(who, "post", `jobs/${job.id}/publish`).expect(200);
    return job.id;
  };
  const feedTitles = async (who: Name) =>
    (
      (await candidate(who, "get", "jobs?limit=50").expect(200)).body.items as { title: string }[]
    ).map((item) => item.title);
  const publishedVideo = async (who: Name): Promise<string> => {
    const created = await candidate(who, "post", "video-cvs")
      .attach("video", mp4(), { filename: "video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "miniature.jpg", contentType: "image/jpeg" })
      .expect(201);
    const id = created.body.videoCv.id as string;
    await app?.get(CandidateVideoService).processPending(0);
    await candidate(who, "put", `video-cvs/${id}/metadata`)
      .send({
        title: `Vidéo de ${who}`,
        occupationId: ref["TEST_OCC"],
        skillIds: [ref["TEST_SKILL"]],
      })
      .expect(200);
    await candidate(who, "post", `video-cvs/${id}/publish`).expect(200);
    return id;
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
    accounts.alice = await signUp("alice.recruteur@example.com", "CANDIDATE");
    accounts.bob = await signUp("bob.recruteur@example.com", "CANDIDATE");
    accounts.recruiterA = await signUp("rh.a@example.com", "RECRUITER");
    accounts.recruiterB = await signUp("rh.b@example.com", "RECRUITER");
    accounts.rookie = await signUp("rh.sans.entreprise@example.com", "RECRUITER");

    await insert("regions", { code: "TEST_REGION", label_fr: "Région test", label_ar: "جهة" });
    await insert("cities", {
      code: "TEST_CITY",
      label_fr: "Ville test",
      label_ar: "مدينة",
      region_id: ref["TEST_REGION"],
      latitude: 0,
      longitude: 0,
    });
    await insert("sectors", { code: "TEST_SECTOR", label_fr: "Secteur test", label_ar: "قطاع" });
    await insert("sectors", {
      code: "TEST_SECTOR_OFF",
      label_fr: "Secteur inactif",
      label_ar: "قطاع",
      is_active: false,
    });
    await insert("contract_types", { code: "TEST_CDI", label_fr: "CDI test", label_ar: "عقد" });
    await insert("occupations", {
      code: "TEST_FAMILY",
      label_fr: "Famille test",
      label_ar: "عائلة",
      kind: "FAMILY",
    });
    await insert("occupations", {
      code: "TEST_OCC",
      label_fr: "Métier test",
      label_ar: "مهنة",
      kind: "OCCUPATION",
      parent_id: ref["TEST_FAMILY"],
      parent_kind: "FAMILY",
    });
    await insert("skills", {
      code: "TEST_SKILL",
      label_fr: "Compétence test",
      label_ar: "مهارة",
      status: "APPROVED",
    });
    await insert("languages", { code: "qaa", label_fr: "Langue test", label_ar: "لغة" });

    for (const [who, headline] of [
      ["alice", "=SOMME(1;2)"],
      ["bob", "Développeur"],
    ] as const) {
      await candidate(who, "put", "profile")
        .send({
          firstName: who === "alice" ? "Alice" : "Bob",
          lastName: "Test",
          headline,
          cityId: ref["TEST_CITY"],
          visibility: "HIDDEN",
        })
        .expect(200);
      videoOf[who] = await publishedVideo(who);
    }
    await candidate("alice", "post", `skills`).send({ skillId: ref["TEST_SKILL"] }).expect(201);
    await candidate("alice", "put", "profile/cv")
      .attach("file", pdf(40), { filename: "CV Alice.pdf", contentType: "application/pdf" })
      .expect(200);
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("accès", () => {
    const routes: [Method, string][] = [
      ["get", "company"],
      ["post", "company"],
      ["put", "company"],
      ["put", "company/logo"],
      ["get", "jobs"],
      ["post", "jobs"],
      ["get", `jobs/${UNKNOWN}`],
      ["post", `jobs/${UNKNOWN}/publish`],
      ["get", `jobs/${UNKNOWN}/applications`],
      ["get", `jobs/${UNKNOWN}/applications/export`],
      ["get", `applications/${UNKNOWN}`],
      ["post", `applications/${UNKNOWN}/status`],
      ["get", `applications/${UNKNOWN}/video`],
    ];

    it("sans session : 401 ; candidat : 403 sur toutes les routes recruteur", async () => {
      for (const [method, path] of routes) {
        await request(server())[method](`/v1/recruiter/${path}`).expect(401);
        await recruiter("alice", method, path).expect(403);
      }
    });

    it("recruteur sans entreprise : fiche vide, offres et candidatures refusées (409 company.required)", async () => {
      expect((await recruiter("rookie", "get", "company").expect(200)).body).toEqual({
        company: null,
      });
      for (const [method, path] of [
        ["get", "jobs"],
        ["post", "jobs"],
        ["get", `applications/${UNKNOWN}`],
      ] as const) {
        const response = await recruiter("rookie", method, path).send(jobInput("x")).expect(409);
        expect(errorsOf(response)).toEqual([{ path: "company", code: "required" }]);
      }
      // Le recruteur n'utilise pas les routes candidat.
      await candidate("rookie", "get", "jobs").expect(403);
    });
  });

  describe("entreprise", () => {
    it("création par le représentant : vérification en attente, données normalisées", async () => {
      const response = await recruiter("recruiterA", "post", "company")
        .send(
          companyInput("Entreprise A", {
            sizeRange: "SIZE_10_49",
            websiteUrl: "https://a.example.com",
            socialUrls: ["https://social.example.com/a"],
          }),
        )
        .expect(201);
      expect(response.body.company).toMatchObject({
        name: "Entreprise A",
        sector: { id: ref["TEST_SECTOR"] },
        city: { id: ref["TEST_CITY"], regionId: ref["TEST_REGION"] },
        sizeRange: "SIZE_10_49",
        verificationStatus: "PENDING",
        verifiedAt: null,
        logo: null,
        representative: {
          firstName: "Rita",
          jobTitle: "Responsable RH",
          professionalEmail: "rh@example.com",
          professionalPhone: "+212612345678",
        },
        publication: { openOffers: 0, unverifiedMaxOpenOffers: null },
      });
      await recruiter("recruiterB", "post", "company")
        .send(companyInput("Entreprise B"))
        .expect(201);
    });

    it("refus : champ manquant, référentiel inactif, adresse non https, identifiant forgé ; une seule entreprise", async () => {
      const cases: [Record<string, unknown>, string][] = [
        [{ ...companyInput("X"), representative: undefined }, "representative"],
        [companyInput("X", { sectorId: ref["TEST_SECTOR_OFF"] }), "sectorId"],
        [companyInput("X", { websiteUrl: "http://a.example.com" }), "websiteUrl"],
        [companyInput("X", { companyId: UNKNOWN }), ""],
        [companyInput("X", { verificationStatus: "VERIFIED" }), ""],
      ];
      for (const [body, path] of cases) {
        const response = await recruiter("rookie", "post", "company").send(body).expect(400);
        expect(response.body.code, path).toBe("VALIDATION_FAILED");
      }
      const again = await recruiter("recruiterA", "post", "company")
        .send(companyInput("Doublon"))
        .expect(409);
      expect(errorsOf(again)).toEqual([{ path: "company", code: "company_exists" }]);
    });

    it("modification ; chaque recruteur ne voit que sa propre entreprise", async () => {
      const updated = await recruiter("recruiterA", "put", "company")
        .send(companyInput("Entreprise A modifiée"))
        .expect(200);
      expect(updated.body.company.name).toBe("Entreprise A modifiée");
      expect((await recruiter("recruiterB", "get", "company").expect(200)).body.company.name).toBe(
        "Entreprise B",
      );
    });

    it("logo privé : envoi, lecture, remplacement (ancien objet supprimé), suppression", async () => {
      const first = await recruiter("recruiterA", "put", "company/logo")
        .attach("file", png(200, 200), { filename: "logo.png", contentType: "image/png" })
        .expect(200);
      expect(first.body.company.logo).toMatchObject({
        mimeType: "image/png",
        width: 200,
        height: 200,
      });
      const key = async () =>
        (
          await sql().query<{ logo_key: string | null }>(
            "SELECT logo_key FROM companies WHERE name = 'Entreprise A modifiée'",
          )
        ).rows[0]?.logo_key ?? null;
      const firstKey = await key();
      expect(
        (await binary(recruiter("recruiterA", "get", "company/logo")).expect(200)).body,
      ).toEqual(png(200, 200));
      await recruiter("recruiterA", "put", "company/logo")
        .attach("file", jpeg(300, 300), { filename: "logo.jpg", contentType: "image/jpeg" })
        .expect(200);
      expect(await key()).not.toBe(firstKey);
      expect(await store().inner.get(firstKey ?? "")).toBeNull();
      await recruiter("recruiterB", "get", "company/logo").expect(404);
      const secondKey = await key();
      await recruiter("recruiterA", "delete", "company/logo").expect(204);
      expect(await store().inner.get(secondKey ?? "")).toBeNull();
      await recruiter("recruiterA", "get", "company/logo").expect(404);
      await recruiter("recruiterA", "delete", "company/logo").expect(404);
    });
  });

  describe("offres", () => {
    let draftId = "";
    // Explicit finite test setting, not a production/default business value.
    beforeAll(async () => {
      await sql().query("UPDATE recruiter_settings SET unverified_max_open_offers = 100");
    });

    it("création en brouillon : invisible des candidats ; critères obligatoires et souhaités", async () => {
      const job = await createJob("recruiterA", "Développeur test");
      draftId = job.id;
      const detail = (await recruiter("recruiterA", "get", `jobs/${draftId}`).expect(200)).body.job;
      expect(detail).toMatchObject({
        status: "DRAFT",
        open: false,
        skills: [{ id: ref["TEST_SKILL"], required: true }],
        languages: [{ id: ref["qaa"], minLevel: "FLUENT", required: false }],
        missingForPublication: [],
        applications: { total: 0 },
      });
      expect(await feedTitles("alice")).not.toContain("Développeur test");
    });

    it("publication : champs exigés, date limite future ; offre visible des candidats (3.F)", async () => {
      const incomplete = await createJob("recruiterA", "Incomplète", {
        occupationId: null,
        cityId: null,
      });
      expect(incomplete).toMatchObject({ status: "DRAFT" });
      const refused = await recruiter("recruiterA", "post", `jobs/${incomplete.id}/publish`).expect(
        409,
      );
      expect(errorsOf(refused)).toEqual([
        { path: "occupationId", code: "required" },
        { path: "cityId", code: "required" },
      ]);
      const expired = await createJob("recruiterA", "Expirée", {
        closesAt: new Date(Date.now() - 60_000).toISOString(),
      });
      const past = await recruiter("recruiterA", "post", `jobs/${expired.id}/publish`).expect(409);
      expect(errorsOf(past)).toEqual([{ path: "closesAt", code: "past" }]);

      const published = await recruiter("recruiterA", "post", `jobs/${draftId}/publish`).expect(
        200,
      );
      expect(published.body.job).toMatchObject({ status: "PUBLISHED", open: true });
      expect(published.body.job.publishedAt).toEqual(expect.any(String));
      expect(await feedTitles("alice")).toContain("Développeur test");
      await recruiter("recruiterA", "post", `jobs/${draftId}/publish`).expect(409);
    });

    it("modification d'une offre publiée : visible des candidats ; elle doit rester complète", async () => {
      await recruiter("recruiterA", "put", `jobs/${draftId}`)
        .send(jobInput("Développeur test (modifiée)"))
        .expect(200);
      expect(await feedTitles("alice")).toContain("Développeur test (modifiée)");
      const incomplete = await recruiter("recruiterA", "put", `jobs/${draftId}`)
        .send(jobInput("x", { contractTypeId: null }))
        .expect(409);
      expect(errorsOf(incomplete)).toEqual([{ path: "contractTypeId", code: "required" }]);
      for (const forged of ["companyId", "status", "publishedAt"]) {
        await recruiter("recruiterA", "put", `jobs/${draftId}`)
          .send({ ...jobInput("x"), [forged]: UNKNOWN })
          .expect(400);
      }
    });

    it("pause, reprise, clôture, archivage : transitions contrôlées et visibles des candidats", async () => {
      const id = await publish("recruiterA", "Cycle de vie");
      await recruiter("recruiterA", "post", `jobs/${id}/pause`).expect(200);
      expect(await feedTitles("alice")).not.toContain("Cycle de vie");
      const apply = await candidate("alice", "post", "applications")
        .send({ jobOfferId: id, videoCvId: videoOf.alice })
        .expect(409);
      expect(errorsOf(apply)).toEqual([{ path: "jobOfferId", code: "job_unavailable" }]);
      await recruiter("recruiterA", "post", `jobs/${id}/pause`).expect(409);
      await recruiter("recruiterA", "post", `jobs/${id}/resume`).expect(200);
      expect(await feedTitles("alice")).toContain("Cycle de vie");
      await recruiter("recruiterA", "post", `jobs/${id}/archive`).expect(409);
      await recruiter("recruiterA", "post", `jobs/${id}/close`).expect(200);
      expect(await feedTitles("alice")).not.toContain("Cycle de vie");
      await recruiter("recruiterA", "put", `jobs/${id}`).send(jobInput("x")).expect(409);
      await recruiter("recruiterA", "post", `jobs/${id}/resume`).expect(409);
      const archived = await recruiter("recruiterA", "post", `jobs/${id}/archive`).expect(200);
      expect(archived.body.job).toMatchObject({ status: "ARCHIVED", open: false });
      expect(archived.body.job.closedAt).toEqual(expect.any(String));
    });

    it("duplication : nouveau brouillon, mêmes champs et critères", async () => {
      const copy = await recruiter("recruiterA", "post", `jobs/${draftId}/duplicate`).expect(201);
      expect(copy.body.job).toMatchObject({
        status: "DRAFT",
        title: "Développeur test (modifiée)",
        skills: [{ id: ref["TEST_SKILL"], required: true }],
        applications: { total: 0 },
        publishedAt: null,
      });
      expect(copy.body.job.id).not.toBe(draftId);
    });

    it("liste : offres de l'entreprise seulement, filtre de statut, pagination", async () => {
      const all = (await recruiter("recruiterA", "get", "jobs?limit=50").expect(200)).body
        .items as {
        id: string;
        status: string;
      }[];
      expect(all.length).toBeGreaterThanOrEqual(5);
      const drafts = (await recruiter("recruiterA", "get", "jobs?status=DRAFT").expect(200)).body
        .items as { status: string }[];
      expect(drafts.every((item) => item.status === "DRAFT")).toBe(true);
      const page = await recruiter("recruiterA", "get", "jobs?limit=2").expect(200);
      expect(page.body.items).toHaveLength(2);
      const next = await recruiter(
        "recruiterA",
        "get",
        `jobs?limit=50&cursor=${page.body.nextCursor as string}`,
      ).expect(200);
      expect(next.body.items).toHaveLength(all.length - 2);
      expect((await recruiter("recruiterB", "get", "jobs").expect(200)).body.items).toEqual([]);
      await recruiter("recruiterA", "get", `jobs?companyId=${UNKNOWN}`).expect(400);
    });

    it("isolation : le recruteur B ne lit ni ne modifie les offres de A (404) ; identifiant inconnu : 404", async () => {
      for (const [method, path] of [
        ["get", `jobs/${draftId}`],
        ["put", `jobs/${draftId}`],
        ["post", `jobs/${draftId}/pause`],
        ["post", `jobs/${draftId}/close`],
        ["post", `jobs/${draftId}/duplicate`],
        ["get", `jobs/${draftId}/applications`],
        ["get", `jobs/${draftId}/applications/export`],
        ["get", `jobs/${UNKNOWN}`],
      ] as const) {
        await recruiter("recruiterB", method, path).send(jobInput("x")).expect(404);
      }
      await recruiter("recruiterA", "get", "jobs/pas-un-uuid").expect(400);
      expect(
        (await recruiter("recruiterA", "get", `jobs/${draftId}`).expect(200)).body.job.status,
      ).toBe("PUBLISHED");
    });

    it("entreprise non vérifiée : plafond réglable des offres ouvertes ; levé une fois vérifiée", async () => {
      await sql().query("UPDATE recruiter_settings SET unverified_max_open_offers = NULL");
      const blocked = await createJob("recruiterB", "Unconfigured limit test");
      const rejected = await recruiter("recruiterB", "post", `jobs/${blocked.id}/publish`).expect(
        409,
      );
      expect(errorsOf(rejected)).toEqual([
        { path: "company", code: "publication_limit_unconfigured" },
      ]);
      await sql().query("UPDATE recruiter_settings SET unverified_max_open_offers = 0");
      expect(
        errorsOf(await recruiter("recruiterB", "post", `jobs/${blocked.id}/publish`).expect(409)),
      ).toEqual([{ path: "company", code: "publication_limit" }]);
      await sql().query("UPDATE recruiter_settings SET unverified_max_open_offers = 1");
      const job = await createJob("recruiterB", "Offre B1");
      await recruiter("recruiterB", "post", `jobs/${job.id}/publish`).expect(200);
      const second = await createJob("recruiterB", "Offre B2");
      const limited = await recruiter("recruiterB", "post", `jobs/${second.id}/publish`).expect(
        409,
      );
      expect(errorsOf(limited)).toEqual([{ path: "company", code: "publication_limit" }]);
      expect(
        (await recruiter("recruiterB", "get", "company").expect(200)).body.company.publication,
      ).toEqual({ openOffers: 1, unverifiedMaxOpenOffers: 1 });
      await sql().query(
        "UPDATE companies SET verification_status = 'VERIFIED', verified_at = now() WHERE name = 'Entreprise B'",
      );
      await recruiter("recruiterB", "post", `jobs/${second.id}/publish`).expect(200);
      await sql().query("UPDATE recruiter_settings SET unverified_max_open_offers = NULL");
      const verified = await createJob("recruiterB", "Verified with unconfigured cap");
      await recruiter("recruiterB", "post", `jobs/${verified.id}/publish`).expect(200);
      await sql().query("UPDATE recruiter_settings SET unverified_max_open_offers = 100");
    });
  });

  describe("candidatures reçues", () => {
    let jobId = "";
    let aliceApp = "";
    let bobApp = "";

    beforeAll(async () => {
      jobId = await publish("recruiterA", "Poste avec candidatures");
      aliceApp = (
        await candidate("alice", "post", "applications")
          .send({ jobOfferId: jobId, videoCvId: videoOf.alice, attachCv: true })
          .expect(201)
      ).body.application.id as string;
      bobApp = (
        await candidate("bob", "post", "applications")
          .send({ jobOfferId: jobId, videoCvId: videoOf.bob })
          .expect(201)
      ).body.application.id as string;
    });

    it("liste par offre : candidatures de l'offre, profil résumé, transitions permises", async () => {
      const list = await recruiter("recruiterA", "get", `jobs/${jobId}/applications`).expect(200);
      expect(list.body.items).toHaveLength(2);
      const alice = (list.body.items as { id: string }[]).find((item) => item.id === aliceApp);
      expect(alice).toMatchObject({
        status: "SENT",
        job: { id: jobId, title: "Poste avec candidatures" },
        candidate: { firstName: "Alice", lastName: "Test", headline: "=SOMME(1;2)" },
        videoCv: { title: "Vidéo de alice" },
        hasCv: true,
        allowedStatuses: ["VIEWED", "SHORTLISTED", "INTERVIEW", "HIRED", "REJECTED"],
      });
      expect(JSON.stringify(list.body)).not.toContain(accounts.alice.userId);
      expect(JSON.stringify(list.body)).not.toContain("alice.recruteur@example.com");
      const filtered = await recruiter(
        "recruiterA",
        "get",
        `jobs/${jobId}/applications?status=VIEWED`,
      ).expect(200);
      expect(filtered.body.items).toEqual([]);
      const job = (await recruiter("recruiterA", "get", `jobs/${jobId}`).expect(200)).body.job;
      expect(job.applications).toMatchObject({ total: 2, byStatus: { SENT: 2, VIEWED: 0 } });
    });

    it("détail : profil complet (même masqué, §6.4), « consultée » à l'ouverture, visible du candidat", async () => {
      const detail = (await recruiter("recruiterA", "get", `applications/${aliceApp}`).expect(200))
        .body.application;
      expect(detail).toMatchObject({
        status: "VIEWED",
        profile: {
          profile: { firstName: "Alice", city: { id: ref["TEST_CITY"] } },
          hasPhoto: false,
          skills: [{ id: ref["TEST_SKILL"] }],
        },
        video: { title: "Vidéo de alice", mimeType: "video/mp4" },
        cv: { filename: "CV Alice.pdf" },
        notes: [],
      });
      expect(detail.profile.profile.visibility).toBeUndefined();
      expect(detail.history).toEqual([
        { from: null, to: "SENT", at: expect.any(String) as string, by: "CANDIDATE" },
        { from: "SENT", to: "VIEWED", at: expect.any(String) as string, by: "COMPANY" },
      ]);
      // Les deux parties voient le bon statut (§15).
      const seen = (await candidate("alice", "get", `applications/${aliceApp}`).expect(200)).body
        .application;
      expect(seen.status).toBe("VIEWED");
      expect(seen.notes).toBeUndefined();
    });

    it("statuts : transitions permises vers l'avant, finales ensuite ; retrait et envoi réservés au candidat", async () => {
      for (const status of ["SHORTLISTED", "INTERVIEW", "HIRED"]) {
        const response = await recruiter("recruiterA", "post", `applications/${aliceApp}/status`)
          .send({ status })
          .expect(200);
        expect(response.body.application.status).toBe(status);
      }
      const final = await recruiter("recruiterA", "post", `applications/${aliceApp}/status`)
        .send({ status: "REJECTED" })
        .expect(409);
      expect(errorsOf(final)).toEqual([{ path: "status", code: "invalid_transition" }]);
      for (const status of ["SENT", "WITHDRAWN", "ACCEPTED"]) {
        await recruiter("recruiterA", "post", `applications/${aliceApp}/status`)
          .send({ status })
          .expect(400);
      }
      expect(
        (await candidate("alice", "get", `applications/${aliceApp}`).expect(200)).body.application
          .status,
      ).toBe("HIRED");
      const history = (await recruiter("recruiterA", "get", `applications/${aliceApp}`).expect(200))
        .body.application.history as { to: string; by: string }[];
      expect(history.map((entry) => `${entry.to}:${entry.by}`)).toEqual([
        "SENT:CANDIDATE",
        "VIEWED:COMPANY",
        "SHORTLISTED:COMPANY",
        "INTERVIEW:COMPANY",
        "HIRED:COMPANY",
      ]);
    });

    it("notes internes : ajoutées par l'entreprise, jamais visibles du candidat", async () => {
      const response = await recruiter("recruiterA", "post", `applications/${aliceApp}/notes`)
        .send({ body: "Très bon entretien.\nÀ rappeler." })
        .expect(201);
      expect(response.body.application.notes).toEqual([
        {
          id: expect.any(String) as string,
          body: "Très bon entretien.\nÀ rappeler.",
          author: { firstName: "Rita", lastName: "Recrute" },
          mine: true,
          createdAt: expect.any(String) as string,
        },
      ]);
      await recruiter("recruiterA", "post", `applications/${aliceApp}/notes`)
        .send({ body: " " })
        .expect(400);
      const seen = await candidate("alice", "get", `applications/${aliceApp}`).expect(200);
      expect(JSON.stringify(seen.body)).not.toContain("Très bon entretien");
    });

    it("fichiers envoyés : vidéo (200 et 206), miniature, CV PDF, photo ; privés et limités à l'entreprise", async () => {
      const row = (
        await sql().query<{ video_key: string; cv_key: string }>(
          "SELECT video_key, cv_key FROM applications WHERE id = $1",
          [aliceApp],
        )
      ).rows[0];
      const video = await store().inner.get(row?.video_key ?? "");
      const full = await binary(
        recruiter("recruiterA", "get", `applications/${aliceApp}/video`),
      ).expect(200);
      expect(full.body).toEqual(video);
      expect(full.headers["cache-control"]).toBe("private, no-store");
      const part = await binary(
        recruiter("recruiterA", "get", `applications/${aliceApp}/video`).set("Range", "bytes=0-9"),
      ).expect(206);
      expect(part.body).toEqual(video?.subarray(0, 10));
      expect(part.headers["content-range"]).toBe(`bytes 0-9/${String(video?.length)}`);
      await recruiter("recruiterA", "get", `applications/${aliceApp}/thumbnail`).expect(200);
      const cv = await binary(recruiter("recruiterA", "get", `applications/${aliceApp}/cv`)).expect(
        200,
      );
      expect(cv.body).toEqual(await store().inner.get(row?.cv_key ?? ""));
      expect(cv.headers["content-disposition"]).toContain("CV%20Alice.pdf");
      await recruiter("recruiterA", "get", `applications/${bobApp}/cv`).expect(404);
      await recruiter("recruiterA", "get", `applications/${aliceApp}/photo`).expect(404);
      await candidate("alice", "put", "profile/photo")
        .attach("file", jpeg(300, 300), { filename: "photo.jpg", contentType: "image/jpeg" })
        .expect(200);
      await recruiter("recruiterA", "get", `applications/${aliceApp}/photo`).expect(200);
    });

    it("isolation : le recruteur B n'accède à aucune candidature de A ; le candidat non plus", async () => {
      const routes: [Method, string, Record<string, string> | undefined][] = [
        ["get", `applications/${aliceApp}`, undefined],
        ["post", `applications/${aliceApp}/status`, { status: "REJECTED" }],
        ["post", `applications/${aliceApp}/notes`, { body: "note" }],
        ["get", `applications/${aliceApp}/video`, undefined],
        ["get", `applications/${aliceApp}/thumbnail`, undefined],
        ["get", `applications/${aliceApp}/cv`, undefined],
        ["get", `applications/${aliceApp}/photo`, undefined],
        ["get", `applications/${UNKNOWN}`, undefined],
      ];
      for (const [method, path, body] of routes) {
        const call = (who: Name) => {
          const test = recruiter(who, method, path);
          return body === undefined ? test : test.send(body);
        };
        await call("recruiterB").expect(404);
        await call("alice").expect(403);
      }
      expect(
        (await recruiter("recruiterA", "get", `applications/${aliceApp}`).expect(200)).body
          .application.status,
      ).toBe("HIRED");
      const { rows } = await sql().query("SELECT 1 FROM application_notes WHERE body = 'note'");
      expect(rows).toEqual([]);
    });

    it("candidature retirée : statut visible, profil et fichiers plus communiqués, plus de transition", async () => {
      await candidate("bob", "post", `applications/${bobApp}/withdraw`).expect(200);
      const detail = (await recruiter("recruiterA", "get", `applications/${bobApp}`).expect(200))
        .body.application;
      expect(detail).toMatchObject({
        status: "WITHDRAWN",
        candidate: null,
        profile: null,
        allowedStatuses: [],
      });
      expect(detail.history.at(-1)).toMatchObject({ to: "WITHDRAWN", by: "CANDIDATE" });
      await recruiter("recruiterA", "get", `applications/${bobApp}/video`).expect(404);
      await recruiter("recruiterA", "post", `applications/${bobApp}/status`)
        .send({ status: "REJECTED" })
        .expect(409);
    });

    it("export CSV : candidatures non retirées, sans coordonnées, formules neutralisées", async () => {
      const response = await recruiter(
        "recruiterA",
        "get",
        `jobs/${jobId}/applications/export`,
      ).expect(200);
      expect(response.headers["content-type"]).toContain("text/csv");
      expect(response.headers["content-disposition"]).toContain("attachment");
      const text = response.text as string;
      expect(text.charCodeAt(0)).toBe(0xfeff);
      const lines = text.slice(1).trim().split("\r\n");
      expect(lines[0]).toBe(
        "candidature,prenom,nom,titre,ville,statut,date_candidature,cv_video,cv_pdf",
      );
      expect(lines).toHaveLength(2);
      expect(lines[1]).toContain(
        `"${aliceApp}","Alice","Test","'=SOMME(1;2)","Ville test","HIRED"`,
      );
      expect(response.text).not.toContain("example.com");
      expect(response.text).not.toContain("Bob");
    });
  });
});
