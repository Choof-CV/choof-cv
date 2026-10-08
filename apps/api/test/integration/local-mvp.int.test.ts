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
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { LocalVideoProcessor } from "../../src/media/local-video-processor.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { probeVideo } from "../../src/media/video-inspection.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { command, executable, realVideo, decodeVideo } from "../real-video-fixture.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { startS3, type StartedS3 } from "./seaweedfs.js";

// Disposable PostgreSQL and S3, synthetic accounts. Missing real encoder fails this acceptance suite.
describe("local MVP: real encoded video and permanent erasure", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: ObservedStorage;
  let input: Buffer;
  let admin: string;
  const sent: VerificationMessage[] = [];
  const accounts: Record<string, { token: string; id: string }> = {};
  const accountOf = (name: string) => {
    const account = accounts[name];
    if (!account) throw new Error("test account missing");
    return account;
  };
  const sql = () => {
    if (!db) throw new Error("database missing");
    return db;
  };
  const server = () => {
    if (!app) throw new Error("app missing");
    return app.getHttpServer();
  };
  const as = (token: string, method: "get" | "post" | "put", path: string) =>
    request(server())[method](`/v1/${path}`).set("Authorization", `Bearer ${token}`);
  const binary = (test: request.Test) =>
    test.buffer(true).parse((response, done) => {
      const parts: Buffer[] = [];
      response.on("data", (chunk: Buffer) => parts.push(chunk));
      response.on("end", () => done(null, Buffer.concat(parts)));
    });
  const signup = async (name: string) => {
    const identifier = `${name}.local-mvp@example.com`;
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
    const account = {
      token: result.body.session.token as string,
      id: result.body.user.id as string,
    };
    accounts[name] = account;
    await as(account.token, "put", "candidate/profile")
      .send({ firstName: name, lastName: "Synthetic", visibility: "VISIBLE" })
      .expect(200);
    return account;
  };
  const upload = async (token: string, bytes: Buffer) => {
    const result = await as(token, "post", "candidate/video-cvs")
      .attach("video", bytes, { filename: "real.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "thumbnail.jpg", contentType: "image/jpeg" })
      .expect(201);
    return result.body.videoCv.id as string;
  };
  const keys = async (id: string) =>
    (
      await sql().query<{ video_key: string; thumbnail_key: string }>(
        "SELECT video_key,thumbnail_key FROM video_cvs WHERE id=$1",
        [id],
      )
    ).rows[0];
  const erase = (id: string, token = admin) =>
    as(token, "post", `admin/data-requests/${id}/erase`).send({ confirmRequestId: id });
  const deletion = async (token: string) =>
    (
      await as(token, "post", "account/deletion-request")
        .send({ password: "mot-de-passe-test" })
        .expect(202)
    ).body.request.id as string;

  beforeAll(async () => {
    input = await realVideo();
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({ direction: "up", count: Infinity, database: connectionConfig(postgres) });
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
    // A two-second generated fixture, not a change to the production duration policy.
    await sql().query("UPDATE video_cv_settings SET min_duration_seconds=1");
    await sql().query(
      "INSERT INTO users(role,email,password_hash,status,verified_at) VALUES('ADMIN','admin.local-mvp@example.com',$1,'ACTIVE',now())",
      [await hashPassword("mot-de-passe-test")],
    );
    admin = (
      await request(server())
        .post("/v1/auth/login")
        .send({ identifier: "admin.local-mvp@example.com", password: "mot-de-passe-test" })
        .expect(200)
    ).body.session.token as string;
    await signup("encoded");
    await signup("invalid");
    await signup("erased");
    await signup("held");
    await signup("retry");
  });
  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("decodes, compresses, generates thumbnail, persists replacement and protects private playback/ranges", async () => {
    const account = accountOf("encoded");
    const id = await upload(account.token, input);
    const old = await keys(id);
    await app?.get(CandidateVideoService).processPending(0);
    const result = await as(account.token, "get", `candidate/video-cvs/${id}`).expect(200);
    expect(result.body.videoCv).toMatchObject({ status: "DRAFT", width: 360, height: 640 });
    const processed = await keys(id);
    expect(processed?.video_key).not.toBe(old?.video_key);
    const full = await binary(as(account.token, "get", `candidate/video-cvs/${id}/video`)).expect(
      200,
    );
    expect(probeVideo(full.body as Buffer)).toMatchObject({
      ok: true,
      value: { width: 360, height: 640 },
    });
    await decodeVideo(full.body as Buffer);
    expect((full.body as Buffer).length).toBeLessThan(input.length);
    expect(await storage.inner.get(old?.video_key ?? "")).toBeNull();
    const image = await binary(
      as(account.token, "get", `candidate/video-cvs/${id}/thumbnail`),
    ).expect(200);
    expect((image.body as Buffer).subarray(0, 2)).toEqual(Buffer.from([255, 216]));
    const partial = await binary(
      as(account.token, "get", `candidate/video-cvs/${id}/video`).set("Range", "bytes=0-31"),
    ).expect(206);
    expect(partial.body).toEqual((full.body as Buffer).subarray(0, 32));
    await as(accountOf("invalid").token, "get", `candidate/video-cvs/${id}/video`).expect(404);
    await request(server()).get(`/v1/candidate/video-cvs/${id}/video`).expect(401);
    expect(full.headers["cache-control"]).toBe("private, no-store");
    const family = (
      await sql().query<{ id: string }>(
        "INSERT INTO occupations(code,label_fr,label_ar,kind) VALUES('TEST_LOCAL_FAMILY','Test family','test','FAMILY') RETURNING id",
      )
    ).rows[0]?.id;
    const occupation = (
      await sql().query<{ id: string }>(
        "INSERT INTO occupations(code,label_fr,label_ar,kind,parent_id,parent_kind) VALUES('TEST_LOCAL_JOB','Test job','test','OCCUPATION',$1,'FAMILY') RETURNING id",
        [family],
      )
    ).rows[0]?.id;
    const skill = (
      await sql().query<{ id: string }>(
        "INSERT INTO skills(code,label_fr,label_ar,status) VALUES('TEST_LOCAL_SKILL','Test skill','test','APPROVED') RETURNING id",
      )
    ).rows[0]?.id;
    await as(account.token, "put", `candidate/video-cvs/${id}/metadata`)
      .send({ title: "Real encoded test", occupationId: occupation, skillIds: [skill] })
      .expect(200);
    expect(
      (await as(account.token, "post", `candidate/video-cvs/${id}/publish`).expect(200)).body
        .videoCv.status,
    ).toBe("PUBLISHED");
    expect(
      (await as(account.token, "post", `candidate/video-cvs/${id}/archive`).expect(200)).body
        .videoCv.status,
    ).toBe("ARCHIVED");
  });
  it("retries a transient storage failure and eventually persists a real draft", async () => {
    const account = accountOf("retry");
    storage.failGet = true;
    const id = await upload(account.token, input);
    await app?.get(CandidateVideoService).processPending(0);
    expect(
      (await as(account.token, "get", `candidate/video-cvs/${id}`).expect(200)).body.videoCv.status,
    ).toBe("PROCESSING");
    storage.failGet = false;
    await app?.get(CandidateVideoService).processPending(0);
    expect(
      (await as(account.token, "get", `candidate/video-cvs/${id}`).expect(200)).body.videoCv.status,
    ).toBe("DRAFT");
  });
  it("refuses a header-only MP4 instead of declaring it processed", async () => {
    const account = accountOf("invalid");
    const id = await upload(account.token, mp4());
    await app?.get(CandidateVideoService).processPending(0);
    const result = await as(account.token, "get", `candidate/video-cvs/${id}`).expect(200);
    expect(result.body.videoCv).toMatchObject({
      status: "REFUSED",
      refusalReason: "PROCESSING_FAILED",
    });
  });
  it("erases persisted identity/profile/consents linkage/media, keeps failures pending, denies recovery and retries idempotently", async () => {
    const account = accountOf("erased");
    const id = await upload(account.token, input);
    await app?.get(CandidateVideoService).processPending(0);
    const stored = await keys(id);
    const requestId = await deletion(account.token);
    await erase(requestId, accountOf("encoded").token).expect(403);
    await as(admin, "post", `admin/data-requests/${requestId}/erase`)
      .send({ confirmRequestId: accountOf("encoded").id })
      .expect(400);
    storage.failDelete = true;
    expect((await erase(requestId).expect(200)).body).toEqual({
      completed: false,
      pendingMedia: 2,
    });
    expect((await sql().query("SELECT id FROM users WHERE id=$1", [account.id])).rowCount).toBe(0);
    expect(
      (await sql().query("SELECT user_id FROM candidate_profiles WHERE user_id=$1", [account.id]))
        .rowCount,
    ).toBe(0);
    expect((await sql().query("SELECT id FROM video_cvs WHERE id=$1", [id])).rowCount).toBe(0);
    expect(
      (await sql().query("SELECT user_id FROM user_consents WHERE user_id=$1", [account.id]))
        .rowCount,
    ).toBe(0);
    await as(account.token, "get", "account/data-export").expect(401);
    await as(account.token, "get", `candidate/video-cvs/${id}/video`).expect(401);
    await request(server())
      .post("/v1/auth/login")
      .send({ identifier: "erased.local-mvp@example.com", password: "mot-de-passe-test" })
      .expect(401);
    storage.failDelete = false;
    expect((await erase(requestId).expect(200)).body).toEqual({ completed: true, pendingMedia: 0 });
    expect(await storage.inner.get(stored?.video_key ?? "")).toBeNull();
    expect(await storage.inner.get(stored?.thumbnail_key ?? "")).toBeNull();
    expect((await erase(requestId).expect(200)).body.completed).toBe(true);
    expect(
      (
        await sql().query(
          "SELECT id FROM moderation_decisions WHERE object_type='DATA_REQUEST' AND object_id=$1",
          [requestId],
        )
      ).rowCount,
    ).toBe(1);
    expect(
      (await sql().query("SELECT status,user_id FROM data_requests WHERE id=$1", [requestId])).rows,
    ).toEqual([{ status: "COMPLETED", user_id: null }]);
  });
  it("retains report evidence and leaves the account intact when evidence is on hold", async () => {
    const account = accountOf("held");
    await sql().query(
      "INSERT INTO reports(reporter_user_id,reporter_role,target_type,target_id,category,description,evidence) VALUES($1,'CANDIDATE','VIDEO_CV',$2,'OTHER','TEST evidence', $3)",
      [accountOf("encoded").id, account.id, JSON.stringify({ subjectId: account.id })],
    );
    const requestId = await deletion(account.token);
    const response = await erase(requestId).expect(409);
    expect(JSON.stringify(response.body)).toContain("report_evidence_hold");
    expect((await sql().query("SELECT id FROM users WHERE id=$1", [account.id])).rowCount).toBe(1);
    expect(
      (
        await sql().query("SELECT request_id FROM data_erasure_jobs WHERE request_id=$1", [
          requestId,
        ])
      ).rowCount,
    ).toBe(0);
  });
});
