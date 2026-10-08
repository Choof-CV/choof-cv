import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import {
  type ProcessedVideo,
  VerificationVideoProcessor,
  VIDEO_PROCESSOR,
  type VideoProcessor,
} from "../../src/media/video-processor.js";
import { createTestApp, testConfig } from "../helpers.js";
import { gif, jpeg, mp4, png } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// CV vidéo (Lot 3.E) : API + PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES. Vidéos, miniatures,
// référentiels et comptes : données de TEST uniquement (fichiers synthétiques, codes TEST_*, example.com).

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

/** Processeur réel (vérification) pouvant être mis en pause : ordonne les scénarios de panne. */
class ControlledProcessor implements VideoProcessor {
  private gate: Promise<void> | null = null;
  private release: (() => void) | null = null;
  constructor(private readonly inner: VideoProcessor) {}
  pause(): void {
    this.gate = new Promise((resolve) => (this.release = resolve));
  }
  resume(): void {
    this.release?.();
    this.gate = null;
  }
  async process(input: { videoKey: string }): Promise<ProcessedVideo> {
    if (this.gate !== null) await this.gate;
    return this.inner.process(input);
  }
}

interface Account {
  token: string;
  userId: string;
}
type Name = "alice" | "bob" | "carol" | "recruiter";
const FORGED_KEYS = ["candidateId", "userId", "ownerId", "profileOwnerId"];
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

describe("CV vidéo du candidat (API + PostgreSQL + S3, Testcontainers)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: ObservedStorage | undefined;
  let processor: ControlledProcessor | undefined;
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
  const store = () => {
    if (!storage) throw new Error("stockage non démarré");
    return storage;
  };
  const videos = () => {
    if (!app) throw new Error("application non démarrée");
    return app.get(CandidateVideoService);
  };
  const auth = (who: Name, test: request.Test) =>
    test.set("Authorization", `Bearer ${accounts[who].token}`);
  const api = (who: Name, method: "get" | "post" | "put" | "delete", path: string) =>
    auth(who, request(server())[method](`/v1/candidate/${path}`));
  const upload = (
    who: Name,
    method: "post" | "put",
    path: string,
    files: { video?: Buffer; thumbnail?: Buffer; videoName?: string; videoType?: string } = {},
  ) => {
    let test = api(who, method, path);
    if (files.video !== undefined) {
      test = test.attach("video", files.video, {
        filename: files.videoName ?? "video.mp4",
        contentType: files.videoType ?? "video/mp4",
      });
    }
    if (files.thumbnail !== undefined) {
      test = test.attach("thumbnail", files.thumbnail, {
        filename: "miniature.jpg",
        contentType: "image/jpeg",
      });
    }
    return test;
  };
  const valid = (extra: Parameters<typeof mp4>[0] = {}) => ({
    video: mp4(extra),
    thumbnail: jpeg(540, 960),
  });
  const binary = (test: request.Test) =>
    test.buffer(true).parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => done(null, Buffer.concat(chunks)));
    });
  const keysOf = async (id: string) =>
    (
      await sql().query<{ video_key: string; thumbnail_key: string }>(
        "SELECT video_key, thumbnail_key FROM video_cvs WHERE id = $1",
        [id],
      )
    ).rows[0];
  const queue = async () =>
    (await sql().query<{ storage_key: string }>("SELECT storage_key FROM media_storage_deletions"))
      .rows;
  const errorsOf = (response: request.Response) =>
    (response.body.errors as { path: string; code: string }[] | undefined) ?? [];
  /** Publie un CV vidéo complet (titre, catégorie, compétence) après traitement. */
  const complete = async (who: Name, id: string) => {
    await videos().processPending(0);
    await api(who, "put", `video-cvs/${id}/metadata`)
      .send({
        title: "Présentation test",
        occupationId: ref["TEST_OCC"],
        skillIds: [ref["TEST_SKILL_A"]],
      })
      .expect(200);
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
       VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    ref[String(values["code"])] = rows[0]?.id ?? "";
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
    processor = new ControlledProcessor(new VerificationVideoProcessor(storage));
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
        { token: VIDEO_PROCESSOR, value: processor },
      ],
    });
    accounts.alice = await signUp("alice.video@example.com", "CANDIDATE");
    accounts.bob = await signUp("bob.video@example.com", "CANDIDATE");
    accounts.carol = await signUp("carol.video@example.com", "CANDIDATE");
    accounts.recruiter = await signUp("recruteur.video@example.com", "RECRUITER");
    for (const who of ["alice", "bob"] as const) {
      await api(who, "put", "profile")
        .send({ firstName: who, lastName: "Test", visibility: "HIDDEN" })
        .expect(200);
    }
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
    await insert("occupations", {
      code: "TEST_OCC_OFF",
      label_fr: "Métier inactif",
      label_ar: "مهنة",
      kind: "OCCUPATION",
      parent_id: ref["TEST_FAMILY"],
      parent_kind: "FAMILY",
      is_active: false,
    });
    await insert("skills", {
      code: "TEST_SKILL_A",
      label_fr: "Compétence A",
      label_ar: "مهارة",
      status: "APPROVED",
    });
    await insert("skills", {
      code: "TEST_SKILL_P",
      label_fr: "Compétence P",
      label_ar: "مهارة",
      status: "PENDING",
    });
  });

  beforeEach(() => {
    store().failPut = false;
    store().failDelete = false;
    store().failGet = false;
    store().log.length = 0;
  });

  afterAll(async () => {
    processor?.resume();
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("accès", () => {
    const routes: [string, string][] = [
      ["get", "video-cv-settings"],
      ["get", "video-cvs"],
      ["post", "video-cvs"],
      ["get", `video-cvs/${UNKNOWN}`],
      ["put", `video-cvs/${UNKNOWN}/media`],
      ["put", `video-cvs/${UNKNOWN}/metadata`],
      ["post", `video-cvs/${UNKNOWN}/publish`],
      ["post", `video-cvs/${UNKNOWN}/archive`],
      ["delete", `video-cvs/${UNKNOWN}`],
      ["get", `video-cvs/${UNKNOWN}/video`],
      ["get", `video-cvs/${UNKNOWN}/thumbnail`],
    ];

    it("sans session : 401 ; recruteur : 403 ; sur toutes les routes", async () => {
      for (const [method, path] of routes) {
        const call = (
          request(server()) as unknown as Record<string, (url: string) => request.Test>
        )[method];
        expect((await call?.(`/v1/candidate/${path}`))?.status, `${method} ${path}`).toBe(401);
        const recruiter = await auth("recruiter", call?.(`/v1/candidate/${path}`) as request.Test);
        expect(recruiter.status, `${method} ${path}`).toBe(403);
      }
    });

    it("paramètres réglables : durées de la table video_cv_settings (30–90 s au départ), taille maximale", async () => {
      expect((await api("alice", "get", "video-cv-settings").expect(200)).body).toEqual({
        settings: { minDurationSeconds: 30, maxDurationSeconds: 90, maxSizeBytes: 104_857_600 },
      });
    });

    it("sans profil de base : 409 profile.required, rien n'est écrit", async () => {
      const response = await upload("carol", "post", "video-cvs", valid()).expect(409);
      expect(errorsOf(response)).toEqual([{ path: "profile", code: "required" }]);
      expect(store().log).toEqual([]);
    });
  });

  describe("création, traitement, métadonnées, publication", () => {
    let id = "";

    it("failed initial storage upload cannot create or publish a video", async () => {
      store().failPut = true;
      try {
        await upload("alice", "post", "video-cvs", valid()).expect(503);
        const list = await api("alice", "get", "video-cvs").expect(200);
        expect(list.body.items).toEqual([]);
        const result = await sql().query<{ count: string }>(
          "SELECT count(*)::text AS count FROM video_cvs WHERE user_id = $1",
          [accounts.alice.userId],
        );
        expect(result.rows[0]?.count).toBe("0");
        await api("alice", "post", `video-cvs/${UNKNOWN}/publish`).expect(404);
        expect(await queue()).toEqual([]);
      } finally {
        store().failPut = false;
      }
    });

    it("portrait non 9:16 refusé avant stockage et création de ligne", async () => {
      const before = (
        await sql().query("SELECT count(*)::int AS count FROM video_cvs WHERE user_id = $1", [
          accounts.alice.userId,
        ])
      ).rows;
      const result = await upload(
        "alice",
        "post",
        "video-cvs",
        valid({ width: 1080, height: 1440 }),
      ).expect(422);
      expect(result.body.errors).toContainEqual({ path: "video", code: "orientation" });
      expect(
        (
          await sql().query("SELECT count(*)::int AS count FROM video_cvs WHERE user_id = $1", [
            accounts.alice.userId,
          ])
        ).rows,
      ).toEqual(before);
      expect(await queue()).toEqual([]);
    });

    it("envoi : 201 en traitement (PROCESSING), vidéo et miniature en stockage privé", async () => {
      processor?.pause();
      const created = await upload("alice", "post", "video-cvs", {
        ...valid({ width: 1920, height: 1080, rotation: 90, durationMs: 60_000 }),
        videoName: "IMG_0042.MOV",
        videoType: "video/quicktime",
      }).expect(201);
      id = created.body.videoCv.id as string;
      expect(created.body.videoCv).toMatchObject({
        status: "PROCESSING",
        durationMs: 60_000,
        width: 1080,
        height: 1920,
        mimeType: "video/mp4",
        thumbnail: { mimeType: "image/jpeg", width: 540, height: 960 },
        missingForPublication: ["title", "occupation", "skills"],
        processedAt: null,
      });
      for (const key of FORGED_KEYS.concat(["videoKey", "thumbnailKey", "userId"])) {
        expect(Object.keys(created.body.videoCv as object)).not.toContain(key);
      }
      const keys = await keysOf(id);
      expect(await store().inner.get(keys?.video_key ?? "")).not.toBeNull();
      const anonymous = await fetch(
        `${s3?.config.endpoint ?? ""}/${s3?.config.bucket ?? ""}/${keys?.video_key ?? ""}`,
      );
      expect(anonymous.status).toBe(403);
      expect(await queue()).toEqual([]);
    });

    it("publication impossible pendant le traitement ; métadonnées déjà modifiables", async () => {
      const early = await api("alice", "post", `video-cvs/${id}/publish`).expect(409);
      expect(errorsOf(early)).toEqual([{ path: "status", code: "invalid_status" }]);
      await api("alice", "put", `video-cvs/${id}/metadata`)
        .send({ title: "Ma présentation" })
        .expect(200);
    });

    it("traitement en arrière-plan : brouillon (DRAFT) une fois la vidéo vérifiée", async () => {
      processor?.resume();
      await videos().processPending(0);
      const current = await api("alice", "get", `video-cvs/${id}`).expect(200);
      expect(current.body.videoCv.status).toBe("DRAFT");
      expect(current.body.videoCv.processedAt).not.toBeNull();
    });

    it("métadonnées : référentiels actifs uniquement, champs inconnus refusés", async () => {
      const cases: [object, string][] = [
        [{ title: "T", occupationId: UNKNOWN }, "occupationId"],
        [{ title: "T", occupationId: ref["TEST_OCC_OFF"] }, "occupationId"],
        [{ title: "T", skillIds: [ref["TEST_SKILL_P"]] }, "skillIds.0"],
        [{ title: "" }, "title"],
      ];
      for (const [body, path] of cases) {
        const response = await api("alice", "put", `video-cvs/${id}/metadata`)
          .send(body)
          .expect(400);
        expect(
          errorsOf(response).map((e) => e.path),
          path,
        ).toContain(path);
      }
      for (const key of FORGED_KEYS.concat(["status"])) {
        await api("alice", "put", `video-cvs/${id}/metadata`)
          .send({ title: "T", [key]: accounts.bob.userId })
          .expect(400);
      }
    });

    it("publication : conditions manquantes (409) puis publication complète (PUBLISHED)", async () => {
      const missing = await api("alice", "post", `video-cvs/${id}/publish`).expect(409);
      expect(errorsOf(missing)).toEqual([
        { path: "occupationId", code: "required" },
        { path: "skillIds", code: "required" },
      ]);
      await complete("alice", id);
      await sql().query("UPDATE video_cvs SET width = 1080, height = 1440 WHERE id = $1", [id]);
      const wrongAspect = await api("alice", "post", `video-cvs/${id}/publish`).expect(409);
      expect(errorsOf(wrongAspect)).toEqual([{ path: "video", code: "orientation" }]);
      await sql().query("UPDATE video_cvs SET width = 1080, height = 1920 WHERE id = $1", [id]);
      const published = await api("alice", "post", `video-cvs/${id}/publish`).expect(200);
      expect(published.body.videoCv).toMatchObject({
        status: "PUBLISHED",
        title: "Présentation test",
        occupation: { code: "TEST_OCC", labelFr: "Métier test", labelAr: "مهنة" },
        skills: [{ code: "TEST_SKILL_A" }],
        missingForPublication: [],
      });
      expect(published.body.videoCv.publishedAt).not.toBeNull();
      // Un CV publié reste complet.
      const incomplete = await api("alice", "put", `video-cvs/${id}/metadata`)
        .send({ title: "Présentation test", occupationId: ref["TEST_OCC"], skillIds: [] })
        .expect(409);
      expect(errorsOf(incomplete)).toEqual([{ path: "skillIds", code: "required" }]);
    });

    it("lecture privée : miniature, vidéo entière (200) et partielle (206, Range), plage hors fichier (416)", async () => {
      const keys = await keysOf(id);
      const stored = await store().inner.get(keys?.video_key ?? "");
      const thumbnail = await binary(api("alice", "get", `video-cvs/${id}/thumbnail`)).expect(200);
      expect(thumbnail.headers["content-type"]).toBe("image/jpeg");
      expect(thumbnail.headers["cache-control"]).toBe("private, no-store");
      const full = await binary(api("alice", "get", `video-cvs/${id}/video`)).expect(200);
      expect(full.headers["accept-ranges"]).toBe("bytes");
      expect(full.body).toEqual(stored);
      const partial = await binary(
        api("alice", "get", `video-cvs/${id}/video`).set("Range", "bytes=0-99"),
      ).expect(206);
      expect(partial.headers["content-range"]).toBe(`bytes 0-99/${String(stored?.length)}`);
      expect(partial.body).toEqual(stored?.subarray(0, 100));
      await api("alice", "get", `video-cvs/${id}/video`)
        .set("Range", `bytes=${String(stored?.length)}-`)
        .expect(416);
    });

    it("un seul CV vidéo en cours : second envoi refusé (409 video_exists)", async () => {
      const response = await upload("alice", "post", "video-cvs", valid()).expect(409);
      expect(errorsOf(response)).toEqual([{ path: "", code: "video_exists" }]);
    });

    it("recommencer (remplacer) : nouvelle vidéo en traitement, publication retirée, anciens objets supprimés APRÈS", async () => {
      const before = await keysOf(id);
      const replaced = await upload(
        "alice",
        "put",
        `video-cvs/${id}/media`,
        valid({ durationMs: 40_000 }),
      ).expect(200);
      expect(replaced.body.videoCv).toMatchObject({
        status: "PROCESSING",
        publishedAt: null,
        durationMs: 40_000,
      });
      const after = await keysOf(id);
      expect(after?.video_key).not.toBe(before?.video_key);
      expect(store().log.slice(0, 2)).toEqual([
        `put ${after?.video_key ?? ""}`,
        `put ${after?.thumbnail_key ?? ""}`,
      ]);
      expect(store().log).toContain(`delete ${before?.video_key ?? ""}`);
      expect(store().log.indexOf(`delete ${before?.video_key ?? ""}`)).toBeGreaterThan(1);
      expect(await store().inner.get(before?.video_key ?? "")).toBeNull();
      expect(await store().inner.get(before?.thumbnail_key ?? "")).toBeNull();
      await videos().processPending(0);
      expect((await api("alice", "get", `video-cvs/${id}`).expect(200)).body.videoCv.status).toBe(
        "DRAFT",
      );
      await api("alice", "post", `video-cvs/${id}/publish`).expect(200);
    });

    it("archiver : fichiers conservés, nouveau CV possible ; supprimer : fichiers supprimés", async () => {
      const archived = await api("alice", "post", `video-cvs/${id}/archive`).expect(200);
      expect(archived.body.videoCv).toMatchObject({ status: "ARCHIVED", publishedAt: null });
      await api("alice", "post", `video-cvs/${id}/archive`).expect(409);
      await api("alice", "put", `video-cvs/${id}/metadata`).send({ title: "X" }).expect(409);
      const keys = await keysOf(id);
      expect(await store().inner.get(keys?.video_key ?? "")).not.toBeNull();
      const second = await upload("alice", "post", "video-cvs", valid()).expect(201);
      const items = (await api("alice", "get", "video-cvs").expect(200)).body.items as {
        id: string;
        status: string;
      }[];
      expect(items.map((item) => item.id)).toEqual([second.body.videoCv.id, id]);
      await api("alice", "delete", `video-cvs/${id}`).expect(204);
      expect(await store().inner.get(keys?.video_key ?? "")).toBeNull();
      expect(await store().inner.get(keys?.thumbnail_key ?? "")).toBeNull();
      await api("alice", "get", `video-cvs/${id}`).expect(404);
      await videos().processPending(0);
      expect(await queue()).toEqual([]);
    });
  });

  describe("refus des fichiers", () => {
    it("absents, vides, formats, types trompeurs, durée, orientation, contenu, taille, champs en trop", async () => {
      const refused: [() => request.Test, number, string, string?][] = [
        [() => upload("bob", "post", "video-cvs", { video: mp4() }), 400, "thumbnail"],
        [() => upload("bob", "post", "video-cvs", { thumbnail: jpeg(540, 960) }), 400, "video"],
        [
          () =>
            upload("bob", "post", "video-cvs", {
              video: Buffer.alloc(0),
              thumbnail: jpeg(540, 960),
            }),
          400,
          "video",
          "empty",
        ],
        [
          () =>
            upload("bob", "post", "video-cvs", {
              video: png(100, 100),
              thumbnail: jpeg(540, 960),
              videoName: "v.mp4",
            }),
          415,
          "video",
          "unsupported_format",
        ],
        [
          () => upload("bob", "post", "video-cvs", { ...valid(), videoName: "video.avi" }),
          422,
          "video",
          "type_mismatch",
        ],
        [
          () => upload("bob", "post", "video-cvs", { ...valid(), videoType: "image/png" }),
          422,
          "video",
          "type_mismatch",
        ],
        [
          () => upload("bob", "post", "video-cvs", valid({ durationMs: 10_000 })),
          422,
          "video",
          "duration",
        ],
        [
          () => upload("bob", "post", "video-cvs", valid({ durationMs: 120_000 })),
          422,
          "video",
          "duration",
        ],
        [
          () => upload("bob", "post", "video-cvs", valid({ width: 1920, height: 1080 })),
          422,
          "video",
          "orientation",
        ],
        [
          () => upload("bob", "post", "video-cvs", valid({ withMoov: false })),
          422,
          "video",
          "invalid_content",
        ],
        [
          () => upload("bob", "post", "video-cvs", { video: mp4(), thumbnail: gif() }),
          415,
          "thumbnail",
          "unsupported_format",
        ],
        [
          () => upload("bob", "post", "video-cvs", { video: mp4(), thumbnail: jpeg(10, 10) }),
          422,
          "thumbnail",
          "dimensions",
        ],
        [
          () => upload("bob", "post", "video-cvs", valid({ mdatBytes: 100 * 1024 * 1024 })),
          413,
          "",
        ],
        [
          () =>
            upload("bob", "post", "video-cvs", valid()).field("candidateId", accounts.alice.userId),
          400,
          "",
        ],
      ];
      for (const [test, status, path, code] of refused) {
        const response = await test().expect(status);
        if (code !== undefined) expect(errorsOf(response)).toEqual([{ path, code }]);
        else if (path !== "") expect(errorsOf(response).map((e) => e.path)).toContain(path);
      }
      expect(store().log).toEqual([]);
      expect((await api("bob", "get", "video-cvs").expect(200)).body.items).toEqual([]);
    });

    it("durées réglables par l'administration : nouvelle limite appliquée sans redéploiement", async () => {
      await sql().query("UPDATE video_cv_settings SET max_duration_seconds = 45");
      try {
        const response = await upload(
          "bob",
          "post",
          "video-cvs",
          valid({ durationMs: 60_000 }),
        ).expect(422);
        expect(errorsOf(response)).toEqual([{ path: "video", code: "duration" }]);
      } finally {
        await sql().query("UPDATE video_cv_settings SET max_duration_seconds = 90");
      }
    });
  });

  describe("propriété (ownership 3.A.3)", () => {
    it("B ne lit, ne modifie, ne publie, n'archive, ne remplace ni ne supprime le CV vidéo de A (404)", async () => {
      const alice = (await api("alice", "get", "video-cvs").expect(200)).body.items[0] as {
        id: string;
      };
      await videos().processPending(0);
      const bobRoutes: [() => request.Test, string][] = [
        [() => api("bob", "get", `video-cvs/${alice.id}`), "get"],
        [
          () => api("bob", "put", `video-cvs/${alice.id}/metadata`).send({ title: "Pirate" }),
          "metadata",
        ],
        [() => api("bob", "post", `video-cvs/${alice.id}/publish`), "publish"],
        [() => api("bob", "post", `video-cvs/${alice.id}/archive`), "archive"],
        [() => upload("bob", "put", `video-cvs/${alice.id}/media`, valid()), "media"],
        [() => api("bob", "get", `video-cvs/${alice.id}/video`), "video"],
        [() => api("bob", "get", `video-cvs/${alice.id}/thumbnail`), "thumbnail"],
        [() => api("bob", "delete", `video-cvs/${alice.id}`), "delete"],
      ];
      for (const [test, name] of bobRoutes) {
        expect((await test()).status, name).toBe(404);
      }
      const current = (await api("alice", "get", `video-cvs/${alice.id}`).expect(200)).body.videoCv;
      expect(current.title).not.toBe("Pirate");
      expect(JSON.stringify((await api("bob", "get", "video-cvs").expect(200)).body)).not.toContain(
        alice.id,
      );
    });

    it("identifiants forgés : refusés dans le formulaire, ignorés en paramètres et en-têtes", async () => {
      for (const key of FORGED_KEYS) {
        await upload("bob", "post", "video-cvs", valid())
          .field(key, accounts.alice.userId)
          .expect(400);
      }
      const created = await upload(
        "bob",
        "post",
        `video-cvs?candidateId=${accounts.alice.userId}&userId=${accounts.alice.userId}`,
        valid(),
      )
        .set("X-Candidate-Id", accounts.alice.userId)
        .set("X-Owner-Id", accounts.alice.userId)
        .expect(201);
      const owner = await sql().query<{ user_id: string }>(
        "SELECT user_id FROM video_cvs WHERE id = $1",
        [created.body.videoCv.id],
      );
      expect(owner.rows).toEqual([{ user_id: accounts.bob.userId }]);
      await api("bob", "get", `video-cvs/${accounts.alice.userId}`).expect(404);
      await videos().processPending(0);
    });
  });

  describe("pannes, traitement et cohérence base / stockage", () => {
    const bobVideo = async () =>
      (await api("bob", "get", "video-cvs").expect(200)).body.items[0] as {
        id: string;
        status: string;
      };

    it("vidéo disparue avant traitement : refusée (REFUSED, PROCESSING_FAILED), puis remplaçable", async () => {
      const { id } = await bobVideo();
      await api("bob", "delete", `video-cvs/${id}`).expect(204);
      processor?.pause();
      const created = await upload("bob", "post", "video-cvs", valid()).expect(201);
      const newId = created.body.videoCv.id as string;
      const keys = await keysOf(newId);
      await store().inner.delete(keys?.video_key ?? "");
      processor?.resume();
      await videos().processPending(0);
      const refused = (await api("bob", "get", `video-cvs/${newId}`).expect(200)).body.videoCv;
      expect(refused).toMatchObject({ status: "REFUSED", refusalReason: "PROCESSING_FAILED" });
      await upload("bob", "put", `video-cvs/${newId}/media`, valid()).expect(200);
      await videos().processPending(0);
      expect((await api("bob", "get", `video-cvs/${newId}`).expect(200)).body.videoCv.status).toBe(
        "DRAFT",
      );
    });

    it("stockage en panne pendant le traitement : nouvelles tentatives, puis refus technique", async () => {
      const { id } = await bobVideo();
      store().failGet = true;
      await upload("bob", "put", `video-cvs/${id}/media`, valid()).expect(200);
      const attempts = async () =>
        (
          await sql().query<{ status: string; processing_attempts: number }>(
            "SELECT status, processing_attempts FROM video_cvs WHERE id = $1",
            [id],
          )
        ).rows[0];
      // Tentative automatique après l'envoi, puis une reprise : échec transitoire, toujours en traitement.
      await videos().processPending(0);
      const retrying = await attempts();
      expect(retrying?.status).toBe("PROCESSING");
      expect(retrying?.processing_attempts).toBeGreaterThanOrEqual(1);
      expect(retrying?.processing_attempts).toBeLessThan(3);
      for (let i = 0; i < 3 && (await attempts())?.status === "PROCESSING"; i += 1) {
        await videos().processPending(0);
      }
      expect(await attempts()).toEqual({ status: "REFUSED", processing_attempts: 3 });
      expect((await api("bob", "get", `video-cvs/${id}`).expect(200)).body.videoCv).toMatchObject({
        status: "REFUSED",
        refusalReason: "PROCESSING_FAILED",
      });
      store().failGet = false;
    });

    it("échec d'écriture : 503, CV vidéo actuel inchangé, aucun objet ni clé en attente", async () => {
      const { id } = await bobVideo();
      const before = await keysOf(id);
      store().failPut = true;
      const response = await upload("bob", "put", `video-cvs/${id}/media`, valid()).expect(503);
      expect(errorsOf(response)).toEqual([{ path: "", code: "storage_unavailable" }]);
      expect(await keysOf(id)).toEqual(before);
      expect(await queue()).toEqual([]);
    });

    it("échec en base après l'écriture : nouveaux objets supprimés, CV vidéo actuel inchangé", async () => {
      const { id } = await bobVideo();
      const before = await keysOf(id);
      await sql().query(`CREATE FUNCTION it_fail_video() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'panne simulée'; END; $$`);
      await sql().query(`CREATE TRIGGER it_fail_video BEFORE UPDATE ON video_cvs
        FOR EACH ROW EXECUTE FUNCTION it_fail_video()`);
      try {
        await upload("bob", "put", `video-cvs/${id}/media`, valid()).expect(500);
      } finally {
        await sql().query("DROP TRIGGER it_fail_video ON video_cvs");
        await sql().query("DROP FUNCTION it_fail_video()");
      }
      const written = store()
        .log.filter((line) => line.startsWith("put "))
        .map((line) => line.slice(4));
      expect(written).toHaveLength(2);
      for (const key of written) expect(await store().inner.get(key)).toBeNull();
      expect(await keysOf(id)).toEqual(before);
      expect(await queue()).toEqual([]);
    });

    it("suppression du profil (cascade) : CV vidéo supprimé, objets mis en file puis purgés", async () => {
      const { id } = await bobVideo();
      const keys = await keysOf(id);
      await sql().query("DELETE FROM candidate_profiles WHERE user_id = $1", [accounts.bob.userId]);
      expect((await queue()).map((row) => row.storage_key).sort()).toEqual(
        [keys?.video_key, keys?.thumbnail_key].sort(),
      );
      await app
        ?.get(
          (await import("../../src/candidate-profile/candidate-media.service.js"))
            .CandidateMediaService,
        )
        .purgeReleased();
      expect(await store().inner.get(keys?.video_key ?? "")).toBeNull();
      expect(await queue()).toEqual([]);
    });
  });

  describe("base de données", () => {
    it("contraintes : statuts du CDC, vertical, publication complète, un seul CV en cours, propriétaire immuable", async () => {
      const current = (await api("alice", "get", "video-cvs").expect(200)).body.items[0] as {
        id: string;
      };
      const update = (set: string) =>
        sql().query(`UPDATE video_cvs SET ${set} WHERE id = $1`, [current.id]);
      await expect(update("status = 'PENDING_REVIEW'")).rejects.toMatchObject({ code: "23514" });
      await expect(update("width = 1920, height = 1080")).rejects.toMatchObject({ code: "23514" });
      await expect(
        update("status = 'PUBLISHED', published_at = now(), title = NULL"),
      ).rejects.toMatchObject({ code: "23514" });
      await expect(update("status = 'REFUSED'")).rejects.toMatchObject({ code: "23514" });
      await expect(update(`user_id = '${accounts.carol.userId}'`)).rejects.toMatchObject({
        code: "23514",
      });
      await expect(
        sql().query(
          `INSERT INTO video_cvs (user_id, video_key, video_mime, video_size_bytes, video_sha256, duration_ms, width, height,
             thumbnail_key, thumbnail_mime, thumbnail_size_bytes, thumbnail_width, thumbnail_height)
           SELECT user_id, 'candidate-media/00000000-0000-4000-8000-00000000000a', video_mime, video_size_bytes, video_sha256,
             duration_ms, width, height, 'candidate-media/00000000-0000-4000-8000-00000000000b', thumbnail_mime,
             thumbnail_size_bytes, thumbnail_width, thumbnail_height FROM video_cvs WHERE id = $1`,
          [current.id],
        ),
      ).rejects.toMatchObject({ constraint: "video_cvs_current_key" });
      await expect(
        sql().query(
          "INSERT INTO video_cv_settings (min_duration_seconds, max_duration_seconds) VALUES (1, 2)",
        ),
      ).rejects.toMatchObject({ code: "23505" });
      await expect(
        sql().query("UPDATE video_cv_settings SET min_duration_seconds = 100"),
      ).rejects.toMatchObject({ code: "23514" });
    });
  });

  describe("OpenAPI", () => {
    it("routes documentées : Bearer, 401, 403 ; envoi : 413, 415, 422, 409", async () => {
      const document = (await request(server()).get("/openapi.json").expect(200)).body as {
        paths: Record<
          string,
          Record<string, { responses: Record<string, unknown>; security?: unknown }>
        >;
      };
      const post = document.paths["/v1/candidate/video-cvs"]?.["post"];
      expect(Object.keys(post?.responses ?? {})).toEqual(
        expect.arrayContaining(["201", "400", "401", "403", "409", "413", "415", "422", "503"]),
      );
      expect(post?.security).toEqual([{ bearer: [] }]);
      const videoRoutes = Object.keys(document.paths).filter((path) => path.includes("video-cv"));
      // Aucune route publique : espace du candidat, ou modération (Lot 3.K, réservée à l'administration).
      expect(
        videoRoutes.every(
          (path) => path.startsWith("/v1/candidate/") || path.startsWith("/v1/admin/video-cvs"),
        ),
      ).toBe(true);
      for (const path of videoRoutes.filter((path) => path.startsWith("/v1/admin/"))) {
        for (const operation of Object.values(document.paths[path] ?? {})) {
          expect(operation.security).toEqual([{ bearer: [] }]);
          expect(Object.keys(operation.responses)).toEqual(expect.arrayContaining(["401", "403"]));
        }
      }
      expect(
        document.paths["/v1/candidate/video-cvs/{id}/video"]?.["get"]?.responses,
      ).toHaveProperty("206");
    });
  });
});
