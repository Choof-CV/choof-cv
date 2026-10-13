import { createHmac } from "node:crypto";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
} from "../../src/auth/verification-sender.js";
import { CampaignMediaService } from "../../src/campaigns/campaign-media.service.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { LocalVideoProcessor } from "../../src/media/local-video-processor.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg } from "../media-fixtures.js";
import { command, decodeVideo, executable, realVideo } from "../real-video-fixture.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Streaming adaptatif (CDC §12.1, §12.2, §11 « liens limités dans le temps ») avec le VRAI encodeur FFmpeg,
// PostgreSQL et S3 JETABLES. Comptes, vidéo générée et textes de TEST uniquement.

describe("streaming adaptatif HLS des CV vidéo", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sent: VerificationMessage[] = [];
  const users: Record<string, { token: string; id: string }> = {};
  let videoId = "";
  let applicationId = "";
  let master = "";
  let input: Buffer = Buffer.alloc(0);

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
  const binary = (test: request.Test) =>
    test.buffer(true).parse((response, done) => {
      const parts: Buffer[] = [];
      response.on("data", (chunk: Buffer) => parts.push(chunk));
      response.on("end", () => done(null, Buffer.concat(parts)));
    });
  const text = (test: request.Test) =>
    test.buffer(true).parse((response, done) => {
      let body = "";
      response.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
      response.on("end", () => done(null, body));
    });
  const signup = async (name: string, role: "CANDIDATE" | "RECRUITER") => {
    const identifier = `${name}.stream@example.com`;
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
  /** Lecture d'une qualité comme un lecteur : liste, puis en-tête et morceaux par plages d'octets. */
  const readRendition = async (variantPath: string) => {
    const playlist = (await text(request(server()).get(variantPath)).expect(200)).body as string;
    const base = variantPath.slice(0, variantPath.lastIndexOf("/") + 1);
    const ranges = [...playlist.matchAll(/BYTERANGE[:=]"?(\d+)@(\d+)"?/g)].map((match) => ({
      length: Number(match[1]),
      offset: Number(match[2]),
    }));
    const parts: Buffer[] = [];
    for (const range of ranges) {
      const response = await binary(
        request(server())
          .get(`${base}data`)
          .set("Range", `bytes=${String(range.offset)}-${String(range.offset + range.length - 1)}`),
      ).expect(206);
      expect((response.body as Buffer).length).toBe(range.length);
      parts.push(response.body as Buffer);
    }
    return { playlist, bytes: Buffer.concat(parts) };
  };

  beforeAll(async () => {
    input = await realVideo();
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({ direction: "up", count: Infinity, database: connectionConfig(postgres) });
    db = await connect(postgres);
    const storage = new S3MediaStorage(s3.config);
    app = await createTestApp({
      config: testConfig({
        database: connectionConfig(postgres) as ReturnType<typeof testConfig>["database"],
        media: s3.config,
      }),
      overrides: [
        { token: MEDIA_STORAGE, value: storage },
        {
          token: VIDEO_PROCESSOR,
          value: new LocalVideoProcessor(storage, executable ?? "missing", command),
        },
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
    await sql().query("UPDATE video_cv_settings SET min_duration_seconds=1");
    await signup("candidat", "CANDIDATE");
    await signup("autre", "CANDIDATE");
    await signup("recruteur", "RECRUITER");
    await as("candidat", "put", "candidate/profile")
      .send({ firstName: "Candidat", lastName: "Streaming", visibility: "VISIBLE" })
      .expect(200);
    const company = await sql().query<{ id: string }>(
      "INSERT INTO companies(name) VALUES('Entreprise streaming') RETURNING id",
    );
    await sql().query("INSERT INTO company_members(company_id,user_id) VALUES($1,$2)", [
      company.rows[0]?.id,
      users["recruteur"]?.id,
    ]);
    const job = await sql().query<{ id: string }>(
      `INSERT INTO job_offers(company_id,title,description,status,published_at)
       VALUES($1,'Offre streaming','Description test','PUBLISHED',now()) RETURNING id`,
      [company.rows[0]?.id],
    );
    const family = await sql().query<{ id: string }>(
      "INSERT INTO occupations(code,label_fr,label_ar,kind) VALUES('TEST_STREAM_FAMILY','Famille','test','FAMILY') RETURNING id",
    );
    const occupation = await sql().query<{ id: string }>(
      "INSERT INTO occupations(code,label_fr,label_ar,kind,parent_id,parent_kind) VALUES('TEST_STREAM_JOB','Métier','test','OCCUPATION',$1,'FAMILY') RETURNING id",
      [family.rows[0]?.id],
    );

    const skill = await sql().query<{ id: string }>(
      "INSERT INTO skills(code,label_fr,label_ar,status) VALUES('TEST_STREAM_SKILL','Compétence','test','APPROVED') RETURNING id",
    );

    const uploaded = await as("candidat", "post", "candidate/video-cvs")
      .attach("video", input, { filename: "real.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "thumbnail.jpg", contentType: "image/jpeg" })
      .expect(201);
    videoId = uploaded.body.videoCv.id as string;
    expect(uploaded.body.videoCv.hasStream).toBe(false);
    await app.get(CandidateVideoService).processPending(0);
    await as("candidat", "put", `candidate/video-cvs/${videoId}/metadata`)
      .send({
        title: "Vidéo streaming",
        occupationId: occupation.rows[0]?.id,
        skillIds: [skill.rows[0]?.id],
      })
      .expect(200);
    await as("candidat", "post", `candidate/video-cvs/${videoId}/publish`).expect(200);
    applicationId = (
      await as("candidat", "post", "candidate/applications")
        .send({ jobOfferId: job.rows[0]?.id, videoCvId: videoId })
        .expect(201)
    ).body.application.id as string;
  }, 600_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("traitement : 3 qualités (360p, 540p, 720p) regroupées dans un seul objet, référencé", async () => {
    const own = await as("candidat", "get", `candidate/video-cvs/${videoId}`).expect(200);
    expect(own.body.videoCv.hasStream).toBe(true);
    const { rows } = await sql().query<{
      stream_key: string;
      stream_renditions: { width: number; height: number }[];
    }>("SELECT stream_key, stream_renditions FROM video_cvs WHERE id = $1", [videoId]);
    expect(rows[0]?.stream_renditions.map((r) => `${String(r.width)}x${String(r.height)}`)).toEqual(
      ["360x640", "540x960", "720x1280"],
    );
    const referenced = await sql().query(
      "SELECT 1 FROM media_storage_references WHERE storage_key = $1",
      [rows[0]?.stream_key],
    );
    expect(referenced.rowCount).toBeGreaterThan(0);
  });

  it("candidat : liste principale HLS, chaque qualité lisible par plages et décodable", async () => {
    const response = await text(
      as("candidat", "get", `candidate/video-cvs/${videoId}/video/stream.m3u8`),
    ).expect(200);
    expect(response.headers["content-type"]).toContain("application/vnd.apple.mpegurl");
    expect(response.headers["cache-control"]).toBe("private, no-store");
    master = response.body as string;
    const variants = master.split("\n").filter((line) => line.startsWith("/v1/streams/"));
    expect(variants).toHaveLength(3);
    expect(master).toMatch(/RESOLUTION=720x1280,CODECS="avc1\.[0-9a-f]{6}"/);
    for (const variant of variants) {
      const { playlist, bytes } = await readRendition(variant);
      expect(playlist).toContain("#EXT-X-ENDLIST");
      await decodeVideo(bytes);
    }
  });

  it("liens signés : falsifié, expiré, fichier inconnu ou objet non référencé → 404", async () => {
    const variant = master.split("\n").find((line) => line.startsWith("/v1/streams/")) ?? "";
    const token = variant.split("/")[3] ?? "";
    const [id, , signature] = token.split(".");
    await request(server())
      .get(variant.replace(token, `${id ?? ""}.9999999999.${signature ?? ""}`))
      .expect(404);
    const { rows } = await sql().query<{ signing_key: string }>(
      "SELECT signing_key FROM media_stream_settings",
    );
    const expired = `${id ?? ""}.1000`;
    const sign = (payload: string) =>
      createHmac("sha256", Buffer.from(rows[0]?.signing_key ?? "", "hex"))
        .update(payload)
        .digest("base64url");
    await request(server())
      .get(`/v1/streams/${expired}.${sign(expired)}/0.m3u8`)
      .expect(404);
    await request(server()).get(variant.replace("0.m3u8", "../secret")).expect(404);
    await request(server()).get(variant.replace("0.m3u8", "7.m3u8")).expect(404);
    const unknown = `00000000-0000-4000-8000-000000000000.9999999999`;
    await request(server())
      .get(`/v1/streams/${unknown}.${sign(unknown)}/data`)
      .expect(404);
  });

  it("droits : liste principale réservée au propriétaire et aux recruteurs autorisés ; session requise", async () => {
    await as("autre", "get", `candidate/video-cvs/${videoId}/video/stream.m3u8`).expect(404);
    await request(server()).get(`/v1/candidate/video-cvs/${videoId}/video/stream.m3u8`).expect(401);
    const feed = await as("recruteur", "get", "recruiter/candidates").expect(200);
    const item = (feed.body.items as { id: string; video: { hasStream: boolean } }[]).find(
      (candidate) => candidate.id === videoId,
    );
    expect(item?.video.hasStream).toBe(true);
    const fromFeed = await text(
      as("recruteur", "get", `recruiter/candidates/${videoId}/video/stream.m3u8`),
    ).expect(200);
    expect(fromFeed.body as string).toContain("#EXT-X-STREAM-INF");
  });

  it("candidature : streaming figé avec la vidéo, lisible par le recruteur", async () => {
    const copy = await sql().query<{ same: boolean }>(
      `SELECT a.stream_key = v.stream_key AS same FROM applications a JOIN video_cvs v ON v.id = a.video_cv_id
       WHERE a.id = $1`,
      [applicationId],
    );
    expect(copy.rows[0]?.same).toBe(true);
    const detail = await as("recruteur", "get", `recruiter/applications/${applicationId}`).expect(
      200,
    );
    expect(detail.body.application.video.hasStream).toBe(true);
    const playlist = await text(
      as("recruteur", "get", `recruiter/applications/${applicationId}/video/stream.m3u8`),
    ).expect(200);
    const variant = (playlist.body as string).split("\n").find((line) => line.startsWith("/v1/"));
    await request(server())
      .get(variant ?? "")
      .expect(200);
  });

  it("streaming remplacé : ancien objet mis en file de suppression, conservé tant que la candidature le référence", async () => {
    const before = await sql().query<{ stream_key: string }>(
      "SELECT stream_key FROM video_cvs WHERE id = $1",
      [videoId],
    );
    await sql().query(
      `UPDATE video_cvs SET stream_key = NULL, stream_size_bytes = NULL, stream_sha256 = NULL,
         stream_renditions = NULL WHERE id = $1`,
      [videoId],
    );
    const { rows } = await sql().query<{ reason: string | null; referenced: boolean }>(
      `SELECT (SELECT reason FROM media_storage_deletions WHERE storage_key = $1) AS reason,
              EXISTS (SELECT 1 FROM media_storage_references WHERE storage_key = $1) AS referenced`,
      [before.rows[0]?.stream_key],
    );
    expect(rows[0]).toEqual({ reason: "REPLACED", referenced: true });
    const own = await as("candidat", "get", `candidate/video-cvs/${videoId}`).expect(200);
    expect(own.body.videoCv.hasStream).toBe(false);
    await as("candidat", "get", `candidate/video-cvs/${videoId}/video/stream.m3u8`).expect(404);
  });

  it("annonce : vidéo en 3 qualités, lue en streaming par le recruteur et par le candidat ciblé", async () => {
    const id = (
      await as("recruteur", "post", "recruiter/campaigns")
        .send({
          title: "Annonce vidéo",
          body: "Rencontrez notre équipe.",
          kind: "RECRUITMENT",
          sponsored: false,
          endsAt: "2030-01-01T12:00:00Z",
          action: { kind: "COMPANY" },
          criteria: {},
        })
        .expect(201)
    ).body.campaign.id as string;
    await as("recruteur", "put", `recruiter/campaigns/${id}/video`)
      .attach("video", input, { filename: "annonce.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "t.jpg", contentType: "image/jpeg" })
      .expect(204);
    await app?.get(CampaignMediaService).processPending(0);
    const own = await as("recruteur", "get", `recruiter/campaigns/${id}`).expect(200);
    expect(own.body.campaign.media.video).toMatchObject({ status: "READY", hasStream: true });
    const fromOwner = await text(
      as("recruteur", "get", `recruiter/campaigns/${id}/media/video/stream.m3u8`),
    ).expect(200);
    expect(
      (fromOwner.body as string).split("\n").filter((line) => line.startsWith("/v1/streams/")),
    ).toHaveLength(3);
    // Candidat : seulement une annonce publiée qui lui est montrée.
    await as("candidat", "get", `candidate/campaigns/${id}/media/video/stream.m3u8`).expect(404);
    await as("recruteur", "post", `recruiter/campaigns/${id}/status`)
      .send({ status: "PUBLISHED" })
      .expect(200);
    const feed = await as("candidat", "get", "candidate/campaigns").expect(200);
    const shown = (
      feed.body.items as { id: string; media: { video: { hasStream: boolean } } }[]
    ).find((item) => item.id === id);
    expect(shown?.media.video.hasStream).toBe(true);
    const playlist = await text(
      as("candidat", "get", `candidate/campaigns/${id}/media/video/stream.m3u8`),
    ).expect(200);
    const variant = (playlist.body as string)
      .split("\n")
      .find((line) => line.startsWith("/v1/streams/"));
    const { bytes } = await readRendition(variant ?? "");
    await decodeVideo(bytes);
    const { rows } = await sql().query<{ referenced: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM media_storage_references r JOIN professional_campaigns m
         ON m.stream_key = r.storage_key WHERE m.id = $1) AS referenced`,
      [id],
    );
    expect(rows[0]?.referenced).toBe(true);
  });
});
