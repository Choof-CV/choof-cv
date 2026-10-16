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
} from "../../src/auth/verification-sender.js";
import { PUBLIC_LISTING_TEXT_VERSION } from "../../src/candidate-profile/candidate-video.schemas.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Fil public des CV vidéo, visible sans compte (ajout du 08/10/2026) : opt-in daté et versionné, présentation
// réduite, revérification à chaque lecture (visibilité, suspension, modération), retrait par la modération,
// débit limité. PostgreSQL et S3 JETABLES ; comptes et textes de TEST.

describe("fil public des CV vidéo (sans compte)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sent: VerificationMessage[] = [];
  const users: Record<string, { token: string; id: string }> = {};
  let videoId = "";

  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const as = (who: string, method: "get" | "post" | "put", path: string) => {
    const agent = request(server());
    return agent[method](`/v1/${path}`).set("Authorization", `Bearer ${users[who]?.token ?? ""}`);
  };
  const guest = (path: string) => request(server()).get(`/v1/${path}`);
  const share = (body: object) =>
    as("candidat", "put", `candidate/video-cvs/${videoId}/public-listing`).send(body);
  const listed = async () =>
    ((await guest("talents").expect(200)).body.items as { id: string }[]).map((item) => item.id);
  const signup = async (name: string, role: "CANDIDATE" | "RECRUITER") => {
    const identifier = `${name}.guest@example.com`;
    await request(server())
      .post("/v1/auth/register")
      .send({
        role,
        identifier,
        password: "mot-de-passe-test",
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    const result = await request(server())
      .post("/v1/auth/verify")
      .send({ identifier, code: sent.findLast((item) => item.to === identifier)?.code })
      .expect(200);
    users[name] = { token: result.body.session.token as string, id: result.body.user.id as string };
  };

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({ direction: "up", count: Infinity, database: connectionConfig(postgres) });
    db = await connect(postgres);
    app = await createTestApp({
      config: testConfig({
        database: connectionConfig(postgres) as ReturnType<typeof testConfig>["database"],
        media: s3.config,
      }),
      overrides: [
        {
          token: VERIFICATION_SENDER,
          value: {
            ensureAvailable() {},
            send(message: VerificationMessage) {
              sent.push(message);
              return Promise.resolve();
            },
          },
        },
      ],
    });
    await signup("candidat", "CANDIDATE");
    await sql().query(
      "INSERT INTO users(role,email,password_hash,status,verified_at) VALUES('ADMIN','admin.guest@example.com',$1,'ACTIVE',now())",
      [await hashPassword("mot-de-passe-test")],
    );
    users["admin"] = {
      id: "",
      token: (
        await request(server())
          .post("/v1/auth/login")
          .send({ identifier: "admin.guest@example.com", password: "mot-de-passe-test" })
          .expect(200)
      ).body.session.token as string,
    };
    await as("candidat", "put", "candidate/profile")
      .send({ firstName: "Salma", lastName: "Confidentielle", visibility: "VISIBLE" })
      .expect(200);
    const family = await sql().query<{ id: string }>(
      "INSERT INTO occupations(code,label_fr,label_ar,kind) VALUES('TEST_GUEST_FAMILY','Famille','test','FAMILY') RETURNING id",
    );
    const occupation = await sql().query<{ id: string }>(
      "INSERT INTO occupations(code,label_fr,label_ar,kind,parent_id,parent_kind) VALUES('TEST_GUEST_JOB','Développeuse','test','OCCUPATION',$1,'FAMILY') RETURNING id",
      [family.rows[0]?.id],
    );
    const skill = await sql().query<{ id: string }>(
      "INSERT INTO skills(code,label_fr,label_ar,status) VALUES('TEST_GUEST_SKILL','React','test','APPROVED') RETURNING id",
    );
    videoId = (
      await as("candidat", "post", "candidate/video-cvs")
        .attach("video", mp4({ durationMs: 45_000 }), {
          filename: "cv.mp4",
          contentType: "video/mp4",
        })
        .attach("thumbnail", jpeg(1080, 1920), {
          filename: "thumbnail.jpg",
          contentType: "image/jpeg",
        })
        .expect(201)
    ).body.videoCv.id as string;
    await app.get(CandidateVideoService).processPending(0);
    await as("candidat", "put", `candidate/video-cvs/${videoId}/metadata`)
      .send({
        title: "Développeuse web",
        occupationId: occupation.rows[0]?.id,
        skillIds: [skill.rows[0]?.id],
      })
      .expect(200);
    await as("candidat", "put", `candidate/video-cvs/${videoId}/subtitles`)
      .send({ language: "fr", cues: [{ startMs: 0, endMs: 3000, text: "Bonjour" }] })
      .expect(200);
    await as("candidat", "post", `candidate/video-cvs/${videoId}/publish`).expect(200);
  }, 240_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("par défaut : une vidéo publiée n'est PAS dans le fil public ; ses fichiers ne sont pas lisibles", async () => {
    const own = await as("candidat", "get", `candidate/video-cvs/${videoId}`).expect(200);
    expect(own.body.videoCv.publicListing).toEqual({
      enabled: false,
      consentedAt: null,
      textVersion: null,
      blockedReason: null,
    });
    expect(await listed()).toEqual([]);
    await guest(`talents/${videoId}/thumbnail`).expect(404);
    await guest(`talents/${videoId}/video`).expect(404);
  });

  it("opt-in : accord exigé sur le texte en vigueur, daté et versionné", async () => {
    const outdated = await share({ enabled: true }).expect(409);
    expect(outdated.body.errors[0].code).toBe("text_version_outdated");
    await share({ enabled: true, textVersion: "2000-01-01" }).expect(409);
    await share({ enabled: true, textVersion: PUBLIC_LISTING_TEXT_VERSION, extra: 1 }).expect(400);
    const shared = await share({ enabled: true, textVersion: PUBLIC_LISTING_TEXT_VERSION }).expect(
      200,
    );
    expect(shared.body.videoCv.publicListing).toMatchObject({
      enabled: true,
      textVersion: PUBLIC_LISTING_TEXT_VERSION,
      blockedReason: null,
    });
    expect(typeof shared.body.videoCv.publicListing.consentedAt).toBe("string");
  });

  it("sans compte : présentation réduite, jamais de nom de famille ni de coordonnées ; fichiers lisibles", async () => {
    const page = await guest("talents").expect(200);
    expect(page.body.items).toHaveLength(1);
    const item = page.body.items[0];
    expect(item).toMatchObject({
      id: videoId,
      video: { title: "Développeuse web", hasSubtitles: true },
      candidate: { firstName: "Salma" },
    });
    const text = JSON.stringify(page.body);
    for (const secret of ["Confidentielle", "candidat.guest@example.com", "video_key", "userId"]) {
      expect(text).not.toContain(secret);
    }
    expect(Object.keys(item.candidate).sort()).toEqual(
      ["availability", "availableFrom", "city", "firstName", "headline", "workTypes"].sort(),
    );
    await guest(`talents/${videoId}/thumbnail`).expect(200);
    const part = await guest(`talents/${videoId}/video`).set("Range", "bytes=0-99").expect(206);
    expect(part.headers["content-range"]).toMatch(/^bytes 0-99\//);
    const subtitles = await guest(`talents/${videoId}/subtitles`).expect(200);
    expect(subtitles.body.subtitles.cues[0].text).toBe("Bonjour");
    // Le fil public ne donne accès à rien d'autre : routes recruteur et photo toujours protégées.
    await guest(`recruiter/candidates/${videoId}`).expect(401);
    await guest(`talents/${videoId}/photo`).expect(404);
    await guest("talents?limit=11").expect(400);
  });

  it("revérifié à chaque lecture : profil masqué, compte suspendu, révocation du partage", async () => {
    await as("candidat", "put", "candidate/profile")
      .send({ firstName: "Salma", lastName: "Confidentielle", visibility: "ON_APPLICATION_ONLY" })
      .expect(200);
    expect(await listed()).toEqual([]);
    await guest(`talents/${videoId}/video`).expect(404);
    await as("candidat", "put", "candidate/profile")
      .send({ firstName: "Salma", lastName: "Confidentielle", visibility: "VISIBLE" })
      .expect(200);
    expect(await listed()).toEqual([videoId]);

    await sql().query(
      "UPDATE users SET status = 'SUSPENDED', suspended_at = now(), suspension_reason = 'Test' WHERE id = $1",
      [users["candidat"]?.id],
    );
    expect(await listed()).toEqual([]);
    await sql().query(
      "UPDATE users SET status = 'ACTIVE', suspended_at = NULL, suspension_reason = NULL WHERE id = $1",
      [users["candidat"]?.id],
    );
    expect(await listed()).toEqual([videoId]);

    const revoked = await share({ enabled: false }).expect(200);
    expect(revoked.body.videoCv.publicListing.enabled).toBe(false);
    // Traçabilité : la date du dernier accord est conservée.
    expect(typeof revoked.body.videoCv.publicListing.consentedAt).toBe("string");
    expect(await listed()).toEqual([]);
  });

  it("modération : retrait motivé et journalisé, candidat notifié, réactivation impossible jusqu'à la levée", async () => {
    await share({ enabled: true, textVersion: PUBLIC_LISTING_TEXT_VERSION }).expect(200);
    const path = `admin/video-cvs/${videoId}/public-listing`;
    await as("admin", "post", `${path}/remove`).send({}).expect(400);
    await as("candidat", "post", `${path}/remove`).send({ reason: "Test" }).expect(403);
    const removed = await as("admin", "post", `${path}/remove`)
      .send({ reason: "Tenue inadaptée pour un fil public." })
      .expect(200);
    expect(removed.body.videoCv.publicListing).toEqual({
      enabled: false,
      blockedReason: "Tenue inadaptée pour un fil public.",
    });
    expect(removed.body.videoCv.status).toBe("PUBLISHED");
    expect(await listed()).toEqual([]);
    const notification = await sql().query<{ status: string }>(
      "SELECT data->>'status' AS status FROM notifications WHERE user_id = $1 AND type = 'VIDEO_CV_MODERATION'",
      [users["candidat"]?.id],
    );
    expect(notification.rows.map((row) => row.status)).toEqual(["PUBLIC_LISTING_REMOVED"]);
    const blocked = await share({ enabled: true, textVersion: PUBLIC_LISTING_TEXT_VERSION }).expect(
      409,
    );
    expect(blocked.body.errors[0].code).toBe("public_listing_blocked");
    const own = await as("candidat", "get", `candidate/video-cvs/${videoId}`).expect(200);
    expect(own.body.videoCv.publicListing.blockedReason).toBe(
      "Tenue inadaptée pour un fil public.",
    );

    await as("admin", "post", `${path}/restore`).send({}).expect(200);
    // Jamais réactivée d'office : le candidat choisit de nouveau.
    expect(await listed()).toEqual([]);
    await share({ enabled: true, textVersion: PUBLIC_LISTING_TEXT_VERSION }).expect(200);
    expect(await listed()).toEqual([videoId]);
    const decisions = await sql().query<{ decision: string }>(
      "SELECT decision FROM moderation_decisions WHERE object_type = 'VIDEO_CV' AND object_id = $1 ORDER BY created_at",
      [videoId],
    );
    expect(decisions.rows.map((row) => row.decision)).toEqual(["RESTRICT", "REINSTATE"]);
    const stats = await as("admin", "get", "admin/stats").expect(200);
    expect(stats.body.activation.videosPubliclyListed).toBe(1);
    expect(stats.body.moderation.videosRemovedFromPublicFeed).toBe(0);
  });

  it("export des données : choix de partage public et date de l'accord inclus", async () => {
    const exported = JSON.stringify(
      (await as("candidat", "get", "account/data-export").expect(200)).body,
    );
    expect(exported).toContain('"public_listing":true');
    expect(exported).toContain(`"public_listing_text_version":"${PUBLIC_LISTING_TEXT_VERSION}"`);
    expect(exported).toMatch(/"public_listing_consented_at":"\d{4}-/);
  });

  it("vidéo remplacée : partage public retiré (nouvel accord exigé pour le nouveau contenu)", async () => {
    await as("candidat", "put", `candidate/video-cvs/${videoId}/media`)
      .attach("video", mp4({ durationMs: 40_000 }), {
        filename: "cv2.mp4",
        contentType: "video/mp4",
      })
      .attach("thumbnail", jpeg(1080, 1920), { filename: "t2.jpg", contentType: "image/jpeg" })
      .expect(200);
    const own = await as("candidat", "get", `candidate/video-cvs/${videoId}`).expect(200);
    expect(own.body.videoCv.publicListing.enabled).toBe(false);
    expect(await listed()).toEqual([]);
  });

  it("débit limité par adresse : au-delà de 60 pages par minute, 429", async () => {
    let status = 200;
    for (let i = 0; i < 70 && status === 200; i += 1) {
      status = (await guest("talents")).status;
    }
    expect(status).toBe(429);
  });
});
