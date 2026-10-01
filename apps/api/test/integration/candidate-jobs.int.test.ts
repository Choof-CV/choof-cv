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
import { CandidateMediaService } from "../../src/candidate-profile/candidate-media.service.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4, pdf } from "../media-fixtures.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Offres, favoris et candidatures (Lot 3.F) : API + PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES.
// Entreprise, offres, référentiels, comptes et fichiers : données de TEST uniquement (codes TEST_*, example.com,
// fichiers synthétiques), jamais dans la base de développement.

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
type Name = "alice" | "bob" | "carol" | "dave" | "recruiter";
type Method = "get" | "post" | "put" | "delete";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const FORGED_KEYS = ["candidateId", "userId", "ownerId", "profileOwnerId"];

interface JobInput {
  title: string;
  status?: "DRAFT" | "PUBLISHED" | "PAUSED" | "CLOSED" | "ARCHIVED";
  description?: string;
  missions?: string | null;
  occupation?: string;
  sector?: string;
  city?: string;
  contract?: string;
  minExperienceYears?: number | null;
  remote?: boolean;
  mobility?: boolean;
  /** Publication il y a N minutes (ordre du fil). */
  publishedMinutesAgo?: number;
  closesAt?: Date | null;
}

describe("offres, favoris et candidatures du candidat (API + PostgreSQL + S3, Testcontainers)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: ObservedStorage | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const jobs: Record<string, string> = {};
  const videoOf: Partial<Record<Name, string>> = {};
  let companyId = "";
  const baseTime = Date.now();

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
  const auth = (who: Name, test: request.Test) =>
    test.set("Authorization", `Bearer ${accounts[who].token}`);
  const api = (who: Name, method: Method, path: string) =>
    auth(who, request(server())[method](`/v1/candidate/${path}`));
  const errorsOf = (response: request.Response) =>
    (response.body.errors as { path: string; code: string }[] | undefined) ?? [];
  const titles = (response: request.Response) =>
    (response.body.items as { title: string }[]).map((item) => item.title);
  const feed = async (who: Name, query = "") =>
    (await api(who, "get", `jobs${query}`).expect(200)) as request.Response;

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
  const insert = async (table: string, values: Record<string, unknown>): Promise<string> => {
    const columns = Object.keys(values);
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    const id = rows[0]?.id ?? "";
    if (typeof values["code"] === "string") ref[values["code"]] = id;
    return id;
  };
  const job = async (key: string, input: JobInput) => {
    const status = input.status ?? "PUBLISHED";
    const published =
      status === "DRAFT" ? null : new Date(baseTime - (input.publishedMinutesAgo ?? 1) * 60_000);
    jobs[key] = await insert("job_offers", {
      company_id: companyId,
      title: input.title,
      description: input.description ?? "Description de test.",
      missions: input.missions ?? null,
      occupation_id: input.occupation === undefined ? null : ref[input.occupation],
      sector_id: input.sector === undefined ? null : ref[input.sector],
      city_id: input.city === undefined ? null : ref[input.city],
      contract_type_id: input.contract === undefined ? null : ref[input.contract],
      min_experience_years: input.minExperienceYears ?? null,
      remote_possible: input.remote ?? false,
      requires_mobility: input.mobility ?? false,
      status,
      published_at: published,
      closes_at: input.closesAt ?? null,
      closed_at: status === "CLOSED" ? new Date(baseTime) : null,
      archived_at: status === "ARCHIVED" ? new Date(baseTime) : null,
    });
  };
  const setJobStatus = (key: string, status: "PAUSED" | "CLOSED" | "PUBLISHED") =>
    sql().query(
      `UPDATE job_offers SET status = $2, closed_at = CASE WHEN $2 = 'CLOSED' THEN now() ELSE closed_at END
       WHERE id = $1`,
      [jobs[key], status],
    );

  /** CV vidéo PUBLIÉ du candidat (envoi, traitement, métadonnées, publication). */
  const publishedVideo = async (who: Name, publish = true): Promise<string> => {
    const created = await api(who, "post", "video-cvs")
      .attach("video", mp4(), { filename: "video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "miniature.jpg", contentType: "image/jpeg" })
      .expect(201);
    const id = created.body.videoCv.id as string;
    await app?.get(CandidateVideoService).processPending(0);
    await api(who, "put", `video-cvs/${id}/metadata`)
      .send({
        title: `Vidéo de ${who}`,
        occupationId: ref["TEST_OCC_DEV"],
        skillIds: [ref["TEST_SKILL_A"]],
      })
      .expect(200);
    if (publish) await api(who, "post", `video-cvs/${id}/publish`).expect(200);
    return id;
  };
  const uploadCv = (who: Name, bytes: Buffer, filename: string) =>
    api(who, "put", "profile/cv")
      .attach("file", bytes, { filename, contentType: "application/pdf" })
      .expect(200);
  const applicationRow = async (id: string) =>
    (
      await sql().query<{
        user_id: string;
        video_cv_id: string | null;
        video_key: string;
        thumbnail_key: string;
        cv_key: string | null;
      }>(
        "SELECT user_id, video_cv_id, video_key, thumbnail_key, cv_key FROM applications WHERE id = $1",
        [id],
      )
    ).rows[0];
  const videoKeys = async (id: string) =>
    (
      await sql().query<{ video_key: string; thumbnail_key: string }>(
        "SELECT video_key, thumbnail_key FROM video_cvs WHERE id = $1",
        [id],
      )
    ).rows[0];
  const cvKey = async (who: Name) =>
    (
      await sql().query<{ storage_key: string }>(
        "SELECT storage_key FROM candidate_media WHERE user_id = $1 AND purpose = 'CV_PDF'",
        [accounts[who].userId],
      )
    ).rows[0]?.storage_key;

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
    accounts.alice = await signUp("alice.jobs@example.com", "CANDIDATE");
    accounts.bob = await signUp("bob.jobs@example.com", "CANDIDATE");
    accounts.carol = await signUp("carol.jobs@example.com", "CANDIDATE");
    accounts.dave = await signUp("dave.jobs@example.com", "CANDIDATE");
    accounts.recruiter = await signUp("recruteur.jobs@example.com", "RECRUITER");
    for (const who of ["alice", "bob", "dave"] as const) {
      await api(who, "put", "profile")
        .send({ firstName: who, lastName: "Test", visibility: "ON_APPLICATION_ONLY" })
        .expect(200);
    }

    // Référentiels de TEST (la base de développement n'est jamais utilisée).
    await insert("regions", { code: "TEST_REGION", label_fr: "Région test", label_ar: "جهة" });
    await insert("regions", { code: "TEST_REGION_B", label_fr: "Région test B", label_ar: "جهة" });
    for (const [code, region] of [
      ["TEST_CITY_A", "TEST_REGION"],
      ["TEST_CITY_B", "TEST_REGION_B"],
    ] as const) {
      await insert("cities", {
        code,
        label_fr: `Ville ${code}`,
        label_ar: "مدينة",
        region_id: ref[region],
        latitude: 33.5,
        longitude: -7.6,
      });
    }
    await insert("contract_types", { code: "TEST_CDI", label_fr: "CDI test", label_ar: "عقد" });
    await insert("contract_types", { code: "TEST_CDD", label_fr: "CDD test", label_ar: "عقد" });
    await insert("sectors", { code: "TEST_SECTOR", label_fr: "Secteur test", label_ar: "قطاع" });
    await insert("occupations", {
      code: "TEST_FAMILY",
      label_fr: "Famille test",
      label_ar: "عائلة",
      kind: "FAMILY",
    });
    for (const [code, label] of [
      ["TEST_OCC_DEV", "Métier développement test"],
      ["TEST_OCC_SALES", "Métier vente test"],
    ] as const) {
      await insert("occupations", {
        code,
        label_fr: label,
        label_ar: "مهنة",
        kind: "OCCUPATION",
        parent_id: ref["TEST_FAMILY"],
        parent_kind: "FAMILY",
      });
    }
    await insert("skills", {
      code: "TEST_SKILL_A",
      label_fr: "Compétence test A",
      label_ar: "مهارة",
      status: "APPROVED",
    });
    await insert("languages", { code: "qaa", label_fr: "Langue test", label_ar: "لغة" });

    companyId = await insert("companies", { name: "Entreprise Test" });
    await sql().query("INSERT INTO company_members (company_id, user_id) VALUES ($1, $2)", [
      companyId,
      accounts.recruiter.userId,
    ]);
    await job("dev", {
      title: "Développeur web",
      description: "Application mobile en React.",
      occupation: "TEST_OCC_DEV",
      sector: "TEST_SECTOR",
      city: "TEST_CITY_A",
      contract: "TEST_CDI",
      minExperienceYears: 2,
      remote: true,
      mobility: true,
      publishedMinutesAgo: 10,
    });
    await sql().query(
      "INSERT INTO job_offer_skills (job_offer_id, skill_id, is_required) VALUES ($1, $2, true)",
      [jobs["dev"], ref["TEST_SKILL_A"]],
    );
    await sql().query(
      "INSERT INTO job_offer_languages (job_offer_id, language_id, min_level, is_required) VALUES ($1, $2, 'FLUENT', false)",
      [jobs["dev"], ref["qaa"]],
    );
    await job("sales", {
      title: "Vendeur en boutique",
      missions: "Accueil des clients.",
      occupation: "TEST_OCC_SALES",
      city: "TEST_CITY_B",
      contract: "TEST_CDD",
      minExperienceYears: 0,
      publishedMinutesAgo: 20,
    });
    await job("accounting", {
      title: "Comptable",
      city: "TEST_CITY_A",
      contract: "TEST_CDI",
      publishedMinutesAgo: 30,
    });
    // Même date de publication : l'identifiant départage (ordre total, sans doublon entre les pages).
    await job("tieA", { title: "Offre ex aequo A", publishedMinutesAgo: 40 });
    await job("tieB", { title: "Offre ex aequo B", publishedMinutesAgo: 40 });
    await job("draft", { title: "Brouillon confidentiel", status: "DRAFT" });
    await job("paused", { title: "Offre en pause", status: "PAUSED" });
    await job("closed", { title: "Offre clôturée", status: "CLOSED" });
    await job("archived", { title: "Offre archivée", status: "ARCHIVED" });
    await job("expired", { title: "Offre expirée", closesAt: new Date(baseTime - 60_000) });
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  const OPEN_TITLES = [
    "Développeur web",
    "Vendeur en boutique",
    "Comptable",
    "Offre ex aequo A",
    "Offre ex aequo B",
  ];

  describe("accès", () => {
    const routes: [Method, string][] = [
      ["get", "jobs"],
      ["get", `jobs/${UNKNOWN}`],
      ["get", "favorites"],
      ["post", `favorites/${UNKNOWN}`],
      ["delete", `favorites/${UNKNOWN}`],
      ["get", "applications"],
      ["post", "applications"],
      ["get", `applications/${UNKNOWN}`],
      ["post", `applications/${UNKNOWN}/withdraw`],
    ];

    it("sans session : 401 sur toutes les routes", async () => {
      for (const [method, path] of routes) {
        await request(server())[method](`/v1/candidate/${path}`).expect(401);
      }
    });

    it("recruteur : 403 sur toutes les routes candidat", async () => {
      for (const [method, path] of routes) {
        await api("recruiter", method, path).expect(403);
      }
    });
  });

  describe("offres : fil, recherche, filtres", () => {
    it("fil : uniquement les offres disponibles, les plus récentes d'abord", async () => {
      const response = await feed("alice");
      expect(titles(response).slice(0, 3)).toEqual(OPEN_TITLES.slice(0, 3));
      expect([...titles(response)].sort()).toEqual([...OPEN_TITLES].sort());
      expect(response.body.nextCursor).toBeNull();
      expect(response.headers["cache-control"]).toBe("private, no-store");
      const dev = (response.body.items as Record<string, unknown>[])[0];
      expect(dev).toEqual({
        id: jobs["dev"],
        title: "Développeur web",
        company: { id: companyId, name: "Entreprise Test" },
        city: {
          id: ref["TEST_CITY_A"],
          code: "TEST_CITY_A",
          labelFr: "Ville TEST_CITY_A",
          labelAr: "مدينة",
          regionId: ref["TEST_REGION"],
        },
        contractType: {
          id: ref["TEST_CDI"],
          code: "TEST_CDI",
          labelFr: "CDI test",
          labelAr: "عقد",
        },
        minExperienceYears: 2,
        remotePossible: true,
        requiresMobility: true,
        publishedAt: expect.any(String) as string,
        closesAt: null,
        availability: "OPEN",
        isFavorite: false,
        application: null,
      });
    });

    it("brouillon, pause, clôturée, archivée et date limite passée : jamais dans le fil ni la recherche", async () => {
      const hidden = ["Brouillon", "pause", "clôturée", "archivée", "expirée"];
      for (const q of hidden) {
        expect(titles(await feed("alice", `?q=${encodeURIComponent(q)}`)), q).toEqual([]);
      }
    });

    it("mot-clé : intitulé, description, missions, entreprise, métier ; casse, accents", async () => {
      expect(titles(await feed("alice", "?q=REACT"))).toEqual(["Développeur web"]);
      expect(titles(await feed("alice", "?q=developpeur"))).toEqual(["Développeur web"]);
      expect(titles(await feed("alice", "?q=vendeur"))).toEqual(["Vendeur en boutique"]);
      expect(titles(await feed("alice", "?q=clients"))).toEqual(["Vendeur en boutique"]);
      expect(titles(await feed("alice", "?q=vente%20test"))).toEqual(["Vendeur en boutique"]);
      expect(titles(await feed("alice", "?q=entreprise%20test")).length).toBe(5);
      expect(titles(await feed("alice", "?q=aucune%20offre"))).toEqual([]);
    });

    it("filtres métier (et famille), ville, région, contrat, expérience, télétravail", async () => {
      const q = (query: string) => feed("alice", `?${query}`).then(titles);
      expect(await q(`occupationId=${ref["TEST_OCC_DEV"]}`)).toEqual(["Développeur web"]);
      expect(await q(`occupationId=${ref["TEST_FAMILY"]}`)).toEqual([
        "Développeur web",
        "Vendeur en boutique",
      ]);
      expect(await q(`cityId=${ref["TEST_CITY_A"]}`)).toEqual(["Développeur web", "Comptable"]);
      expect(await q(`regionId=${ref["TEST_REGION_B"]}`)).toEqual(["Vendeur en boutique"]);
      expect(await q(`contractTypeId=${ref["TEST_CDD"]}`)).toEqual(["Vendeur en boutique"]);
      // Débutant : exigence 0, ou aucune exigence précisée.
      expect((await q("maxExperienceYears=0")).sort()).toEqual(
        ["Comptable", "Offre ex aequo A", "Offre ex aequo B", "Vendeur en boutique"].sort(),
      );
      expect((await q("maxExperienceYears=2")).length).toBe(5);
      expect(await q("remote=true")).toEqual(["Développeur web"]);
      expect(
        await q(`cityId=${ref["TEST_CITY_A"]}&contractTypeId=${ref["TEST_CDI"]}&q=compta`),
      ).toEqual(["Comptable"]);
      // État vide : aucune offre, aucune page suivante.
      const empty = await feed("alice", `?cityId=${ref["TEST_CITY_B"]}&remote=true`);
      expect(empty.body).toEqual({ items: [], nextCursor: null });
      expect(await q(`occupationId=${UNKNOWN}`)).toEqual([]);
    });

    it("pagination : pages complètes, ordre déterministe, aucun doublon, aucune offre perdue", async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const query: string = cursor === null ? "?limit=2" : `?limit=2&cursor=${cursor}`;
        const response = await feed("alice", query);
        seen.push(...(response.body.items as { id: string }[]).map((item) => item.id));
        cursor = response.body.nextCursor as string | null;
        pages += 1;
        // Une offre publiée pendant la lecture ne décale pas les pages suivantes.
        if (pages === 1)
          await job("late", { title: "Offre publiée pendant la lecture", publishedMinutesAgo: 0 });
      } while (cursor !== null && pages < 10);
      expect(pages).toBe(3);
      expect(new Set(seen).size).toBe(seen.length);
      const all = (await feed("alice", "?limit=50")).body.items as { id: string }[];
      expect(seen).toEqual(all.map((item) => item.id).filter((id) => id !== jobs["late"]));
      await sql().query(
        "UPDATE job_offers SET status = 'ARCHIVED', archived_at = now() WHERE id = $1",
        [jobs["late"]],
      );
    });

    it("paramètres invalides ou inconnus (dont un identifiant de candidat) : 400", async () => {
      for (const query of [
        "?limit=0",
        "?limit=51",
        "?cursor=forge",
        "?q=a",
        "?maxExperienceYears=-1",
        "?remote=peut-etre",
        ...FORGED_KEYS.map((key) => `?${key}=${accounts.bob.userId}`),
      ]) {
        const response = await api("alice", "get", `jobs${query}`).expect(400);
        expect(response.body.code, query).toBe("VALIDATION_FAILED");
      }
    });

    it("détail : informations complètes de l'offre", async () => {
      const response = await api("alice", "get", `jobs/${jobs["dev"]}`).expect(200);
      expect(response.body.job).toMatchObject({
        id: jobs["dev"],
        title: "Développeur web",
        description: "Application mobile en React.",
        missions: null,
        occupation: { id: ref["TEST_OCC_DEV"], code: "TEST_OCC_DEV" },
        sector: { id: ref["TEST_SECTOR"], code: "TEST_SECTOR" },
        skills: [{ id: ref["TEST_SKILL_A"], code: "TEST_SKILL_A", required: true }],
        languages: [{ id: ref["qaa"], code: "qaa", minLevel: "FLUENT", required: false }],
        availability: "OPEN",
        isFavorite: false,
        application: null,
      });
    });

    it("détail : offre inexistante, brouillon ou non disponible sans lien avec le candidat → 404", async () => {
      for (const key of ["draft", "paused", "closed", "archived", "expired"]) {
        await api("alice", "get", `jobs/${jobs[key] ?? ""}`).expect(404);
      }
      await api("alice", "get", `jobs/${UNKNOWN}`).expect(404);
      await api("alice", "get", "jobs/pas-un-uuid").expect(400);
    });
  });

  describe("favoris", () => {
    it("ajout (201), puis idempotent (200, même date) ; un seul favori en base", async () => {
      const first = await api("alice", "post", `favorites/${jobs["dev"]}`).expect(201);
      const again = await api("alice", "post", `favorites/${jobs["dev"]}`).expect(200);
      expect(again.body.favorite).toEqual(first.body.favorite);
      const { rows } = await sql().query(
        "SELECT user_id FROM candidate_job_favorites WHERE job_offer_id = $1",
        [jobs["dev"]],
      );
      expect(rows).toEqual([{ user_id: accounts.alice.userId }]);
      // Unicité garantie par la base (clé primaire candidat + offre).
      await expectViolation(
        sql().query("INSERT INTO candidate_job_favorites (user_id, job_offer_id) VALUES ($1, $2)", [
          accounts.alice.userId,
          jobs["dev"],
        ]),
        SQLSTATE.unique,
        "candidate_job_favorites_pkey",
      );
    });

    it("lecture : favoris du candidat ; le fil et le détail indiquent le favori", async () => {
      const list = await api("alice", "get", "favorites").expect(200);
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0].job).toMatchObject({ id: jobs["dev"], isFavorite: true });
      expect(list.body.items[0].favoritedAt).toEqual(expect.any(String));
      const dev = ((await feed("alice")).body.items as { id: string; isFavorite: boolean }[]).find(
        (item) => item.id === jobs["dev"],
      );
      expect(dev?.isFavorite).toBe(true);
      expect(
        (await api("alice", "get", `jobs/${jobs["dev"]}`).expect(200)).body.job.isFavorite,
      ).toBe(true);
    });

    it("isolation A/B : B ne voit ni ne retire le favori de A ; son propre état reste distinct", async () => {
      expect((await api("bob", "get", "favorites").expect(200)).body).toEqual({
        items: [],
        nextCursor: null,
      });
      const bobView = (
        (await feed("bob")).body.items as { id: string; isFavorite: boolean }[]
      ).find((item) => item.id === jobs["dev"]);
      expect(bobView?.isFavorite).toBe(false);
      await api("bob", "delete", `favorites/${jobs["dev"]}`).expect(204);
      expect((await api("alice", "get", "favorites").expect(200)).body.items).toHaveLength(1);
      for (const key of FORGED_KEYS) {
        await api("bob", "get", `favorites?${key}=${accounts.alice.userId}`).expect(400);
      }
    });

    it("offre non disponible : 409 job_unavailable ; brouillon ou inconnue : 404 ; profil requis : 409", async () => {
      for (const key of ["paused", "closed", "archived", "expired"]) {
        const response = await api("alice", "post", `favorites/${jobs[key] ?? ""}`).expect(409);
        expect(errorsOf(response), key).toEqual([{ path: "jobOfferId", code: "job_unavailable" }]);
      }
      await api("alice", "post", `favorites/${jobs["draft"] ?? ""}`).expect(404);
      await api("alice", "post", `favorites/${UNKNOWN}`).expect(404);
      const noProfile = await api("carol", "post", `favorites/${jobs["dev"]}`).expect(409);
      expect(errorsOf(noProfile)).toEqual([{ path: "profile", code: "required" }]);
    });

    it("pagination des favoris ; une offre devenue indisponible reste listée et consultable", async () => {
      await api("alice", "post", `favorites/${jobs["sales"]}`).expect(201);
      const first = await api("alice", "get", "favorites?limit=1").expect(200);
      expect(first.body.items.map((item: { job: { id: string } }) => item.job.id)).toEqual([
        jobs["sales"],
      ]);
      const second = await api(
        "alice",
        "get",
        `favorites?limit=1&cursor=${first.body.nextCursor as string}`,
      ).expect(200);
      expect(second.body.items.map((item: { job: { id: string } }) => item.job.id)).toEqual([
        jobs["dev"],
      ]);
      expect(second.body.nextCursor).toBeNull();

      await setJobStatus("sales", "PAUSED");
      const favorites = await api("alice", "get", "favorites").expect(200);
      expect(favorites.body.items[0].job).toMatchObject({
        id: jobs["sales"],
        availability: "PAUSED",
      });
      expect(titles(await feed("alice"))).not.toContain("Vendeur en boutique");
      const detail = await api("alice", "get", `jobs/${jobs["sales"]}`).expect(200);
      expect(detail.body.job.availability).toBe("PAUSED");
      // Déjà enregistrée : l'ajout reste idempotent même si l'offre n'est plus disponible.
      await api("alice", "post", `favorites/${jobs["sales"]}`).expect(200);
      await api("bob", "get", `jobs/${jobs["sales"]}`).expect(404);
      await setJobStatus("sales", "PUBLISHED");
    });

    it("retrait (204), idempotent ; liste vide ensuite", async () => {
      for (const key of ["dev", "sales"]) {
        await api("alice", "delete", `favorites/${jobs[key] ?? ""}`).expect(204);
        await api("alice", "delete", `favorites/${jobs[key] ?? ""}`).expect(204);
      }
      await api("alice", "delete", `favorites/${UNKNOWN}`).expect(204);
      expect((await api("alice", "get", "favorites").expect(200)).body).toEqual({
        items: [],
        nextCursor: null,
      });
    });
  });

  describe("candidatures", () => {
    let aliceApplication = "";
    let aliceSalesApplication = "";
    let bobApplication = "";

    beforeAll(async () => {
      videoOf.alice = await publishedVideo("alice");
      videoOf.bob = await publishedVideo("bob");
      videoOf.dave = await publishedVideo("dave", false); // brouillon, non publié
      await uploadCv("alice", pdf(32), "CV Alice.pdf");
      await uploadCv("bob", pdf(16), "CV Bob.pdf");
    });

    const apply = (who: Name, body: Record<string, unknown>) =>
      api(who, "post", "applications").send(body);

    it("profil insuffisant (aucun profil) : 409 profile.required", async () => {
      const response = await apply("carol", { jobOfferId: jobs["dev"], videoCvId: UNKNOWN }).expect(
        409,
      );
      expect(errorsOf(response)).toEqual([{ path: "profile", code: "required" }]);
    });

    it("offre inconnue ou brouillon : 400 ; non disponible (pause, clôturée, archivée, expirée) : 409", async () => {
      for (const jobOfferId of [UNKNOWN, jobs["draft"]]) {
        const response = await apply("alice", { jobOfferId, videoCvId: videoOf.alice }).expect(400);
        expect(errorsOf(response)).toEqual([{ path: "jobOfferId", code: "not_found" }]);
      }
      for (const key of ["paused", "closed", "archived", "expired"]) {
        const response = await apply("alice", {
          jobOfferId: jobs[key],
          videoCvId: videoOf.alice,
        }).expect(409);
        expect(errorsOf(response), key).toEqual([{ path: "jobOfferId", code: "job_unavailable" }]);
      }
    });

    it("CV vidéo d'un autre candidat, inconnu ou forgé : 400 not_found (sans révéler son existence)", async () => {
      for (const videoCvId of [videoOf.bob, UNKNOWN]) {
        const response = await apply("alice", { jobOfferId: jobs["dev"], videoCvId }).expect(400);
        expect(errorsOf(response)).toEqual([{ path: "videoCvId", code: "not_found" }]);
      }
      await apply("alice", { jobOfferId: jobs["dev"], videoCvId: "pas-un-uuid" }).expect(400);
    });

    it("CV vidéo non publié : 409 not_published ; CV PDF demandé sans CV : 409 cv_missing", async () => {
      const draft = await apply("dave", {
        jobOfferId: jobs["dev"],
        videoCvId: videoOf.dave,
      }).expect(409);
      expect(errorsOf(draft)).toEqual([{ path: "videoCvId", code: "not_published" }]);
      await api("dave", "post", `video-cvs/${videoOf.dave ?? ""}/publish`).expect(200);
      const noCv = await apply("dave", {
        jobOfferId: jobs["dev"],
        videoCvId: videoOf.dave,
        attachCv: true,
      }).expect(409);
      expect(errorsOf(noCv)).toEqual([{ path: "attachCv", code: "cv_missing" }]);
    });

    it("identifiants forgés (candidat, propriétaire, fichier) dans le corps : 400, rien n'est créé", async () => {
      for (const key of [...FORGED_KEYS, "cvId", "cvKey", "videoKey"]) {
        const response = await apply("alice", {
          jobOfferId: jobs["dev"],
          videoCvId: videoOf.alice,
          [key]: accounts.bob.userId,
        }).expect(400);
        expect(response.body.code, key).toBe("VALIDATION_FAILED");
      }
      const { rows } = await sql().query("SELECT 1 FROM applications");
      expect(rows).toEqual([]);
    });

    it("candidature valide avec CV PDF : SENT, médias exacts figés, propriétaire = session", async () => {
      const response = await apply("alice", {
        jobOfferId: jobs["dev"],
        videoCvId: videoOf.alice,
        attachCv: true,
      }).expect(201);
      const application = response.body.application;
      aliceApplication = application.id as string;
      expect(application).toMatchObject({
        status: "SENT",
        job: { id: jobs["dev"], application: { id: aliceApplication, status: "SENT" } },
        videoCv: {
          id: videoOf.alice,
          title: "Vidéo de alice",
          durationMs: expect.any(Number) as number,
        },
        cv: { filename: "CV Alice.pdf", sizeBytes: pdf(32).length },
        canWithdraw: true,
        withdrawnAt: null,
        history: [{ from: null, to: "SENT", at: expect.any(String) as string }],
      });
      const row = await applicationRow(aliceApplication);
      const keys = await videoKeys(videoOf.alice ?? "");
      expect(row).toEqual({
        user_id: accounts.alice.userId,
        video_cv_id: videoOf.alice,
        video_key: keys?.video_key,
        thumbnail_key: keys?.thumbnail_key,
        cv_key: await cvKey("alice"),
      });
    });

    it("candidature valide sans CV PDF ; le fil indique la candidature", async () => {
      const response = await apply("alice", {
        jobOfferId: jobs["sales"],
        videoCvId: videoOf.alice,
      }).expect(201);
      aliceSalesApplication = response.body.application.id as string;
      expect(response.body.application.cv).toBeNull();
      expect((await applicationRow(aliceSalesApplication))?.cv_key).toBeNull();
      const sales = (
        (await feed("alice")).body.items as { id: string; application: unknown }[]
      ).find((item) => item.id === jobs["sales"]);
      expect(sales?.application).toEqual({ id: aliceSalesApplication, status: "SENT" });
    });

    it("double candidature : 409 already_applied, une seule candidature en base", async () => {
      const response = await apply("alice", {
        jobOfferId: jobs["dev"],
        videoCvId: videoOf.alice,
      }).expect(409);
      expect(errorsOf(response)).toEqual([{ path: "jobOfferId", code: "already_applied" }]);
      const { rows } = await sql().query(
        "SELECT count(*)::int AS n FROM applications WHERE user_id = $1 AND job_offer_id = $2",
        [accounts.alice.userId, jobs["dev"]],
      );
      expect(rows).toEqual([{ n: 1 }]);
      await expectViolation(
        sql().query(
          `INSERT INTO applications (user_id, job_offer_id, video_title, video_key, video_mime, video_size_bytes,
             video_sha256, video_duration_ms, video_width, video_height, thumbnail_key, thumbnail_mime)
           SELECT user_id, job_offer_id, video_title, video_key, video_mime, video_size_bytes, video_sha256,
             video_duration_ms, video_width, video_height, thumbnail_key, thumbnail_mime
           FROM applications WHERE id = $1`,
          [aliceApplication],
        ),
        SQLSTATE.unique,
        "applications_candidate_job_key",
      );
    });

    it("médias figés : remplacer ou supprimer le CV vidéo et le CV PDF ne change pas la candidature", async () => {
      const before = await applicationRow(aliceApplication);
      const sentVideo = await store().inner.get(before?.video_key ?? "");
      const sentCv = await store().inner.get(before?.cv_key ?? "");
      expect(sentVideo).not.toBeNull();
      expect(sentCv).not.toBeNull();

      // 1. CV PDF A remplacé par un CV PDF B : la candidature garde A (clé, contenu).
      await uploadCv("alice", pdf(64), "Nouveau CV.pdf");
      await app?.get(CandidateMediaService).purgeReleased(50);
      const currentCv = await cvKey("alice");
      expect(currentCv).toBeDefined();
      expect(currentCv).not.toBe(before?.cv_key);
      expect(await applicationRow(aliceApplication)).toEqual(before);
      expect(await store().inner.get(before?.cv_key ?? "")).toEqual(sentCv);

      // 2. CV vidéo A remplacé par une vidéo B (« recommencer », même CV vidéo, nouveaux fichiers) :
      //    la candidature garde la vidéo A et sa miniature.
      await api("alice", "put", `video-cvs/${videoOf.alice ?? ""}/media`)
        .attach("video", mp4({ durationMs: 60_000 }), {
          filename: "video.mp4",
          contentType: "video/mp4",
        })
        .attach("thumbnail", jpeg(540, 960), {
          filename: "miniature.jpg",
          contentType: "image/jpeg",
        })
        .expect(200);
      await app?.get(CandidateMediaService).purgeReleased(50);
      const currentVideo = await videoKeys(videoOf.alice ?? "");
      expect(currentVideo?.video_key).not.toBe(before?.video_key);
      expect(currentVideo?.thumbnail_key).not.toBe(before?.thumbnail_key);
      expect(await applicationRow(aliceApplication)).toEqual(before);
      expect(await store().inner.get(before?.video_key ?? "")).toEqual(sentVideo);
      const replacedView = (
        await api("alice", "get", `applications/${aliceApplication}`).expect(200)
      ).body.application;
      expect(replacedView.videoCv).toMatchObject({ id: videoOf.alice, durationMs: 45_000 });

      // 3. Suppression du CV PDF, nouvelle vidéo encore (après traitement), puis suppression du CV vidéo.
      await app?.get(CandidateVideoService).processPending(0);
      await api("alice", "delete", "profile/cv").expect(204);
      await api("alice", "put", `video-cvs/${videoOf.alice ?? ""}/media`)
        .attach("video", mp4({ durationMs: 50_000 }), {
          filename: "video.mp4",
          contentType: "video/mp4",
        })
        .attach("thumbnail", jpeg(540, 960), {
          filename: "miniature.jpg",
          contentType: "image/jpeg",
        })
        .expect(200);
      await api("alice", "delete", `video-cvs/${videoOf.alice ?? ""}`).expect(204);
      await app?.get(CandidateMediaService).purgeReleased(50);

      const after = await applicationRow(aliceApplication);
      expect(after).toEqual({ ...before, video_cv_id: null });
      expect(await store().inner.get(after?.video_key ?? "")).toEqual(sentVideo);
      expect(await store().inner.get(after?.cv_key ?? "")).toEqual(sentCv);
      expect(await store().inner.get(after?.thumbnail_key ?? "")).not.toBeNull();
      const view = (await api("alice", "get", `applications/${aliceApplication}`).expect(200)).body
        .application;
      expect(view.videoCv).toMatchObject({ id: null, title: "Vidéo de alice" });
      expect(view.cv).toEqual({ filename: "CV Alice.pdf", sizeBytes: pdf(32).length });
      // Nouveau CV vidéo publié pour la suite.
      videoOf.alice = await publishedVideo("alice");
    });

    it("consultation : liste paginée du candidat, détail, statut", async () => {
      const response = await apply("bob", {
        jobOfferId: jobs["dev"],
        videoCvId: videoOf.bob,
        attachCv: true,
      }).expect(201);
      bobApplication = response.body.application.id as string;

      const page1 = await api("alice", "get", "applications?limit=1").expect(200);
      expect(page1.body.items.map((item: { id: string }) => item.id)).toEqual([
        aliceSalesApplication,
      ]);
      const page2 = await api(
        "alice",
        "get",
        `applications?limit=1&cursor=${page1.body.nextCursor as string}`,
      ).expect(200);
      expect(page2.body.items.map((item: { id: string }) => item.id)).toEqual([aliceApplication]);
      expect(page2.body.nextCursor).toBeNull();
      const bobList = await api("bob", "get", "applications").expect(200);
      expect(bobList.body.items.map((item: { id: string }) => item.id)).toEqual([bobApplication]);

      // Changement de statut par l'entreprise (lot recruteur) simulé en base de test : visible par le candidat.
      await sql().query("UPDATE applications SET status = 'VIEWED' WHERE id = $1", [
        aliceApplication,
      ]);
      const detail = (await api("alice", "get", `applications/${aliceApplication}`).expect(200))
        .body.application;
      expect(detail.status).toBe("VIEWED");
      expect(
        detail.history.map((entry: { from: string | null; to: string }) => [entry.from, entry.to]),
      ).toEqual([
        [null, "SENT"],
        ["SENT", "VIEWED"],
      ]);
      expect(Date.parse(detail.statusChangedAt as string)).toBeGreaterThanOrEqual(
        Date.parse(detail.createdAt as string),
      );
    });

    it("isolation A/B : A ne lit ni ne retire la candidature de B", async () => {
      await api("alice", "get", `applications/${bobApplication}`).expect(404);
      await api("alice", "post", `applications/${bobApplication}/withdraw`).expect(404);
      expect((await applicationRow(bobApplication))?.user_id).toBe(accounts.bob.userId);
      const bob = (await api("bob", "get", `applications/${bobApplication}`).expect(200)).body
        .application;
      expect(bob.status).toBe("SENT");
      await api("alice", "get", `applications/${UNKNOWN}`).expect(404);
      for (const key of FORGED_KEYS) {
        await api("alice", "get", `applications?${key}=${accounts.bob.userId}`).expect(400);
      }
    });

    it("offre clôturée après candidature : détail et statut toujours consultables, nouvelle candidature refusée", async () => {
      await setJobStatus("dev", "CLOSED");
      const detail = (await api("alice", "get", `jobs/${jobs["dev"]}`).expect(200)).body.job;
      expect(detail).toMatchObject({
        availability: "CLOSED",
        application: { id: aliceApplication },
      });
      const dave = await apply("dave", { jobOfferId: jobs["dev"], videoCvId: videoOf.dave }).expect(
        409,
      );
      expect(errorsOf(dave)).toEqual([{ path: "jobOfferId", code: "job_unavailable" }]);
      await setJobStatus("dev", "PUBLISHED");
    });

    it("retrait : WITHDRAWN horodaté et tracé, idempotent ; nouvelle candidature à la même offre refusée", async () => {
      const withdrawn = (
        await api("alice", "post", `applications/${aliceSalesApplication}/withdraw`).expect(200)
      ).body.application;
      expect(withdrawn).toMatchObject({ status: "WITHDRAWN", canWithdraw: false });
      expect(withdrawn.withdrawnAt).toEqual(expect.any(String));
      expect(withdrawn.history.map((entry: { to: string }) => entry.to)).toEqual([
        "SENT",
        "WITHDRAWN",
      ]);
      const again = (
        await api("alice", "post", `applications/${aliceSalesApplication}/withdraw`).expect(200)
      ).body.application;
      expect(again).toEqual(withdrawn);
      const reapply = await apply("alice", {
        jobOfferId: jobs["sales"],
        videoCvId: videoOf.alice,
      }).expect(409);
      expect(errorsOf(reapply)).toEqual([{ path: "jobOfferId", code: "withdrawn" }]);
    });

    it("décision finale (retenue, refusée) : retrait refusé (409 not_withdrawable)", async () => {
      for (const status of ["HIRED", "REJECTED"]) {
        await sql().query("UPDATE applications SET status = $2 WHERE id = $1", [
          aliceApplication,
          status,
        ]);
        const response = await api(
          "alice",
          "post",
          `applications/${aliceApplication}/withdraw`,
        ).expect(409);
        expect(errorsOf(response)).toEqual([{ path: "status", code: "not_withdrawable" }]);
      }
    });

    it("base : médias et offre immuables, retrait définitif, historique en ajout seulement", async () => {
      await expectViolation(
        sql().query("UPDATE applications SET video_key = $2 WHERE id = $1", [
          aliceApplication,
          "candidate-media/00000000-0000-4000-8000-000000000001",
        ]),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query("UPDATE applications SET job_offer_id = $2 WHERE id = $1", [
          aliceApplication,
          jobs["sales"],
        ]),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query("UPDATE applications SET status = 'SENT', withdrawn_at = NULL WHERE id = $1", [
          aliceSalesApplication,
        ]),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query("UPDATE applications SET user_id = $2 WHERE id = $1", [
          aliceApplication,
          accounts.bob.userId,
        ]),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query("UPDATE application_status_history SET to_status = 'HIRED'"),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query("UPDATE applications SET status = 'ACCEPTED' WHERE id = $1", [
          aliceApplication,
        ]),
        SQLSTATE.check,
        "applications_status_check",
      );
    });

    it("suppression d'un profil (cascade) : fichiers figés de ses candidatures mis en file puis purgés", async () => {
      const row = await applicationRow(bobApplication);
      await sql().query("DELETE FROM candidate_profiles WHERE user_id = $1", [accounts.bob.userId]);
      const { rows } = await sql().query<{ storage_key: string }>(
        "SELECT storage_key FROM media_storage_deletions WHERE storage_key = ANY($1)",
        [[row?.video_key, row?.thumbnail_key, row?.cv_key]],
      );
      expect(rows.map((entry) => entry.storage_key).sort()).toEqual(
        [row?.video_key, row?.thumbnail_key, row?.cv_key].sort(),
      );
      await app?.get(CandidateMediaService).purgeReleased(50);
      expect(await store().inner.get(row?.video_key ?? "")).toBeNull();
      expect(await store().inner.get(row?.cv_key ?? "")).toBeNull();
    });
  });
});
