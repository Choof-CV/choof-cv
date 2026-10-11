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
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4, png } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Liens de fichiers privés à durée limitée (CDC §11) : le lien remplace l'en-tête de session pour UNE adresse, en
// lecture, une heure ; les contrôles d'accès de la route s'appliquent toujours. PostgreSQL et S3 JETABLES.

const PHOTO = "/v1/candidate/profile/photo/content";

describe("liens de fichiers à durée limitée", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sent: VerificationMessage[] = [];
  const users: Record<string, { token: string; id: string }> = {};
  const photo = png(200, 200);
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
  const links = async (who: string, paths: string[]) =>
    (await as(who, "post", "media-links").send({ paths }).expect(200)).body.links as {
      path: string;
      url: string;
      expiresAt: string;
    }[];
  const binary = (test: request.Test) =>
    test.buffer(true).parse((response, done) => {
      const parts: Buffer[] = [];
      response.on("data", (part: Buffer) => parts.push(part));
      response.on("end", () => done(null, Buffer.concat(parts)));
    });
  const login = async (name: string) => {
    const result = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: `${name}.links@example.com`, password: "mot-de-passe-test" })
      .expect(200);
    users[name] = { token: result.body.session.token as string, id: result.body.user.id as string };
  };
  const signup = async (name: string) => {
    const identifier = `${name}.links@example.com`;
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
      .send({ firstName: name, lastName: "Liens", visibility: "VISIBLE" })
      .expect(200);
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
    await signup("alice");
    await signup("bob");
    await as("alice", "put", "candidate/profile/photo")
      .attach("file", photo, { filename: "photo.png", contentType: "image/png" })
      .expect(200);
    videoId = (
      await as("alice", "post", "candidate/video-cvs")
        .attach("video", mp4({ durationMs: 45_000 }), {
          filename: "v.mp4",
          contentType: "video/mp4",
        })
        .attach("thumbnail", jpeg(1080, 1920), { filename: "t.jpg", contentType: "image/jpeg" })
        .expect(201)
    ).body.videoCv.id as string;
  }, 240_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("lien émis pour la session : fichier servi sans en-tête, valable une heure", async () => {
    const [link] = await links("alice", [PHOTO]);
    expect(link?.url).toMatch(/^\/v1\/candidate\/profile\/photo\/content\?link=/);
    const remaining = new Date(link?.expiresAt ?? "").getTime() - Date.now();
    expect(remaining).toBeGreaterThan(55 * 60_000);
    expect(remaining).toBeLessThanOrEqual(60 * 60_000);
    const served = await binary(request(server()).get(link?.url ?? "")).expect(200);
    expect((served.body as Buffer).equals(photo)).toBe(true);
  });

  it("lien lié à son adresse et à la lecture : autre adresse, modification ou signature altérée → 401", async () => {
    const [link] = await links("alice", [PHOTO]);
    const query = (link?.url ?? "").slice((link?.url ?? "").indexOf("?"));
    await request(server()).get(`/v1/candidate/profile/cv/content${query}`).expect(401);
    await request(server()).put(`/v1/candidate/profile${query}`).send({}).expect(401);
    await request(server())
      .get((link?.url ?? "").replace(/.$/, (c) => (c === "A" ? "B" : "A")))
      .expect(401);
    await request(server()).get(`${PHOTO}?link=n.importe.quoi`).expect(401);
  });

  it("lien expiré → 401", async () => {
    const { rows } = await sql().query<{ signing_key: string }>(
      "SELECT signing_key FROM media_stream_settings",
    );
    const session = (
      await sql().query<{ id: string }>(
        "SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL LIMIT 1",
        [users["alice"]?.id],
      )
    ).rows[0]?.id;
    const key = createHmac("sha256", Buffer.from(rows[0]?.signing_key ?? "", "hex"))
      .update("media-link")
      .digest();
    const expired = Math.floor(Date.now() / 1000) - 10;
    const signature = createHmac("sha256", key)
      .update(`GET\n${PHOTO}\n${session ?? ""}\n${String(expired)}`)
      .digest("base64url");
    await request(server())
      .get(`${PHOTO}?link=${session ?? ""}.${String(expired)}.${signature}`)
      .expect(401);
  });

  it("contrôles d'accès de la route conservés : le lien d'un autre candidat ne donne pas accès", async () => {
    const [own] = await links("alice", [`/v1/candidate/video-cvs/${videoId}/thumbnail`]);
    await request(server())
      .get(own?.url ?? "")
      .expect(200);
    const [foreign] = await links("bob", [`/v1/candidate/video-cvs/${videoId}/thumbnail`]);
    await request(server())
      .get(foreign?.url ?? "")
      .expect(404);
  });

  it("émission : adresse hors fichiers privés, trop d'adresses ou sans session → refusé", async () => {
    await as("alice", "post", "media-links")
      .send({ paths: ["/v1/auth/me"] })
      .expect(400);
    await as("alice", "post", "media-links")
      .send({ paths: Array.from({ length: 51 }, () => PHOTO) })
      .expect(400);
    await request(server())
      .post("/v1/media-links")
      .send({ paths: [PHOTO] })
      .expect(401);
  });

  it("déconnexion ou compte suspendu : liens refusés aussitôt", async () => {
    const [link] = await links("alice", [PHOTO]);
    await as("alice", "post", "auth/logout").expect(204);
    await request(server())
      .get(link?.url ?? "")
      .expect(401);
    await login("alice");
    const [fresh] = await links("alice", [PHOTO]);
    await sql().query(
      "UPDATE users SET status = 'SUSPENDED', suspended_at = now(), suspension_reason = 'Test.' WHERE id = $1",
      [users["alice"]?.id],
    );
    await request(server())
      .get(fresh?.url ?? "")
      .expect(401);
  });
});
