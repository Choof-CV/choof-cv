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
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Reprise d'un téléversement interrompu (CDC §12.2) : envoi par morceaux, coupure simulée (réponse perdue), reprise
// à la position reçue, vidéo reconstituée à l'identique. PostgreSQL et S3 JETABLES ; comptes de TEST.

const MIB = 1024 * 1024;

describe("envoi de vidéo par morceaux, avec reprise", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: S3MediaStorage;
  const sent: VerificationMessage[] = [];
  const users: Record<string, { token: string; id: string }> = {};
  const video = mp4({ durationMs: 45_000, mdatBytes: Math.round(2.5 * MIB) });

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
  const start = (who = "candidat", size = video.length) =>
    as(who, "post", "candidate/video-uploads").send({ sizeBytes: size, mimeType: "video/mp4" });
  const chunk = (id: string, position: number, bytes: Buffer, who = "candidat") =>
    as(who, "put", `candidate/video-uploads/${id}/chunks/${String(position)}`)
      .set("Content-Type", "application/octet-stream")
      .send(bytes);
  const sendAll = async (id: string, from = 0) => {
    for (let position = from; position < video.length; position += MIB) {
      await chunk(id, position, video.subarray(position, position + MIB)).expect(200);
    }
  };
  const binary = (test: request.Test) =>
    test.buffer(true).parse((response, done) => {
      const parts: Buffer[] = [];
      response.on("data", (part: Buffer) => parts.push(part));
      response.on("end", () => done(null, Buffer.concat(parts)));
    });
  const chunkKeys = async (id: string) =>
    (
      await sql().query<{ storage_key: string }>(
        "SELECT storage_key FROM video_upload_chunks WHERE upload_id = $1",
        [id],
      )
    ).rows.map((row) => row.storage_key);
  const signup = async (name: string) => {
    const identifier = `${name}.uploads@example.com`;
    await request(server())
      .post("/v1/auth/register")
      .send({
        role: "CANDIDATE",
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
    await as(name, "put", "candidate/profile")
      .send({ firstName: name, lastName: "Envoi", visibility: "VISIBLE" })
      .expect(200);
  };

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({ direction: "up", count: Infinity, database: connectionConfig(postgres) });
    db = await connect(postgres);
    storage = new S3MediaStorage(s3.config);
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
    await signup("candidat");
    await signup("autre");
  }, 240_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("coupure (réponse perdue) puis reprise : vidéo reconstituée à l'identique, morceaux supprimés", async () => {
    const opened = await start().expect(201);
    const id = opened.body.upload.id as string;
    expect(opened.body.upload).toMatchObject({
      sizeBytes: video.length,
      receivedBytes: 0,
      chunkSizeBytes: MIB,
    });
    await chunk(id, 0, video.subarray(0, MIB)).expect(200);
    // Le même morceau renvoyé (réponse perdue) : refusé avec la position attendue, sans doublon.
    const again = await chunk(id, 0, video.subarray(0, MIB)).expect(409);
    expect(again.body.receivedBytes).toBe(MIB);
    // L'application relit l'avancement et reprend à cet endroit.
    const status = await as("candidat", "get", `candidate/video-uploads/${id}`).expect(200);
    expect(status.body.upload.receivedBytes).toBe(MIB);
    await sendAll(id, status.body.upload.receivedBytes as number);
    const keys = await chunkKeys(id);
    expect(keys).toHaveLength(3);

    const created = await as("candidat", "post", "candidate/video-cvs")
      .field("uploadId", id)
      .attach("thumbnail", jpeg(1080, 1920), { filename: "t.jpg", contentType: "image/jpeg" })
      .expect(201);
    const videoId = created.body.videoCv.id as string;
    const stored = await binary(
      as("candidat", "get", `candidate/video-cvs/${videoId}/video`),
    ).expect(200);
    expect((stored.body as Buffer).equals(video)).toBe(true);
    await as("candidat", "get", `candidate/video-uploads/${id}`).expect(404);
    for (const key of keys) expect(await storage.get(key)).toBeNull();
  });

  it("morceau hors de la position attendue, trop gros, mauvais type ou dépassant la taille annoncée : refusé", async () => {
    const id = (await start().expect(201)).body.upload.id as string;
    expect((await chunk(id, MIB, video.subarray(0, MIB)).expect(409)).body.receivedBytes).toBe(0);
    await chunk(id, 0, Buffer.alloc(2 * MIB + 1)).expect(413);
    await as("candidat", "put", `candidate/video-uploads/${id}/chunks/0`)
      .set("Content-Type", "application/json")
      .send({ data: "x" })
      .expect(415);
    const small = (await start("candidat", 10).expect(201)).body.upload.id as string;
    await chunk(small, 0, Buffer.alloc(11)).expect(400);
    await chunk(small, 0, Buffer.alloc(0)).expect(400);
  });

  it("vidéo incomplète, champ inattendu ou vidéo envoyée en plus : création refusée", async () => {
    const id = (await start().expect(201)).body.upload.id as string;
    await chunk(id, 0, video.subarray(0, MIB)).expect(200);
    const incomplete = await as("candidat", "post", "candidate/video-cvs")
      .field("uploadId", id)
      .attach("thumbnail", jpeg(1080, 1920), { filename: "t.jpg", contentType: "image/jpeg" })
      .expect(409);
    expect(incomplete.body.receivedBytes).toBe(MIB);
    await as("candidat", "post", "candidate/video-cvs")
      .field("ownerId", users["autre"]?.id ?? "")
      .attach("thumbnail", jpeg(1080, 1920), { filename: "t.jpg", contentType: "image/jpeg" })
      .expect(400);
    await as("candidat", "post", "candidate/video-cvs")
      .field("uploadId", id)
      .attach("video", video, { filename: "v.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(1080, 1920), { filename: "t.jpg", contentType: "image/jpeg" })
      .expect(400);
  });

  it("session personnelle ; une nouvelle session remplace l'ancienne et libère ses morceaux", async () => {
    const id = (await start().expect(201)).body.upload.id as string;
    await chunk(id, 0, video.subarray(0, MIB)).expect(200);
    await as("autre", "get", `candidate/video-uploads/${id}`).expect(404);
    await chunk(id, MIB, video.subarray(MIB, 2 * MIB), "autre").expect(404);
    const [key] = await chunkKeys(id);
    await start().expect(201);
    await as("candidat", "get", `candidate/video-uploads/${id}`).expect(404);
    expect(await storage.get(key ?? "")).toBeNull();
    await request(server()).post("/v1/candidate/video-uploads").send({}).expect(401);
  });

  it("remplacement de la vidéo par un envoi en morceaux", async () => {
    const { rows } = await sql().query<{ id: string }>(
      "SELECT id FROM video_cvs WHERE user_id = $1",
      [users["candidat"]?.id],
    );
    const id = (await start().expect(201)).body.upload.id as string;
    await sendAll(id);
    await as("candidat", "put", `candidate/video-cvs/${rows[0]?.id ?? ""}/media`)
      .field("uploadId", id)
      .attach("thumbnail", jpeg(1080, 1920), { filename: "t.jpg", contentType: "image/jpeg" })
      .expect(200);
    await as("candidat", "get", `candidate/video-uploads/${id}`).expect(404);
  });
});
