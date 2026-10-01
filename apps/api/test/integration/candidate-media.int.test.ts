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
import { CandidateMediaService } from "../../src/candidate-profile/candidate-media.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { createTestApp, testConfig } from "../helpers.js";
import {
  EXIF_MARKER,
  gif,
  jpeg,
  jpegWithoutSof,
  pdf,
  png,
  truncatedPdf,
} from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Photo de profil et CV PDF (Lot 3.D) : API + PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES.
// Fichiers et comptes : données de TEST uniquement (fichiers synthétiques, domaine example.com).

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
type Purpose = "PROFILE_PHOTO" | "CV_PDF";

const FORGED_KEYS = ["candidateId", "userId", "ownerId", "profileOwnerId"];
const KEY_PATTERN = /^candidate-media\/[0-9a-f-]{36}$/;

describe("photo de profil et CV PDF (API + PostgreSQL + S3, Testcontainers)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: ObservedStorage | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;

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
  const get = (who: Name, path: string) =>
    auth(who, request(server()).get(`/v1/candidate/profile/${path}`));
  const remove = (who: Name, path: string) =>
    auth(who, request(server()).delete(`/v1/candidate/profile/${path}`));
  const upload = (
    who: Name,
    path: "photo" | "cv",
    bytes: Buffer,
    filename: string,
    contentType: string,
  ) =>
    auth(who, request(server()).put(`/v1/candidate/profile/${path}`)).attach("file", bytes, {
      filename,
      contentType,
    });
  /** Corps binaire de la réponse (image ou PDF). */
  const binary = (test: request.Test) =>
    test.buffer(true).parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => done(null, Buffer.concat(chunks)));
    });
  const row = async (who: Name, purpose: Purpose) =>
    (
      await sql().query<{ storage_key: string; sha256: string; original_filename: string | null }>(
        "SELECT storage_key, sha256, original_filename FROM candidate_media WHERE user_id = $1 AND purpose = $2",
        [accounts[who].userId, purpose],
      )
    ).rows[0];
  const queue = async () =>
    (
      await sql().query<{ storage_key: string; reason: string; attempts: number }>(
        "SELECT storage_key, reason, attempts FROM media_storage_deletions ORDER BY created_at",
      )
    ).rows;
  const errorsOf = (response: request.Response) =>
    (response.body.errors as { path: string; code: string }[] | undefined) ?? [];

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

  const databaseConfig = () => {
    if (!postgres) throw new Error("base non démarrée");
    return {
      host: postgres.getHost(),
      port: postgres.getPort(),
      database: postgres.getDatabase(),
      user: postgres.getUsername(),
      password: postgres.getPassword(),
    };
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
      config: testConfig({ database: databaseConfig(), media: s3.config }),
      overrides: [
        { token: VERIFICATION_SENDER, value: sender },
        { token: MEDIA_STORAGE, value: storage },
      ],
    });
    accounts.alice = await signUp("alice.media@example.com", "CANDIDATE");
    accounts.bob = await signUp("bob.media@example.com", "CANDIDATE");
    accounts.carol = await signUp("carol.media@example.com", "CANDIDATE");
    accounts.recruiter = await signUp("recruteur.media@example.com", "RECRUITER");
    for (const who of ["alice", "bob"] as const) {
      await auth(who, request(server()).put("/v1/candidate/profile"))
        .send({ firstName: who, lastName: "Test", visibility: "HIDDEN" })
        .expect(200);
    }
  });

  beforeEach(() => {
    store().failPut = false;
    store().failDelete = false;
    store().log.length = 0;
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("authentification et configuration", () => {
    const routes: [string, string][] = [
      ["get", "photo"],
      ["get", "photo/content"],
      ["put", "photo"],
      ["delete", "photo"],
      ["get", "cv"],
      ["get", "cv/content"],
      ["put", "cv"],
      ["delete", "cv"],
    ];
    const call = (method: string, path: string) =>
      (request(server()) as unknown as Record<string, (url: string) => request.Test>)[method]?.(
        `/v1/candidate/profile/${path}`,
      );

    it("sans session : 401 ; recruteur : 403 ; sur toutes les routes de fichiers", async () => {
      for (const [method, path] of routes) {
        expect((await call(method, path))?.status, `${method} ${path}`).toBe(401);
        const recruiter = await auth("recruiter", call(method, path) as request.Test);
        expect(recruiter.status, `${method} ${path}`).toBe(403);
        expect(recruiter.body.code).toBe("FORBIDDEN");
      }
      expect(store().log).toEqual([]);
    });

    it("stockage non configuré : 503 storage_unavailable (le reste de l'API fonctionne)", async () => {
      const bare = await createTestApp({
        config: testConfig({ database: databaseConfig() }),
      });
      try {
        const response = await request(bare.getHttpServer())
          .put("/v1/candidate/profile/photo")
          .set("Authorization", `Bearer ${accounts.alice.token}`)
          .attach("file", png(100, 100), { filename: "photo.png", contentType: "image/png" })
          .expect(503);
        expect(response.body.code).toBe("SERVICE_UNAVAILABLE");
        expect(errorsOf(response)).toEqual([{ path: "", code: "storage_unavailable" }]);
        await request(bare.getHttpServer())
          .get("/v1/candidate/profile/photo")
          .set("Authorization", `Bearer ${accounts.alice.token}`)
          .expect(200, { photo: null });
      } finally {
        await bare.close();
      }
    });

    it("sans profil de base : 409 profile.required, aucun objet écrit", async () => {
      for (const [path, bytes, name, type] of [
        ["photo", png(100, 100), "photo.png", "image/png"],
        ["cv", pdf(), "cv.pdf", "application/pdf"],
      ] as const) {
        const response = await upload("carol", path, bytes, name, type).expect(409);
        expect(errorsOf(response)).toEqual([{ path: "profile", code: "required" }]);
      }
      expect(store().log).toEqual([]);
      expect(await queue()).toEqual([]);
    });
  });

  describe("photo de profil", () => {
    it("état vide : photo null, contenu 404, suppression 404", async () => {
      expect((await get("alice", "photo").expect(200)).body).toEqual({ photo: null });
      expect((await get("alice", "photo/content").expect(404)).body.code).toBe("NOT_FOUND");
      await remove("alice", "photo").expect(404);
    });

    it("ajout PNG : métadonnées, contenu privé identique, objet en stockage, rien en attente", async () => {
      const bytes = png(320, 240);
      const saved = await upload("alice", "photo", bytes, "photo.png", "image/png").expect(200);
      expect(saved.body.photo).toMatchObject({
        mimeType: "image/png",
        sizeBytes: bytes.length,
        width: 320,
        height: 240,
      });
      expect(Object.keys(saved.body.photo as object)).not.toContain("storageKey");
      expect((await get("alice", "photo").expect(200)).body).toEqual(saved.body);
      const content = await binary(get("alice", "photo/content")).expect(200);
      expect(content.headers["content-type"]).toBe("image/png");
      expect(content.headers["cache-control"]).toBe("private, no-store");
      expect(content.body).toEqual(bytes);
      const stored = await row("alice", "PROFILE_PHOTO");
      expect(stored?.storage_key).toMatch(KEY_PATTERN);
      expect(await store().inner.get(stored?.storage_key ?? "")).toEqual(bytes);
      expect(await queue()).toEqual([]);
    });

    it("remplacement par un JPEG : EXIF retiré ; ancien objet supprimé APRÈS le nouveau et la base", async () => {
      const before = await row("alice", "PROFILE_PHOTO");
      const saved = await upload(
        "alice",
        "photo",
        jpeg(800, 600, { exif: true }),
        "IMG_0001.jpg",
        "image/jpeg",
      ).expect(200);
      expect(saved.body.photo).toMatchObject({ mimeType: "image/jpeg", width: 800, height: 600 });
      const after = await row("alice", "PROFILE_PHOTO");
      expect(after?.storage_key).not.toBe(before?.storage_key);
      const content = await binary(get("alice", "photo/content")).expect(200);
      expect(content.headers["content-type"]).toBe("image/jpeg");
      expect((content.body as Buffer).toString("latin1")).not.toContain("Exif");
      expect((content.body as Buffer).toString("latin1")).not.toContain(EXIF_MARKER);
      expect(await store().inner.get(before?.storage_key ?? "")).toBeNull();
      expect(store().log).toEqual([
        `put ${after?.storage_key ?? ""}`,
        `delete ${before?.storage_key ?? ""}`,
      ]);
      expect(await queue()).toEqual([]);
    });

    it("suppression : 204, référence et objet supprimés, 404 ensuite", async () => {
      const current = await row("alice", "PROFILE_PHOTO");
      await remove("alice", "photo").expect(204);
      expect(await row("alice", "PROFILE_PHOTO")).toBeUndefined();
      expect(await store().inner.get(current?.storage_key ?? "")).toBeNull();
      expect((await get("alice", "photo").expect(200)).body).toEqual({ photo: null });
      await get("alice", "photo/content").expect(404);
      await remove("alice", "photo").expect(404);
      expect(await queue()).toEqual([]);
    });

    it("refus : absent, vide, format, type ou extension trompeurs, dimensions, contenu, taille, champs en trop", async () => {
      const expectRefused = async (
        test: request.Test,
        status: number,
        code: string,
        issue?: string,
      ) => {
        const response = await test.expect(status);
        expect(response.body.code, `${String(status)} ${issue ?? ""}`).toBe(code);
        if (issue !== undefined) {
          expect(errorsOf(response)).toEqual([{ path: "file", code: issue }]);
        }
      };
      const put = (bytes: Buffer, name: string, type: string) =>
        upload("alice", "photo", bytes, name, type);
      await expectRefused(
        auth("alice", request(server()).put("/v1/candidate/profile/photo")).send({ file: "x" }),
        400,
        "VALIDATION_FAILED",
        "required",
      );
      await expectRefused(
        put(Buffer.alloc(0), "photo.png", "image/png"),
        400,
        "VALIDATION_FAILED",
        "empty",
      );
      await expectRefused(
        put(gif(), "photo.gif", "image/gif"),
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "unsupported_format",
      );
      await expectRefused(
        put(pdf(), "photo.png", "image/png"),
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "unsupported_format",
      );
      await expectRefused(
        put(png(100, 100), "photo.jpg", "image/png"),
        422,
        "UNPROCESSABLE_CONTENT",
        "type_mismatch",
      );
      await expectRefused(
        put(png(100, 100), "photo.png", "image/jpeg"),
        422,
        "UNPROCESSABLE_CONTENT",
        "type_mismatch",
      );
      await expectRefused(
        put(png(100, 100), "photo.exe", "application/octet-stream"),
        422,
        "UNPROCESSABLE_CONTENT",
        "type_mismatch",
      );
      await expectRefused(
        put(png(10, 10), "photo.png", "image/png"),
        422,
        "UNPROCESSABLE_CONTENT",
        "dimensions",
      );
      await expectRefused(
        put(jpegWithoutSof(), "photo.jpg", "image/jpeg"),
        422,
        "UNPROCESSABLE_CONTENT",
        "invalid_content",
      );
      await expectRefused(
        put(png(100, 100, 5 * 1024 * 1024), "photo.png", "image/png"),
        413,
        "PAYLOAD_TOO_LARGE",
      );
      await expectRefused(
        put(png(100, 100), "photo.png", "image/png").field("candidateId", accounts.bob.userId),
        400,
        "BAD_REQUEST",
      );
      await expectRefused(
        put(png(100, 100), "a.png", "image/png").attach("file", png(100, 100), {
          filename: "b.png",
          contentType: "image/png",
        }),
        400,
        "BAD_REQUEST",
      );
      await expectRefused(
        auth("alice", request(server()).put("/v1/candidate/profile/photo")).attach(
          "photo",
          png(100, 100),
          { filename: "photo.png", contentType: "image/png" },
        ),
        400,
        "BAD_REQUEST",
      );
      // Aucun refus n'a écrit dans le stockage ni en base.
      expect(store().log).toEqual([]);
      expect(await row("alice", "PROFILE_PHOTO")).toBeUndefined();
      expect(await queue()).toEqual([]);
    });
  });

  describe("CV PDF", () => {
    it("ajout : nom d'origine conservé (UTF-8), téléchargement en pièce jointe, contenu identique", async () => {
      const bytes = pdf(64);
      const saved = await upload(
        "alice",
        "cv",
        bytes,
        "CV Élodie Test.pdf",
        "application/pdf",
      ).expect(200);
      expect(saved.body.cv).toMatchObject({
        filename: "CV Élodie Test.pdf",
        mimeType: "application/pdf",
        sizeBytes: bytes.length,
      });
      expect((await get("alice", "cv").expect(200)).body).toEqual(saved.body);
      const content = await binary(get("alice", "cv/content")).expect(200);
      expect(content.headers["content-type"]).toBe("application/pdf");
      expect(content.headers["cache-control"]).toBe("private, no-store");
      expect(content.headers["content-disposition"]).toBe(
        "attachment; filename=\"CV _lodie Test.pdf\"; filename*=UTF-8''CV%20%C3%89lodie%20Test.pdf",
      );
      expect(content.body).toEqual(bytes);
      expect(await queue()).toEqual([]);
    });

    it("envoi de l'application (fetch d'Expo SDK 57) : nom de fichier encodé décodé, contenu intact", async () => {
      // Corps multipart tel que le produit le fetch d'Expo : nom de la pièce encodé (encodeURIComponent).
      const bytes = pdf(16);
      const body = Buffer.concat([
        Buffer.from(
          '--B\r\ncontent-disposition: form-data; name="file"; filename="CV%20%C3%89lodie%20Mobile.pdf"\r\ncontent-type: application/pdf\r\n\r\n',
          "latin1",
        ),
        bytes,
        Buffer.from("\r\n--B--\r\n", "latin1"),
      ]);
      const saved = await auth("alice", request(server()).put("/v1/candidate/profile/cv"))
        .set("Content-Type", "multipart/form-data; boundary=B")
        .send(body)
        .expect(200);
      expect(saved.body.cv.filename).toBe("CV Élodie Mobile.pdf");
      expect((await binary(get("alice", "cv/content")).expect(200)).body).toEqual(bytes);
    });

    it("remplacement : nom nettoyé (jamais un chemin), ancien objet supprimé après le nouveau", async () => {
      const before = await row("alice", "CV_PDF");
      const saved = await upload(
        "alice",
        "cv",
        pdf(8),
        "../../etc/passwd.pdf",
        "application/pdf",
      ).expect(200);
      expect(saved.body.cv.filename).toBe("passwd.pdf");
      const after = await row("alice", "CV_PDF");
      expect(after?.original_filename).toBe("passwd.pdf");
      expect(await store().inner.get(before?.storage_key ?? "")).toBeNull();
      expect(store().log).toEqual([
        `put ${after?.storage_key ?? ""}`,
        `delete ${before?.storage_key ?? ""}`,
      ]);
    });

    it("refus : faux PDF, type trompeur, PDF tronqué, extension, vide, taille, champs en trop ; CV actuel conservé", async () => {
      const current = await row("alice", "CV_PDF");
      const put = (bytes: Buffer, name: string, type: string) =>
        upload("alice", "cv", bytes, name, type);
      const cases: [() => request.Test, number, string, string?][] = [
        [
          () => put(png(100, 100), "cv.pdf", "application/pdf"),
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          "unsupported_format",
        ],
        [
          () => put(Buffer.from("Mon CV"), "cv.pdf", "application/pdf"),
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          "unsupported_format",
        ],
        [
          () => put(truncatedPdf(), "cv.pdf", "application/pdf"),
          422,
          "UNPROCESSABLE_CONTENT",
          "invalid_content",
        ],
        [
          () => put(pdf(), "cv.docx", "application/pdf"),
          422,
          "UNPROCESSABLE_CONTENT",
          "type_mismatch",
        ],
        [() => put(pdf(), "cv.pdf", "image/png"), 422, "UNPROCESSABLE_CONTENT", "type_mismatch"],
        [
          () => put(Buffer.alloc(0), "cv.pdf", "application/pdf"),
          400,
          "VALIDATION_FAILED",
          "empty",
        ],
        [() => put(pdf(10 * 1024 * 1024), "cv.pdf", "application/pdf"), 413, "PAYLOAD_TOO_LARGE"],
        [
          () => put(pdf(), "cv.pdf", "application/pdf").field("userId", accounts.bob.userId),
          400,
          "BAD_REQUEST",
        ],
      ];
      for (const [test, status, code, issue] of cases) {
        const response = await test().expect(status);
        expect(response.body.code).toBe(code);
        if (issue !== undefined) {
          expect(errorsOf(response)).toEqual([{ path: "file", code: issue }]);
        }
      }
      expect(store().log).toEqual([]);
      expect(await row("alice", "CV_PDF")).toEqual(current);
    });

    it("suppression : 204, objet supprimé, 404 ensuite", async () => {
      const current = await row("alice", "CV_PDF");
      await remove("alice", "cv").expect(204);
      expect(await store().inner.get(current?.storage_key ?? "")).toBeNull();
      expect((await get("alice", "cv").expect(200)).body).toEqual({ cv: null });
      await get("alice", "cv/content").expect(404);
      await remove("alice", "cv").expect(404);
      expect(await queue()).toEqual([]);
    });
  });

  describe("propriété (ownership 3.A.3)", () => {
    it("B ne lit, ne remplace ni ne supprime jamais la photo ou le CV de A", async () => {
      const photo = png(200, 200);
      await upload("alice", "photo", photo, "a.png", "image/png").expect(200);
      await upload("alice", "cv", pdf(), "cv-alice.pdf", "application/pdf").expect(200);
      const alicePhoto = await row("alice", "PROFILE_PHOTO");
      const aliceCv = await row("alice", "CV_PDF");

      // Lecture : B ne voit que ses propres fichiers (aucun), même avec des identifiants forgés.
      const forgedQuery = `?candidateId=${accounts.alice.userId}&userId=${accounts.alice.userId}`;
      for (const path of ["photo", "cv"]) {
        const meta = await get("bob", `${path}${forgedQuery}`)
          .set("X-Candidate-Id", accounts.alice.userId)
          .set("X-User-Id", accounts.alice.userId)
          .expect(200);
        expect(meta.body, path).toEqual({ [path]: null });
        await get("bob", `${path}/content${forgedQuery}`)
          .set("X-Owner-Id", accounts.alice.userId)
          .expect(404);
        // Suppression : 404 pour B, fichiers de A intacts.
        await remove("bob", `${path}${forgedQuery}`).expect(404);
      }
      // Identifiant dans le chemin : aucune route.
      await get("bob", `photo/${accounts.alice.userId}`).expect(404);
      await auth(
        "bob",
        request(server()).get(`/v1/candidate/${accounts.alice.userId}/profile/photo`),
      ).expect(404);

      // Envoi par B avec identifiants forgés (paramètres, en-têtes) : le fichier appartient à B.
      const bobPhoto = await auth(
        "bob",
        request(server()).put(`/v1/candidate/profile/photo${forgedQuery}`),
      )
        .set("X-Candidate-Id", accounts.alice.userId)
        .set("X-Profile-Owner-Id", accounts.alice.userId)
        .attach("file", png(150, 150), { filename: "b.png", contentType: "image/png" })
        .expect(200);
      expect(bobPhoto.body.photo.width).toBe(150);
      // Identifiants forgés dans le corps multipart : refusés.
      for (const key of FORGED_KEYS) {
        await upload("bob", "cv", pdf(), "cv.pdf", "application/pdf")
          .field(key, accounts.alice.userId)
          .expect(400);
      }
      expect(await row("bob", "CV_PDF")).toBeUndefined();

      expect(await row("alice", "PROFILE_PHOTO")).toEqual(alicePhoto);
      expect(await row("alice", "CV_PDF")).toEqual(aliceCv);
      expect((await binary(get("alice", "photo/content")).expect(200)).body).toEqual(photo);
      expect((await get("bob", "photo").expect(200)).body.photo.width).toBe(150);
    });
  });

  describe("cohérence base / stockage", () => {
    it("échec d'écriture du nouvel objet : 503, ancien fichier conservé et servi, rien en attente", async () => {
      const before = await row("alice", "PROFILE_PHOTO");
      const oldContent = (await binary(get("alice", "photo/content")).expect(200)).body as Buffer;
      store().failPut = true;
      const response = await upload("alice", "photo", png(400, 400), "n.png", "image/png").expect(
        503,
      );
      expect(errorsOf(response)).toEqual([{ path: "", code: "storage_unavailable" }]);
      expect(await row("alice", "PROFILE_PHOTO")).toEqual(before);
      expect((await binary(get("alice", "photo/content")).expect(200)).body).toEqual(oldContent);
      expect(await queue()).toEqual([]);
    });

    it("échec en base après l'écriture : nouvel objet supprimé, ancien fichier conservé", async () => {
      const before = await row("alice", "CV_PDF");
      await sql().query(`CREATE FUNCTION it_fail_media() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'panne simulée'; END; $$`);
      await sql().query(`CREATE TRIGGER it_fail_media BEFORE INSERT OR UPDATE ON candidate_media
        FOR EACH ROW EXECUTE FUNCTION it_fail_media()`);
      try {
        await upload("alice", "cv", pdf(32), "nouveau.pdf", "application/pdf").expect(500);
      } finally {
        await sql().query("DROP TRIGGER it_fail_media ON candidate_media");
        await sql().query("DROP FUNCTION it_fail_media()");
      }
      const written = store().log[0]?.replace("put ", "") ?? "";
      expect(written).toMatch(KEY_PATTERN);
      expect(store().log).toEqual([`put ${written}`, `delete ${written}`]);
      expect(await store().inner.get(written)).toBeNull();
      expect(await row("alice", "CV_PDF")).toEqual(before);
      expect(await store().inner.get(before?.storage_key ?? "")).not.toBeNull();
      expect(await queue()).toEqual([]);
    });

    it("échec de suppression de l'ancien objet : remplacement réussi, ancienne clé en file, purgée ensuite", async () => {
      const before = await row("alice", "PROFILE_PHOTO");
      store().failDelete = true;
      await upload("alice", "photo", png(500, 500), "p.png", "image/png").expect(200);
      expect(await queue()).toEqual([
        { storage_key: before?.storage_key, reason: "REPLACED", attempts: 1 },
      ]);
      expect(await store().inner.get(before?.storage_key ?? "")).not.toBeNull();
      store().failDelete = false;
      await app?.get(CandidateMediaService).purgeReleased();
      expect(await store().inner.get(before?.storage_key ?? "")).toBeNull();
      expect(await queue()).toEqual([]);
    });

    it("envoi abandonné : purgé après le délai ; une clé encore référencée n'est jamais supprimée", async () => {
      const abandoned = "candidate-media/00000000-0000-4000-8000-000000000001";
      await store().inner.put(abandoned, Buffer.from("abandon"), "image/png");
      await sql().query(
        `INSERT INTO media_storage_deletions (storage_key, reason, created_at)
         VALUES ($1, 'UPLOAD_PENDING', now() - interval '1 hour')`,
        [abandoned],
      );
      const active = await row("alice", "PROFILE_PHOTO");
      await sql().query(
        "INSERT INTO media_storage_deletions (storage_key, reason) VALUES ($1, 'REPLACED')",
        [active?.storage_key],
      );
      await app?.get(CandidateMediaService).purgeReleased();
      expect(await store().inner.get(abandoned)).toBeNull();
      expect(await store().inner.get(active?.storage_key ?? "")).not.toBeNull();
      expect((await queue()).map((entry) => entry.storage_key)).toEqual([active?.storage_key]);
      await sql().query("DELETE FROM media_storage_deletions");
    });

    it("suppression du profil (cascade) : références supprimées, objets mis en file puis purgés", async () => {
      const photo = await row("bob", "PROFILE_PHOTO");
      await sql().query("DELETE FROM candidate_profiles WHERE user_id = $1", [accounts.bob.userId]);
      expect(await row("bob", "PROFILE_PHOTO")).toBeUndefined();
      expect(await queue()).toEqual([
        { storage_key: photo?.storage_key, reason: "DELETED", attempts: 0 },
      ]);
      await app?.get(CandidateMediaService).purgeReleased();
      expect(await store().inner.get(photo?.storage_key ?? "")).toBeNull();
      expect(await queue()).toEqual([]);
    });
  });

  describe("base de données", () => {
    it("contraintes : usage, type et taille par usage, clé générée, propriétaire candidat immuable", async () => {
      const insert = (values: string, params: unknown[]) =>
        sql().query(
          `INSERT INTO candidate_media
             (user_id, purpose, storage_key, mime_type, size_bytes, width, height, original_filename, sha256)
           VALUES ${values}`,
          params,
        );
      const sha = "a".repeat(64);
      const key = "candidate-media/00000000-0000-4000-8000-000000000002";
      await expect(
        insert("($1, 'CV_PDF', $2, 'application/pdf', 10, NULL, NULL, 'cv.pdf', $3)", [
          accounts.alice.userId,
          key,
          sha,
        ]),
      ).rejects.toMatchObject({ constraint: "candidate_media_pkey" });
      await expect(
        insert("($1, 'CV_PDF', $2, 'application/pdf', 10, NULL, NULL, 'cv.pdf', $3)", [
          accounts.carol.userId,
          key,
          sha,
        ]),
      ).rejects.toMatchObject({ code: "23503" });
      await auth("carol", request(server()).put("/v1/candidate/profile"))
        .send({ firstName: "Carol", lastName: "Test", visibility: "HIDDEN" })
        .expect(200);
      const refused: [string, unknown[]][] = [
        [
          "($1, 'CV_PDF', $2, 'image/png', 10, NULL, NULL, 'cv.pdf', $3)",
          [accounts.carol.userId, key, sha],
        ],
        [
          "($1, 'PROFILE_PHOTO', $2, 'image/png', 10, 100, 100, 'x.png', $3)",
          [accounts.carol.userId, key, sha],
        ],
        [
          "($1, 'PROFILE_PHOTO', $2, 'image/gif', 10, 100, 100, NULL, $3)",
          [accounts.carol.userId, key, sha],
        ],
        [
          "($1, 'CV_PDF', $2, 'application/pdf', 20000000, NULL, NULL, 'cv.pdf', $3)",
          [accounts.carol.userId, key, sha],
        ],
        [
          "($1, 'CV_PDF', $2, 'application/pdf', 10, NULL, NULL, '../cv.pdf', $3)",
          [accounts.carol.userId, key, sha],
        ],
        [
          "($1, 'VIDEO', $2, 'video/mp4', 10, NULL, NULL, NULL, $3)",
          [accounts.carol.userId, key, sha],
        ],
        [
          "($1, 'CV_PDF', 'uploads/cv.pdf', 'application/pdf', 10, NULL, NULL, 'cv.pdf', $2)",
          [accounts.carol.userId, sha],
        ],
      ];
      for (const [values, params] of refused) {
        await expect(insert(values, params), values).rejects.toMatchObject({ code: "23514" });
      }
      await expect(
        insert("($1, 'PROFILE_PHOTO', $2, 'image/png', 10, 100, 100, NULL, $3)", [
          accounts.recruiter.userId,
          key,
          sha,
        ]),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        sql().query("UPDATE candidate_media SET user_id = $1 WHERE user_id = $2", [
          accounts.carol.userId,
          accounts.alice.userId,
        ]),
      ).rejects.toMatchObject({ code: "23514" });
    });
  });

  describe("OpenAPI", () => {
    it("routes documentées : Bearer, 401, 403, 503 ; envoi : 409, 413, 415, 422", async () => {
      const document = (await request(server()).get("/openapi.json").expect(200)).body as {
        paths: Record<
          string,
          Record<string, { responses: Record<string, unknown>; security?: unknown }>
        >;
      };
      for (const resource of ["photo", "cv"]) {
        const operations = document.paths[`/v1/candidate/profile/${resource}`] ?? {};
        for (const method of ["get", "put", "delete"]) {
          expect(Object.keys(operations[method]?.responses ?? {}), `${method} ${resource}`).toEqual(
            expect.arrayContaining(["401", "403", "503"]),
          );
          expect(operations[method]?.security).toEqual([{ bearer: [] }]);
        }
        expect(Object.keys(operations["put"]?.responses ?? {})).toEqual(
          expect.arrayContaining(["200", "400", "409", "413", "415", "422"]),
        );
        expect(document.paths[`/v1/candidate/profile/${resource}/content`]?.["get"]).toBeDefined();
      }
    });
  });
});
