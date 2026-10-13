import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { hashPassword } from "../../src/auth/credentials.js";
import { CampaignMediaService } from "../../src/campaigns/campaign-media.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { createTestApp, testConfig } from "../helpers.js";
import { EXIF_MARKER, jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Médias des annonces professionnelles (CDC §7.5) : API, PostgreSQL 18.6 et stockage S3 JETABLES. Données de TEST.

type Who = "a" | "b" | "candidate" | "admin";
const PASSWORD = "mot-de-passe-test";

describe("annonces professionnelles : image et vidéo verticale", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: S3MediaStorage | undefined;
  const tokens = {} as Record<Who, string>;
  let campaign = "";

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const as = (who: Who, method: "get" | "post" | "put" | "delete", path: string) => {
    const agent = request(server());
    return agent[method](`/v1/${path}`).set("Authorization", `Bearer ${tokens[who]}`);
  };
  const account = async (who: Who, role: string) => {
    const email = `${who}.media@example.com`;
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ($1, $2, $3, 'ACTIVE', now()) RETURNING id`,
      [role, email, await hashPassword(PASSWORD)],
    );
    const login = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: email, password: PASSWORD })
      .expect(200);
    tokens[who] = login.body.session.token as string;
    return rows[0]?.id ?? "";
  };
  const draft = async (who: Who = "a") =>
    (
      await as(who, "post", "recruiter/campaigns")
        .send({
          title: "Journée de recrutement",
          body: "Venez rencontrer nos équipes.",
          kind: "RECRUITMENT_DAY",
          sponsored: true,
          endsAt: "2030-01-01T12:00:00Z",
          action: { kind: "COMPANY" },
          criteria: {},
        })
        .expect(201)
    ).body.campaign.id as string;
  const uploadVideo = (who: Who, id: string, video = mp4()) =>
    as(who, "put", `recruiter/campaigns/${id}/video`)
      .attach("video", video, { filename: "annonce.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), {
        filename: "miniature.jpg",
        contentType: "image/jpeg",
      });
  const keysOf = async (id: string) =>
    (
      await sql().query<{
        image_key: string | null;
        video_key: string | null;
        thumbnail_key: string | null;
      }>("SELECT image_key, video_key, thumbnail_key FROM professional_campaigns WHERE id = $1", [
        id,
      ])
    ).rows[0];

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    db = await connect(postgres);
    storage = new S3MediaStorage(s3.config);
    app = await createTestApp({
      config: testConfig({
        database: connectionConfig(postgres) as ReturnType<typeof testConfig>["database"],
        media: s3.config,
      }),
      overrides: [
        { token: MEDIA_STORAGE, value: storage },
        { token: VIDEO_PROCESSOR, value: new VerificationVideoProcessor(storage) },
      ],
    });
    for (const who of ["a", "b"] as const) {
      const userId = await account(who, "RECRUITER");
      const { rows } = await sql().query<{ id: string }>(
        "INSERT INTO companies (name) VALUES ($1) RETURNING id",
        [`Entreprise ${who}`],
      );
      await sql().query("INSERT INTO company_members (company_id, user_id) VALUES ($1, $2)", [
        rows[0]?.id,
        userId,
      ]);
    }
    const candidate = await account("candidate", "CANDIDATE");
    await sql().query(
      "INSERT INTO candidate_profiles (user_id, first_name, last_name, visibility) VALUES ($1, 'Candidat', 'Test', 'VISIBLE')",
      [candidate],
    );
    await account("admin", "ADMIN");
    campaign = await draft();
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("image : enregistrée sans métadonnées EXIF, décrite dans l'annonce, lisible par son entreprise", async () => {
    await as("a", "put", `recruiter/campaigns/${campaign}/image`)
      .attach("image", jpeg(800, 600, { exif: true }), {
        filename: "affiche.jpg",
        contentType: "image/jpeg",
      })
      .expect(204);
    const view = (await as("a", "get", `recruiter/campaigns/${campaign}`).expect(200)).body
      .campaign;
    expect(view.media).toEqual({
      image: { mimeType: "image/jpeg", width: 800, height: 600 },
      video: null,
    });
    const image = await as("a", "get", `recruiter/campaigns/${campaign}/media/image`)
      .buffer(true)
      .expect(200);
    expect(image.headers["content-type"]).toBe("image/jpeg");
    expect((image.body as Buffer).includes(Buffer.from(EXIF_MARKER, "latin1"))).toBe(false);
  });

  it("vidéo : contrôlée, traitée en arrière-plan ; publication refusée tant qu'elle est en traitement", async () => {
    await uploadVideo("a", campaign).expect(204);
    // Le processeur de test est quasi instantané : on se place en cours de traitement pour tester la règle.
    await app?.get(CampaignMediaService).processPending(0);
    await sql().query(
      "UPDATE professional_campaigns SET video_status = 'PROCESSING', video_uploaded_at = now() - interval '1 minute' WHERE id = $1",
      [campaign],
    );
    const processing = (await as("a", "get", `recruiter/campaigns/${campaign}`).expect(200)).body
      .campaign;
    expect(processing.media.video).toMatchObject({
      status: "PROCESSING",
      width: 1080,
      height: 1920,
    });
    const refused = await as("a", "post", `recruiter/campaigns/${campaign}/status`)
      .send({ status: "PUBLISHED" })
      .expect(409);
    expect(refused.body.errors).toEqual([{ path: "video", code: "processing" }]);

    await app?.get(CampaignMediaService).processPending(0);
    const ready = (await as("a", "get", `recruiter/campaigns/${campaign}`).expect(200)).body
      .campaign;
    expect(ready.media.video).toMatchObject({ status: "READY", durationMs: 45_000 });
    await as("a", "post", `recruiter/campaigns/${campaign}/status`)
      .send({ status: "PUBLISHED" })
      .expect(200);
  });

  it("fichiers refusés : vidéo horizontale, miniature manquante, fichier qui n'est pas une vidéo", async () => {
    const other = await draft();
    const landscape = await uploadVideo("a", other, mp4({ width: 1920, height: 1080 })).expect(422);
    expect(landscape.body.errors).toEqual([{ path: "video", code: "orientation" }]);
    const noThumbnail = await as("a", "put", `recruiter/campaigns/${other}/video`)
      .attach("video", mp4(), { filename: "annonce.mp4", contentType: "video/mp4" })
      .expect(400);
    expect(noThumbnail.body.errors).toEqual([{ path: "thumbnail", code: "required" }]);
    await as("a", "put", `recruiter/campaigns/${other}/image`)
      .attach("image", Buffer.from("pas une image"), {
        filename: "affiche.jpg",
        contentType: "image/jpeg",
      })
      .expect((response) => expect([415, 422]).toContain(response.status));
    expect(await keysOf(other)).toEqual({ image_key: null, video_key: null, thumbnail_key: null });
  });

  it("candidat : lit l'image, la miniature et la vidéo (plage d'octets) d'une annonce qui lui est montrée", async () => {
    const feed = (await as("candidate", "get", "candidate/campaigns").expect(200)).body.items as {
      id: string;
    }[];
    expect(feed.map((item) => item.id)).toContain(campaign);
    await as("candidate", "get", `candidate/campaigns/${campaign}/media/image`).expect(200);
    await as("candidate", "get", `candidate/campaigns/${campaign}/media/thumbnail`).expect(200);
    const partial = await as("candidate", "get", `candidate/campaigns/${campaign}/media/video`)
      .set("Range", "bytes=0-99")
      .buffer(true)
      .expect(206);
    expect(partial.headers["content-range"]).toMatch(/^bytes 0-99\/\d+$/);
    await as("candidate", "get", `candidate/campaigns/${campaign}/media/autre`).expect(404);
  });

  it("accès : autre entreprise et brouillon refusés au candidat (404) ; administration autorisée", async () => {
    const hidden = await draft();
    await as("a", "put", `recruiter/campaigns/${hidden}/image`)
      .attach("image", jpeg(400, 400), { filename: "a.jpg", contentType: "image/jpeg" })
      .expect(204);
    await as("candidate", "get", `candidate/campaigns/${hidden}/media/image`).expect(404);
    await as("b", "get", `recruiter/campaigns/${campaign}/media/image`).expect(404);
    await as("b", "put", `recruiter/campaigns/${hidden}/image`)
      .attach("image", jpeg(400, 400), { filename: "b.jpg", contentType: "image/jpeg" })
      .expect(404);
    await as("admin", "get", `admin/campaigns/${hidden}/media/image`).expect(200);
    await as("candidate", "get", `admin/campaigns/${hidden}/media/image`).expect(403);
  });

  it("annonce publiée : médias figés (modifiables en brouillon seulement)", async () => {
    const changed = await as("a", "put", `recruiter/campaigns/${campaign}/image`)
      .attach("image", jpeg(400, 400), { filename: "nouvelle.jpg", contentType: "image/jpeg" })
      .expect(409);
    expect(changed.body.errors).toEqual([{ path: "status", code: "edit_draft_only" }]);
    await as("a", "delete", `recruiter/campaigns/${campaign}/video`).expect(409);
  });

  it("remplacement et retrait : anciens fichiers supprimés du stockage, aucune clé orpheline", async () => {
    const id = await draft();
    await as("a", "put", `recruiter/campaigns/${id}/image`)
      .attach("image", jpeg(400, 400), { filename: "1.jpg", contentType: "image/jpeg" })
      .expect(204);
    const first = await keysOf(id);
    await as("a", "put", `recruiter/campaigns/${id}/image`)
      .attach("image", jpeg(500, 500), { filename: "2.jpg", contentType: "image/jpeg" })
      .expect(204);
    expect(await storage?.get(first?.image_key ?? "")).toBeNull();

    await uploadVideo("a", id).expect(204);
    const withVideo = await keysOf(id);
    await as("a", "delete", `recruiter/campaigns/${id}/video`).expect(204);
    await as("a", "delete", `recruiter/campaigns/${id}/image`).expect(204);
    for (const key of [withVideo?.image_key, withVideo?.video_key, withVideo?.thumbnail_key]) {
      expect(await storage?.get(key ?? "")).toBeNull();
    }
    expect(
      (await as("a", "get", `recruiter/campaigns/${id}`).expect(200)).body.campaign.media,
    ).toEqual({
      image: null,
      video: null,
    });
    await as("a", "delete", `recruiter/campaigns/${id}/image`).expect(404);
    const pending = await sql().query("SELECT storage_key FROM media_storage_deletions");
    expect(pending.rows).toEqual([]);
  });
});
