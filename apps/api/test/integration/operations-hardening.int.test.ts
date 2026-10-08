import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { cpus, platform, release, totalmem } from "node:os";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { hashPassword } from "../../src/auth/credentials.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE, type MediaStorage } from "../../src/media/media-storage.js";
import { VIDEO_PROCESSOR, VerificationVideoProcessor } from "../../src/media/video-processor.js";
import { createTestApp, testConfig, LogCapture } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Disposable databases only. Memory media is a fixture, not a production provider or media backup.
class TestStorage implements MediaStorage {
  private readonly objects = new Map<string, Buffer>();
  async put(key: string, body: Buffer): Promise<void> {
    this.objects.set(key, body);
  }
  async get(key: string): Promise<Buffer | null> {
    return this.objects.get(key) ?? null;
  }
  async getRange(key: string, start: number, end: number): Promise<Buffer | null> {
    return this.objects.get(key)?.subarray(start, end + 1) ?? null;
  }
  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

let container: StartedPostgreSqlContainer | undefined;
let app: NestExpressApplication | undefined;
let db: pg.Client | undefined;
let restored: pg.Client | undefined;
const password = "local-hardening-test-password";
let candidateToken = "";
let recruiterToken = "";
let jobId = "";
let meetingId = "";
let conversationId = "";
const evidence: Record<string, unknown> = {};
const logs = new LogCapture();
function serverResponseMs(): number {
  const entry = logs.entries.findLast((entry) => typeof entry["responseTime"] === "number");
  const value = entry?.["responseTime"];
  if (typeof value !== "number") throw new Error("Missing pino HTTP server responseTime");
  return value;
}
type Json = Record<string, unknown>;

function server() {
  if (!app) throw new Error("test app unavailable");
  return app.getHttpServer();
}
async function call(
  token: string,
  method: "get" | "post" | "put",
  path: string,
  status: number,
  body?: Json,
) {
  const req = request(server())[method](`/v1/${path}`).set("Authorization", `Bearer ${token}`);
  return (await (body === undefined ? req : req.send(body)).expect(status)).body as Json;
}
async function insert(table: string, values: Json) {
  if (!db) throw new Error("test database unavailable");
  const keys = Object.keys(values);
  const result = await db.query<{ id: string }>(
    `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING id`,
    Object.values(values),
  );
  return result.rows[0]?.id ?? "";
}
beforeAll(async () => {
  container = await startPostgres();
  await migrate({ direction: "up", count: Infinity, database: connectionConfig(container) });
  db = await connect(container);
    // Synthetic fixture limit only; no default business/production limit is selected.
    await db.query("UPDATE recruiter_settings SET unverified_max_open_offers = 100 WHERE id");
  const storage = new TestStorage();
  app = await createTestApp({
    logs,
    config: testConfig({
      database: connectionConfig(container) as ReturnType<typeof testConfig>["database"],
    }),
    overrides: [
      { token: MEDIA_STORAGE, value: storage },
      { token: VIDEO_PROCESSOR, value: new VerificationVideoProcessor(storage) },
    ],
  });
  const hash = await hashPassword(password);
  for (const role of ["CANDIDATE", "RECRUITER"] as const) {
    await insert("users", {
      role,
      email: `${role.toLowerCase()}@hardening.example.test`,
      password_hash: hash,
      status: "ACTIVE",
      verified_at: new Date(),
    });
    const response = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: `${role.toLowerCase()}@hardening.example.test`, password })
      .expect(200);
    if (role === "CANDIDATE") candidateToken = response.body.session.token as string;
    else recruiterToken = response.body.session.token as string;
  }
  const regionId = await insert("regions", {
    code: "TEST_HARDENING_REGION",
    label_fr: "Test region",
    label_ar: "Test",
  });
  const cityId = await insert("cities", {
    code: "TEST_HARDENING_CITY",
    label_fr: "Test city",
    label_ar: "Test",
    region_id: regionId,
    latitude: 33.57,
    longitude: -7.59,
  });
  const sectorId = await insert("sectors", {
    code: "TEST_HARDENING_SECTOR",
    label_fr: "Test sector",
    label_ar: "Test",
  });
  const contractTypeId = await insert("contract_types", {
    code: "TEST_HARDENING_CONTRACT",
    label_fr: "Test contract",
    label_ar: "Test",
  });
  const familyId = await insert("occupations", {
    code: "TEST_HARDENING_FAMILY",
    label_fr: "Test family",
    label_ar: "Test",
    kind: "FAMILY",
  });
  const occupationId = await insert("occupations", {
    code: "TEST_HARDENING_JOB",
    label_fr: "Test job",
    label_ar: "Test",
    kind: "OCCUPATION",
    parent_id: familyId,
    parent_kind: "FAMILY",
  });
  const skillId = await insert("skills", {
    code: "TEST_HARDENING_SKILL",
    label_fr: "Test skill",
    label_ar: "Test",
    status: "APPROVED",
  });
  await call(candidateToken, "put", "candidate/profile", 200, {
    firstName: "Test",
    lastName: "Candidate",
    cityId,
    visibility: "VISIBLE",
    availability: "IMMEDIATE",
  });
  const upload = await request(server())
    .post("/v1/candidate/video-cvs")
    .set("Authorization", `Bearer ${candidateToken}`)
    .attach("video", mp4(), { filename: "test.mp4", contentType: "video/mp4" })
    .attach("thumbnail", jpeg(540, 960), { filename: "test.jpg", contentType: "image/jpeg" })
    .expect(201);
  const videoId = upload.body.videoCv.id as string;
  await app.get(CandidateVideoService).processPending(0);
  await call(candidateToken, "put", `candidate/video-cvs/${videoId}/metadata`, 200, {
    title: "Test video",
    occupationId,
    skillIds: [skillId],
  });
  await call(candidateToken, "post", `candidate/video-cvs/${videoId}/publish`, 200);
  await call(recruiterToken, "post", "recruiter/company", 201, {
    name: "Test company",
    cityId,
    sectorId,
    description: "Synthetic measurement fixture",
    representative: {
      firstName: "Test",
      lastName: "Recruiter",
      jobTitle: "RH",
      professionalEmail: "recruiter@hardening.example.test",
      professionalPhone: "0612345678",
    },
  });
  const job = await call(recruiterToken, "post", "recruiter/jobs", 201, {
    title: "Test offer",
    description: "Synthetic offer",
    cityId,
    occupationId,
    contractTypeId,
  });
  jobId = (job["job"] as { id: string }).id;
  await call(recruiterToken, "post", `recruiter/jobs/${jobId}/publish`, 200);
  const application = await call(candidateToken, "post", "candidate/applications", 201, {
    jobOfferId: jobId,
    videoCvId: videoId,
    attachCv: false,
  });
  const conversation = await call(candidateToken, "post", "candidate/conversations", 200, {
    applicationId: (application["application"] as { id: string }).id,
  });
  conversationId = (conversation["conversation"] as { id: string }).id;
  await call(candidateToken, "post", `candidate/conversations/${conversationId}/messages`, 201, {
    body: "Synthetic measurement message",
  });
  const meeting = await call(recruiterToken, "post", "recruiter/speed-meetings", 201, {
    title: "Test meeting",
    cityId,
    mode: "IN_PERSON",
    address: "Test address",
    access: "PUBLIC",
    date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    startTime: "10:00",
    endTime: "11:00",
    interviewMinutes: 10,
    places: 6,
  });
  meetingId = (meeting["speedMeeting"] as { id: string }).id;
  // Verified-company fixture; this nonurgent publication does not require verification. Test fixture SQL only, in the disposable database.
  await db.query("UPDATE companies SET verification_status = 'VERIFIED', verified_at = now()");
  await call(recruiterToken, "post", `recruiter/speed-meetings/${meetingId}/publish`, 200);
}, 180000);

afterAll(async () => {
  await app?.close();
  await restored?.end();
  await db?.end();
  await container?.stop();
});

it("measures successful populated API routes without asserting CDC screen acceptance", async () => {
  const cases: [string, string, string][] = [
    ["candidate jobs feed", candidateToken, "candidate/jobs"],
    ["recruiter discovery", recruiterToken, "recruiter/candidates"],
    ["offer detail", candidateToken, `candidate/jobs/${jobId}`],
    ["candidate profile", candidateToken, "candidate/profile"],
    ["messaging list", candidateToken, "candidate/conversations"],
    ["messaging messages", candidateToken, `candidate/conversations/${conversationId}/messages`],
    ["Speed Meeting list", candidateToken, "candidate/speed-meetings"],
    ["Speed Meeting detail", candidateToken, `candidate/speed-meetings/${meetingId}`],
  ];
  const rows: Json[] = [];
  for (const [name, token, path] of cases) {
    const samples: number[] = [];
    const serverSamples: number[] = [];
    for (let i = 0; i < 21; i++) {
      const start = performance.now();
      const body = await call(token, "get", path, 200);
      if (Array.isArray(body["items"])) expect(body["items"].length).toBeGreaterThan(0);
      const elapsed = performance.now() - start;
      if (i > 0) {
        samples.push(elapsed);
        serverSamples.push(serverResponseMs());
      }
    }
    samples.sort((a, b) => a - b);
    serverSamples.sort((a, b) => a - b);
    rows.push({
      name,
      n: samples.length,
      sortedSamplesMs: samples,
      sortedServerSamplesMs: serverSamples,
      medianMs: ((samples[9] ?? 0) + (samples[10] ?? 0)) / 2,
      p95Ms: samples[18],
      maxMs: samples[19],
      serverMedianMs: ((serverSamples[9] ?? 0) + (serverSamples[10] ?? 0)) / 2,
      serverP95Ms: serverSamples[18],
    });
  }
  const loginSamples: number[] = [];
  const loginServerSamples: number[] = [];
  for (let i = 0; i < 21; i++) {
    const start = performance.now();
    const response = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: "candidate@hardening.example.test", password })
      .expect(200);
    const elapsed = performance.now() - start;
    const serverMs = serverResponseMs();
    await call(response.body.session.token as string, "post", "auth/logout", 204);
    if (i > 0) {
      loginSamples.push(elapsed);
      loginServerSamples.push(serverMs);
    }
  }
  loginSamples.sort((a, b) => a - b);
  loginServerSamples.sort((a, b) => a - b);
  rows.unshift({
    name: "login",
    n: 20,
    sortedSamplesMs: loginSamples,
    sortedServerSamplesMs: loginServerSamples,
    medianMs: ((loginSamples[9] ?? 0) + (loginSamples[10] ?? 0)) / 2,
    p95Ms: loginSamples[18],
    maxMs: loginSamples[19],
    serverMedianMs: ((loginServerSamples[9] ?? 0) + (loginServerSamples[10] ?? 0)) / 2,
    serverP95Ms: loginServerSamples[18],
  });
  evidence["environment"] = {
    os: platform(),
    release: release(),
    cpu: cpus()[0]?.model,
    logicalCpus: cpus().length,
    ramBytes: totalmem(),
    database: (await db?.query<{ version: string }>("SELECT version() AS version"))?.rows[0]
      ?.version,
    dataset:
      "2 users, 1 company, 1 visible profile/published video, 1 published offer/application/conversation, 1 text message plus system messages, 1 published meeting",
    concurrentTestFiles: 1,
  };
  evidence["performance"] = {
    serverTiming:
      "pino-http responseTime: request receipt to response finish, including API/DB work; integer ms, excludes client/device/WAN",
    scope:
      "Sequential warm Supertest HTTP round trip, API + disposable PostgreSQL; memory media fixture; no device, WAN, render or load acceptance",
    rows,
  };
}, 60000);

async function fingerprint(client: pg.Client) {
  const tables = await client.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  const result: Json[] = [];
  for (const { tablename } of tables.rows) {
    const quoted = '"' + tablename.replaceAll('"', '""') + '"';
    const rows = await client.query<{ count: string; hash: string }>(
      `SELECT count(*)::text AS count, md5(COALESCE(string_agg(j, E'\\n' ORDER BY j), '')) AS hash FROM (SELECT row_to_json(t)::text AS j FROM ${quoted} t) s`,
    );
    result.push({ table: tablename, ...rows.rows[0] });
  }
  return result;
}
it("backs up a disposable test DB and restores and verifies a separate test DB", async () => {
  if (!container || !db) throw new Error("test database unavailable");
  const before = await fingerprint(db);
  const sequenceQuery =
    "SELECT sequencename, start_value::text, min_value::text, max_value::text, increment_by::text, cycle, cache_size::text, last_value::text FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename";
  const sequenceState = (await db.query(sequenceQuery)).rows;
  const commands = [
    [
      "pg_dump",
      "-U",
      container.getUsername(),
      "-d",
      container.getDatabase(),
      "--format=custom",
      "--no-owner",
      "--no-acl",
      "--file=/tmp/choofcv-test.dump",
    ],
    ["createdb", "-U", container.getUsername(), "choofcv_restore_it"],
    [
      "pg_restore",
      "-U",
      container.getUsername(),
      "-d",
      "choofcv_restore_it",
      "--exit-on-error",
      "--single-transaction",
      "--no-owner",
      "--no-acl",
      "/tmp/choofcv-test.dump",
    ],
  ];
  for (const command of commands) {
    const result = await container.exec(command);
    expect(result.exitCode, result.output).toBe(0);
  }
  restored = new pg.Client({ ...connectionConfig(container), database: "choofcv_restore_it" });
  await restored.connect();
  expect(await fingerprint(restored)).toEqual(before);
  expect((await restored.query(sequenceQuery)).rows).toEqual(sequenceState);
  const pending = await migrate({
    direction: "up",
    count: Infinity,
    database: { ...connectionConfig(container), database: "choofcv_restore_it" },
  });
  expect(pending).toEqual([]);
  evidence["backupRestore"] = {
    source: "choofcv_it (new disposable container)",
    target: "choofcv_restore_it (separate DB in same disposable container)",
    commands,
    tables: before,
    allRowsMatch: true,
    sequenceStateMatches: true,
    sequences: sequenceState,
    pendingMigrations: pending,
    mediaObjectsBackedUp: false,
  };
  const outputDir = process.env["CHOOFCV_EVIDENCE_DIR"];
  if (outputDir) {
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(
      join(outputDir, "hardening-evidence.json"),
      JSON.stringify(
        { measuredAt: new Date().toISOString(), node: process.version, ...evidence },
        null,
        2,
      ) + "\n",
    );
  }
  console.info(JSON.stringify(evidence));
}, 60000);
