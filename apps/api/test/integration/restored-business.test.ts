import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Database } from "../../src/database/database.js";
import { loadApiConfig, type ApiConfig } from "../../src/config/app-config.js";
import { IdentityService } from "../../src/identity/service.js";
import { LEGAL_VERSION } from "../../src/identity/model.js";
import type { VerificationDelivery, VerificationMessage } from "../../src/identity/delivery.js";
import { CandidateVideoService } from "../../src/restored/candidate-profile/candidate-video.service.js";
import { SpeedMeetingReminders } from "../../src/restored/speed-meetings/speed-meeting-reminders.js";
import { SpeedMeetingsService } from "../../src/restored/speed-meetings/speed-meetings.service.js";
import type { LiveProvider } from "../../src/restored/speed-meetings/live-provider.js";
import { NativePushDispatcher } from "../../src/restored/notifications/native-push-dispatcher.js";
import {
  NativePushError,
  type NativeDevice,
  type NativeMessage,
  type NativePushProvider,
} from "../../src/restored/notifications/native-push-provider.js";
import type { MediaStorage } from "../../src/restored/media/media-storage.js";
import { migrateRestoredBusiness } from "../../src/restored/migrate.js";
import { createTestApp, LogCapture } from "../helpers.js";
import { jpeg, mp4 } from "../restored-media-fixtures.js";

class TestStorage implements MediaStorage {
  readonly files = new Map<string, Buffer>();
  async put(key: string, bytes: Buffer) {
    this.files.set(key, Buffer.from(bytes));
  }
  async get(key: string) {
    return this.files.get(key) ?? null;
  }
  async getRange(key: string, start: number, end: number) {
    return this.files.get(key)?.subarray(start, end + 1) ?? null;
  }
  async delete(key: string) {
    this.files.delete(key);
  }
}
class Delivery implements VerificationDelivery {
  readonly sent: VerificationMessage[] = [];
  async send(message: VerificationMessage) {
    this.sent.push(message);
  }
  code(id: string) {
    return this.sent.find((m) => m.id === id)?.code ?? "";
  }
}
class TestLive implements LiveProvider {
  available = true;
  readonly name = "test-live";
  readonly closed: string[] = [];
  async roomFor(event: string, registration: string, role: "COMPANY" | "CANDIDATE") {
    return {
      id: `${event}:${registration}`,
      token: `test-only-${role}`,
      serverUrl: "wss://isolated.example",
    };
  }
  async closeRoom(event: string, registration: string) {
    this.closed.push(`${event}:${registration}`);
  }
}
class TestPush implements NativePushProvider {
  available = true;
  readonly sent: { device: NativeDevice; message: NativeMessage }[] = [];
  readonly failing = new Set<string>();
  supports() {
    return true;
  }
  async send(device: NativeDevice, message: NativeMessage) {
    if (this.failing.has(device.token)) throw new NativePushError(false, true);
    this.sent.push({ device, message });
  }
}
describe("restored mobile business journeys with current sessions", () => {
  let app: NestExpressApplication,
    root: Database,
    db: Database,
    business: pg.Pool,
    config: ApiConfig,
    identity: IdentityService;
  const suffix = randomBytes(6).toString("hex"),
    identitySchema = `restored_identity_it_${suffix}`,
    businessSchema = `restored_business_it_${suffix}`;
  const delivery = new Delivery(),
    storage = new TestStorage(),
    key = randomBytes(32).toString("hex");
  const liveProvider = new TestLive(),
    pushProvider = new TestPush();
  const accounts = {} as Record<string, { token: string; id: string }>;
  const logs = new LogCapture();
  const refs = {} as Record<string, string>;
  const mobileContractUrl = new URL(
    "../../../mobile/src/services/speedMeetings/responses.ts",
    import.meta.url,
  );
  let mobileContract: Record<string, (value: unknown) => boolean>;
  let videoId: string,
    hiddenVideoId: string,
    jobId: string,
    applicationId: string,
    conversationId: string;
  const server = () => app.getHttpServer();
  const actor = (name: string) => {
    const value = accounts[name];
    if (!value) throw new Error(`Missing fixture account: ${name}`);
    return value;
  };
  const call = (who: string, method: "get" | "post" | "put" | "delete", path: string) =>
    request(server())[method](`/v1/${path}`).auth(actor(who).token, { type: "bearer" });
  function checkContract(name: string, value: unknown) {
    const guard = mobileContract[name];
    if (!guard) throw new Error(`Missing mobile contract: ${name}`);
    expect(guard(value)).toBe(true);
  }
  const sm = (id: string) => `recruiter/speed-meetings/${id}`;
  const mine = (id: string) => `candidate/speed-meetings/${id}`;
  const meetingInput = (extra: Record<string, unknown> = {}) => ({
    title: "Rencontres de recrutement test",
    description: "Événement dans un schéma de test isolé",
    jobOfferId: null,
    cityId: refs.city,
    mode: "REMOTE",
    address: null,
    visioUrl: "https://visio.choofcv.example/isolated-test",
    access: "REGISTRATION",
    urgent: false,
    date: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
    startTime: "09:00",
    endTime: "10:00",
    interviewMinutes: 10,
    places: 1,
    criteria: {
      occupationId: null,
      regionId: null,
      minExperienceYears: null,
      skillIds: [],
      availableByEvent: false,
    },
    alertReach: null,
    ...extra,
  });
  async function draft(extra: Record<string, unknown> = {}) {
    const result = await call("recruiter", "post", "recruiter/speed-meetings")
      .send(meetingInput(extra))
      .expect(201);
    checkContract("isRecruiterMeetingResponse", result.body);
    return result.body.speedMeeting.id as string;
  }
  async function publish(id: string) {
    return call("recruiter", "post", `${sm(id)}/publish`).expect(200);
  }
  async function approachOpening(id: string) {
    // Isolated fixture moves time close to opening; the public API still enforces its actual clock.
    await business.query(
      "UPDATE speed_meetings SET starts_at=now()+interval '5 minutes',ends_at=now()+interval '65 minutes' WHERE id=$1",
      [id],
    );
  }
  async function account(name: string, role: "candidate" | "recruiter") {
    const email = `${name}-${suffix}@choofcv.example`.toLowerCase(),
      password = "test-password-restored-2026";
    const pending = await identity.signup({
      email,
      password,
      name: `${name} Test`,
      role,
      language: "fr",
      termsVersion: LEGAL_VERSION,
      privacyVersion: LEGAL_VERSION,
      processingConsent: true,
    });
    await identity.verify(pending.challengeId, delivery.code(pending.challengeId));
    const granted = await identity.login(email, password);
    accounts[name] = { token: granted.token, id: granted.account.id };
  }
  async function makeVideo(who: string, width = 1920, height = 1080) {
    const created = await call(who, "post", "candidate/video-cvs")
      .attach("video", mp4({ width, height }), {
        filename: "test.mp4",
        contentType: "video/mp4",
      })
      .attach("thumbnail", jpeg(width / 2, height / 2), {
        filename: "test.jpg",
        contentType: "image/jpeg",
      })
      .expect(201);
    expect(created.body.videoCv.width).toBe(width);
    expect(created.body.videoCv.height).toBe(height);
    const id = created.body.videoCv.id as string;
    await app.get(CandidateVideoService).processPending(0);
    await call(who, "put", `candidate/video-cvs/${id}/metadata`)
      .send({ title: `Vidéo ${who}`, occupationId: refs.occupation, skillIds: [refs.skill] })
      .expect(200);
    await call(who, "post", `candidate/video-cvs/${id}/publish`).expect(200);
    return id;
  }
  beforeAll(async () => {
    mobileContract = await import(mobileContractUrl.href);
    process.loadEnvFile(new URL("../../../../.env", import.meta.url));
    const base = loadApiConfig({
      ...process.env,
      AUTH_ENABLED: "false",
      RESTORED_BUSINESS_ENABLED: "false",
    });
    root = new Database(base.database);
    for (const schema of [identitySchema, businessSchema]) {
      if (!/^restored_(identity|business)_it_[a-f0-9]{12}$/.test(schema))
        throw new Error("Unsafe test schema");
      await root.pool.query(`CREATE SCHEMA ${schema}`);
    }
    db = new Database({ ...base.database, options: `-c search_path=${identitySchema}` });
    await db.migrate();
    business = new pg.Pool({ ...base.database, options: `-c search_path=${businessSchema}` });
    // The original migration registry requires run_on without providing a default.
    await business.query(
      "CREATE TABLE schema_migrations(id serial PRIMARY KEY,name text NOT NULL UNIQUE,run_on timestamptz NOT NULL)",
    );
    await migrateRestoredBusiness(business, businessSchema);
    for (const [table, name, extra] of [
      ["regions", "region", {}],
      ["cities", "city", {}],
      ["sectors", "sector", {}],
      ["contract_types", "contract", {}],
      ["occupations", "family", { kind: "FAMILY" }],
      ["occupations", "occupation", { kind: "OCCUPATION" }],
      ["skills", "skill", {}],
    ] as const) {
      const id = randomUUID();
      refs[name] = id;
      const columns = ["id", "code", "label_fr", "label_ar"],
        values: unknown[] = [id, `TEST_${name.toUpperCase()}`, "Test métier", "اختبار"];
      if (table === "cities") {
        columns.push("region_id", "latitude", "longitude");
        values.push(refs.region, 33.57, -7.59);
      }
      if (table === "occupations") {
        columns.push("kind");
        values.push(extra.kind);
        if (name === "occupation") {
          columns.push("parent_id", "parent_kind");
          values.push(refs.family, "FAMILY");
        }
      }
      if (table === "skills") {
        columns.push("status");
        values.push("APPROVED");
      }
      await business.query(
        `INSERT INTO ${table}(${columns.join(",")})VALUES(${values.map((_, i) => `$${i + 1}`).join(",")})`,
        values,
      );
      if (table === "regions" || table === "cities" || table === "sectors") {
        const data = (
          await business.query(`SELECT to_jsonb(r) AS data FROM ${table} r WHERE id=$1`, [id])
        ).rows[0].data;
        await db.pool.query(
          "INSERT INTO mobile_referentials(kind,id,active,data)VALUES($1,$2,true,$3)",
          [table, id, data],
        );
      }
    }
    config = {
      ...base,
      nodeEnv: "test",
      database: { ...base.database, options: `-c search_path=${identitySchema}` },
      identity: {
        key,
        delivery: "outbox",
        mailpitUrl: "http://127.0.0.1:8025",
        outboxDirectory: ".local/test",
      },
      restoredBusiness: {
        ...base,
        nodeEnv: "test",
        backgroundJobsEnabled: true,
        database: { ...base.database, options: `-c search_path=${businessSchema}` },
      },
    };
    app = await createTestApp({
      config,
      logs,
      verificationDelivery: delivery,
      restoredMediaStorage: storage,
      liveProvider,
      nativePushProvider: pushProvider,
    });
    identity = app.get(IdentityService);
    for (const [name, role] of [
      ["recruiter", "recruiter"],
      ["otherRecruiter", "recruiter"],
      ["candidate", "candidate"],
      ["hidden", "candidate"],
      ["outsider", "candidate"],
    ] as const)
      await account(name, role);
    for (const who of ["recruiter", "otherRecruiter"]) {
      const createdCompany = await call(who, "post", "recruiter/company").send({
        name: `Entreprise ${who}`,
        cityId: refs.city,
        sectorId: refs.sector,
        sizeRange: null,
        description: "Entreprise de test isolée",
        websiteUrl: null,
        socialUrls: [],
        representative: {
          firstName: "Test",
          lastName: "Recruteur",
          jobTitle: "RH",
          professionalEmail: `${who}@choofcv.example`,
          professionalPhone: "+212600000000",
        },
      });
      expect(
        createdCompany.status,
        logs.entries
          .filter((e) => e.level === 50)
          .map((e) => JSON.stringify(e))
          .join("\n"),
      ).toBe(201);
      await db.pool.query(
        "UPDATE companies SET verification_status='verified',verified_at=now(),updated_at=now() WHERE owner_id=$1",
        [actor(who).id],
      );
    }
    for (const who of ["candidate", "hidden"])
      await call(who, "put", "candidate/profile")
        .send({
          firstName: who,
          lastName: "Test",
          headline: "Profil test",
          cityId: refs.city,
          mobilityRegionIds: [],
          availability: "IMMEDIATE",
          availableFrom: null,
          workTypes: ["FULL_TIME"],
          visibility: who === "hidden" ? "HIDDEN" : "VISIBLE",
        })
        .expect(200);
    videoId = await makeVideo("candidate");
    hiddenVideoId = await makeVideo("hidden", 1080, 1080);
  });
  afterAll(async () => {
    await app?.close();
    await db?.onApplicationShutdown();
    await business?.end();
    if (root) {
      for (const schema of [identitySchema, businessSchema]) {
        if (!/^restored_(identity|business)_it_[a-f0-9]{12}$/.test(schema))
          throw new Error("Unsafe cleanup");
        await root.pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      }
      await root.onApplicationShutdown();
    }
  });
  it("discovers published visible videos and protects hidden profiles and private media", async () => {
    await request(server()).get("/v1/recruiter/candidates").expect(401);
    await call("candidate", "get", "recruiter/candidates").expect(403);
    const feed = await call("recruiter", "get", "recruiter/candidates").expect(200);
    expect(feed.body.items.map((item: { id: string }) => item.id)).toEqual([videoId]);
    expect(JSON.stringify(feed.body)).not.toContain("@choofcv.example");
    await call("recruiter", "get", `recruiter/candidates/${hiddenVideoId}`).expect(404);
    await call("recruiter", "get", `recruiter/candidates/${videoId}/video`)
      .set("Range", "bytes=0-31")
      .expect(206)
      .expect("Content-Length", "32");
    await call("recruiter", "post", `recruiter/candidates/${videoId}/favorite`).expect(201);
    expect(
      (await call("recruiter", "get", "recruiter/candidate-favorites").expect(200)).body.items
        .length,
    ).toBe(1);
    expect(
      (await call("otherRecruiter", "get", "recruiter/candidate-favorites").expect(200)).body.items
        .length,
    ).toBe(0);
    await call("recruiter", "post", `recruiter/candidates/${videoId}/dismiss`).expect(204);
    expect(
      (await call("recruiter", "get", "recruiter/candidates").expect(200)).body.items.length,
    ).toBe(0);
    await call("recruiter", "delete", `recruiter/candidates/${videoId}/dismiss`).expect(204);
  });
  it("opens the visitor feed without a session and honors explicit sharing and withdrawal", async () => {
    const publicFeed = () => request(server()).get("/v1/talents");
    const media = (id: string) => request(server()).get("/v1/talents/" + id + "/video");
    const metadata = (who: string, id: string, publicListing?: boolean) =>
      call(who, "put", "candidate/video-cvs/" + id + "/metadata")
        .send({
          title: "Video " + who,
          occupationId: refs.occupation,
          skillIds: [refs.skill],
          ...(publicListing === undefined ? {} : { publicListing }),
        })
        .expect(200);
    expect((await publicFeed().expect(200)).body.items).toEqual([]);
    await media(videoId).expect(404);
    await media(hiddenVideoId).expect(404);
    await request(server()).get("/v1/talents?limit=0").expect(400);
    await request(server()).get("/v1/talents?cursor=invalid").expect(400);
    await request(server())
      .get("/v1/talents?userId=" + actor("candidate").id)
      .expect(400);
    try {
      const shared = await metadata("candidate", videoId, true);
      expect(shared.body.videoCv.publicListing).toBe(true);
      await metadata("hidden", hiddenVideoId, true);
      const feed = await publicFeed().expect(200);
      expect(feed.body.items.map((item: { id: string }) => item.id)).toEqual([videoId]);
      expect(Object.keys(feed.body.items[0]).sort()).toEqual([
        "city",
        "durationMs",
        "firstName",
        "height",
        "id",
        "occupation",
        "title",
        "width",
      ]);
      await media(videoId)
        .set("Range", "bytes=0-31")
        .expect(206)
        .expect("Content-Length", "32")
        .expect("Accept-Ranges", "bytes")
        .expect("Cache-Control", "no-store");
      await media(videoId).expect(200);
      await media(videoId).set("Range", "bytes=9999999-").expect(416);
      await media(hiddenVideoId).expect(404);
      // Older clients that omit this new field must preserve the author's sharing choice.
      expect((await metadata("candidate", videoId)).body.videoCv.publicListing).toBe(true);
      await business.query("UPDATE candidate_profiles SET visibility='VISIBLE' WHERE user_id=$1", [
        actor("hidden").id,
      ]);
      const first = await request(server()).get("/v1/talents?limit=1").expect(200);
      expect(first.body.items).toHaveLength(1);
      expect(first.body.nextCursor).toBeTypeOf("string");
      const second = await request(server())
        .get("/v1/talents?limit=1&cursor=" + encodeURIComponent(first.body.nextCursor))
        .expect(200);
      expect(second.body.items).toHaveLength(1);
      expect(new Set([first.body.items[0].id, second.body.items[0].id])).toEqual(
        new Set([videoId, hiddenVideoId]),
      );
      expect(second.body.nextCursor).toBeNull();
      await business.query(
        "UPDATE candidate_profiles SET visibility='ON_APPLICATION_ONLY' WHERE user_id=$1",
        [actor("hidden").id],
      );
      await media(hiddenVideoId).expect(404);
      await business.query(
        "UPDATE users SET status='SUSPENDED',suspended_at=now(),suspension_reason='Isolated public feed test' WHERE id=$1",
        [actor("candidate").id],
      );
      expect((await publicFeed().expect(200)).body.items).toEqual([]);
      await media(videoId).expect(404);
      await business.query(
        "UPDATE users SET status='ACTIVE',suspended_at=NULL,suspension_reason=NULL WHERE id=$1",
        [actor("candidate").id],
      );
      await business.query("UPDATE video_cvs SET status='DRAFT',published_at=NULL WHERE id=$1", [
        videoId,
      ]);
      await media(videoId).expect(404);
      await call("candidate", "post", "candidate/video-cvs/" + videoId + "/publish").expect(200);
      await metadata("candidate", videoId, false);
      expect((await publicFeed().expect(200)).body.items).toEqual([]);
      await media(videoId).expect(404);
      await call("recruiter", "get", "recruiter/candidates/" + videoId + "/video").expect(200);
      await request(server()).get("/v1/recruiter/candidates").expect(401);
    } finally {
      await business.query("UPDATE candidate_profiles SET visibility='HIDDEN' WHERE user_id=$1", [
        actor("hidden").id,
      ]);
      await business.query(
        "UPDATE users SET status='ACTIVE',suspended_at=NULL,suspension_reason=NULL WHERE id=$1",
        [actor("candidate").id],
      );
      await business.query("UPDATE video_cvs SET public_listing=false WHERE id=ANY($1::uuid[])", [
        [videoId, hiddenVideoId],
      ]);
    }
  });
  it("publishes a real offer, receives an application and preserves ownership on updates", async () => {
    const job = await call("recruiter", "post", "recruiter/jobs")
      .send({
        title: "Offre restauration",
        description: "Mission de test",
        occupationId: refs.occupation,
        cityId: refs.city,
        contractTypeId: refs.contract,
        minExperienceYears: 0,
        skills: [{ skillId: refs.skill, required: true }],
      })
      .expect(201);
    jobId = job.body.job.id;
    await call("otherRecruiter", "put", `recruiter/jobs/${jobId}`)
      .send({ title: "Interdit", description: "Tentative autre compte" })
      .expect(404);
    await call("recruiter", "post", `recruiter/jobs/${jobId}/publish`).expect(200);
    expect((await call("candidate", "get", "candidate/jobs").expect(200)).body.items[0].id).toBe(
      jobId,
    );
    const application = await call("candidate", "post", "candidate/applications")
      .send({ jobOfferId: jobId, videoCvId: videoId, attachCv: false })
      .expect(201);
    applicationId = application.body.application.id;
    await call("candidate", "post", "candidate/applications")
      .send({ jobOfferId: jobId, videoCvId: videoId, attachCv: false })
      .expect(409);
    expect(
      (await call("recruiter", "get", `recruiter/jobs/${jobId}/applications`).expect(200)).body
        .items[0].id,
    ).toBe(applicationId);
    await call("otherRecruiter", "get", `recruiter/applications/${applicationId}`).expect(404);
    await call("recruiter", "post", `recruiter/applications/${applicationId}/status`)
      .send({ status: "SHORTLISTED" })
      .expect(200);
    await call("candidate", "get", "candidate/recommendations").expect(200);
    await call("candidate", "get", `candidate/jobs/${jobId}/match`).expect(200);
    await call("recruiter", "get", `recruiter/jobs/${jobId}/candidates`).expect(200);
    const detail = await call("candidate", "get", `candidate/jobs/${jobId}`).expect(200);
    await call("candidate", "get", `candidate/companies/${detail.body.job.company.id}`).expect(200);
    expect(
      (await call("recruiter", "get", "recruiter/company").expect(200)).body.company.publication
        .openOffers,
    ).toBe(1);
  });
  it("opens only legitimate conversations, sends messages/attachments, and merges notifications", async () => {
    const opened = await call("recruiter", "post", "recruiter/conversations")
      .send({ applicationId })
      .expect(200);
    conversationId = opened.body.conversation.id;
    await call("outsider", "get", `candidate/conversations/${conversationId}`).expect(404);
    await call("outsider", "post", "candidate/conversations").send({ applicationId }).expect(404);
    await call("recruiter", "post", `recruiter/conversations/${conversationId}/messages`)
      .send({ body: "Bonjour candidat" })
      .expect(201);
    expect(
      (
        await call("candidate", "get", `candidate/conversations/${conversationId}/messages`).expect(
          200,
        )
      ).body.items.some((m: { body: string }) => m.body === "Bonjour candidat"),
    ).toBe(true);
    const unread = await call("candidate", "get", "notifications/unread-count").expect(200);
    expect(unread.body.unreadMessages).toBeGreaterThan(0);
    const notifications = await call("candidate", "get", "notifications?limit=1").expect(200);
    expect(notifications.body.items.length).toBe(1);
    if (notifications.body.nextCursor) {
      const next = await call(
        "candidate",
        "get",
        `notifications?limit=1&cursor=${notifications.body.nextCursor}`,
      ).expect(200);
      expect(next.body.items[0]?.id).not.toBe(notifications.body.items[0].id);
    }
    await call("candidate", "post", `candidate/conversations/${conversationId}/read`).expect(200);
    expect(
      (await call("candidate", "get", "notifications/unread-count").expect(200)).body
        .unreadMessages,
    ).toBe(0);
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
    const sent = await call(
      "candidate",
      "post",
      `candidate/conversations/${conversationId}/attachments`,
    )
      .attach("file", pdf, { filename: "test.pdf", contentType: "application/pdf" })
      .expect(201);
    await call(
      "recruiter",
      "get",
      `recruiter/conversations/${conversationId}/messages/${sent.body.message.id}/attachment`,
    ).expect(200);
    await call(
      "outsider",
      "get",
      `candidate/conversations/${conversationId}/messages/${sent.body.message.id}/attachment`,
    ).expect(404);
  });
  it("serves the original Speed Meeting forms and hides drafts while enforcing roles and ownership", async () => {
    await request(server()).get("/v1/recruiter/speed-meetings").expect(401);
    await call("candidate", "post", "recruiter/speed-meetings").send(meetingInput()).expect(403);
    await call("recruiter", "post", "recruiter/speed-meetings")
      .send(meetingInput({ places: 10 }))
      .expect(400);
    await call("recruiter", "post", "recruiter/speed-meetings")
      .send(meetingInput({ cityId: randomUUID() }))
      .expect(400);
    const id = await draft();
    await call("candidate", "get", mine(id)).expect(404);
    await call("otherRecruiter", "get", sm(id)).expect(404);
    await call("otherRecruiter", "put", sm(id)).send(meetingInput()).expect(404);
    const edited = await call("recruiter", "put", sm(id))
      .send(meetingInput({ title: "Événement modifié" }))
      .expect(200);
    expect(edited.body.speedMeeting.title).toBe("Événement modifié");
    const published = await publish(id);
    checkContract("isRecruiterMeetingResponse", published.body);
    const list = await call("recruiter", "get", "recruiter/speed-meetings").expect(200);
    checkContract("isRecruiterMeetingsPage", list.body);
    const feed = await call("candidate", "get", "candidate/speed-meetings").expect(200);
    checkContract("isCandidateMeetingsPage", feed.body);
    expect(feed.body.items.some((item: { id: string }) => item.id === id)).toBe(true);
    const view = await call("candidate", "get", mine(id)).expect(200);
    checkContract("isCandidateMeetingResponse", view.body);
    expect(view.body.speedMeeting).not.toHaveProperty("visioUrl");
    const company = await business.query("SELECT company_id FROM speed_meetings WHERE id=$1", [id]);
    const space = await call(
      "candidate",
      "get",
      `candidate/companies/${company.rows[0].company_id}`,
    ).expect(200);
    expect(JSON.stringify(space.body)).toContain(id);
  });
  it("uses real profile criteria and consent for urgent alerts, without duplicate notifications", async () => {
    await call("outsider", "put", "candidate/profile")
      .send({
        firstName: "Autre",
        lastName: "Candidat",
        headline: null,
        cityId: refs.city,
        mobilityRegionIds: [],
        availability: "IMMEDIATE",
        availableFrom: null,
        workTypes: ["FULL_TIME"],
        visibility: "VISIBLE",
      })
      .expect(200);
    expect(
      (await call("candidate", "get", "candidate/speed-meeting-alerts").expect(200)).body.enabled,
    ).toBe(false);
    await call("candidate", "put", "candidate/speed-meeting-alerts")
      .send({ enabled: true })
      .expect(200);
    const id = await draft({
      urgent: true,
      alertReach: 1,
      criteria: {
        occupationId: refs.occupation,
        regionId: refs.region,
        minExperienceYears: 0,
        skillIds: [refs.skill],
        availableByEvent: true,
      },
    });
    expect((await publish(id)).body.speedMeeting.alert.count).toBe(1);
    await call("recruiter", "post", `${sm(id)}/alert`).expect(200);
    const notices = await business.query(
      "SELECT user_id,push_status FROM notifications WHERE speed_meeting_id=$1 AND data->>'kind'='ALERT'",
      [id],
    );
    expect(notices.rows).toEqual([{ user_id: actor("candidate").id, push_status: "PENDING" }]);
    expect((await call("outsider", "get", mine(id)).expect(200)).body.speedMeeting.eligible).toBe(
      false,
    );
    await call("outsider", "post", `${mine(id)}/register`).expect(409);
    const own = await call("candidate", "get", "notifications?limit=50").expect(200);
    expect(
      own.body.items.some(
        (item: { target: { speedMeetingId: string | null } }) => item.target.speedMeetingId === id,
      ),
    ).toBe(true);
    await call("candidate", "put", "candidate/speed-meeting-alerts")
      .send({ enabled: false })
      .expect(200);
    expect(
      (
        await business.query("SELECT push_status FROM notifications WHERE speed_meeting_id=$1", [
          id,
        ])
      ).rows[0].push_status,
    ).toBe("NONE");
  });
  it("serializes simultaneous registrations and promotes the first waitlisted candidate on withdrawal", async () => {
    const id = await draft();
    await publish(id);
    const peer = await createTestApp({
      config,
      verificationDelivery: delivery,
      restoredMediaStorage: storage,
    });
    let results;
    try {
      results = await Promise.all(
        ["candidate", "hidden", "outsider"].map(async (who) => ({
          who,
          response: await request(who === "hidden" ? peer.getHttpServer() : server())
            .post(`/v1/${mine(id)}/register`)
            .auth(actor(who).token, { type: "bearer" })
            .expect(200),
        })),
      );
      const readFromOtherProcess = await request(peer.getHttpServer())
        .get(`/v1/${sm(id)}`)
        .auth(actor("recruiter").token, { type: "bearer" })
        .expect(200);
      expect(readFromOtherProcess.body.speedMeeting.dashboard.confirmed).toBe(1);
    } finally {
      await peer.close();
    }
    const confirmed = results.find(
      (r) => r.response.body.speedMeeting.registration.status === "CONFIRMED",
    );
    if (!confirmed) throw new Error("Expected one confirmed registration");
    const waitlisted = results.filter((r) => r !== confirmed);
    expect(waitlisted.map((r) => r.response.body.speedMeeting.registration.status)).toEqual([
      "WAITLISTED",
      "WAITLISTED",
    ]);
    for (const result of results) checkContract("isCandidateMeetingResponse", result.response.body);
    const rows = (
      await business.query(
        "SELECT candidate_user_id FROM speed_meeting_registrations WHERE speed_meeting_id=$1 AND status='WAITLISTED' ORDER BY waitlisted_at,id",
        [id],
      )
    ).rows;
    const first = results.find((r) => actor(r.who).id === rows[0].candidate_user_id);
    if (!first) throw new Error("Expected a waitlisted candidate");
    await call(confirmed.who, "post", `${mine(id)}/register`).expect(200);
    expect(
      (
        await business.query(
          "SELECT count(*)::int AS n FROM speed_meeting_registrations WHERE speed_meeting_id=$1",
          [id],
        )
      ).rows[0].n,
    ).toBe(3);
    await call(confirmed.who, "post", `${mine(id)}/unregister`).expect(200);
    expect(
      (await call(first.who, "get", mine(id)).expect(200)).body.speedMeeting.registration.status,
    ).toBe("CONFIRMED");
    const roster = await call("recruiter", "get", `${sm(id)}/registrations?limit=1`).expect(200);
    checkContract("isRegistrationsPage", roster.body);
    const next = await call(
      "recruiter",
      "get",
      `${sm(id)}/registrations?limit=1&cursor=${encodeURIComponent(roster.body.nextCursor)}`,
    ).expect(200);
    expect(next.body.items[0].id).not.toBe(roster.body.items[0].id);
    expect(
      (await call("recruiter", "get", sm(id)).expect(200)).body.speedMeeting.dashboard.confirmed,
    ).toBe(1);
  });
  it("skips suspended and blocked waitlisted candidates when a place becomes available", async () => {
    for (const unavailable of ["suspended", "blocked"]) {
      const id = await draft();
      await publish(id);
      for (const who of ["candidate", "outsider", "hidden"])
        await call(who, "post", `${mine(id)}/register`).expect(200);
      const companyId = (
        await business.query("SELECT company_id FROM speed_meetings WHERE id=$1", [id])
      ).rows[0].company_id;
      if (unavailable === "suspended") {
        await business.query(
          "UPDATE users SET status='SUSPENDED',suspended_at=now(),suspension_reason='Isolated waitlist test' WHERE id=$1",
          [actor("outsider").id],
        );
      } else {
        await business.query(
          "INSERT INTO blocks(candidate_user_id,company_id,blocked_by,created_by_user_id)VALUES($1,$2,'CANDIDATE',$1)",
          [actor("outsider").id, companyId],
        );
      }
      try {
        await call("candidate", "post", `${mine(id)}/unregister`).expect(200);
        expect(
          (await call("hidden", "get", mine(id)).expect(200)).body.speedMeeting.registration.status,
        ).toBe("CONFIRMED");
        expect(
          (
            await business.query(
              "SELECT count(*)::int AS n FROM notifications WHERE speed_meeting_id=$1 AND user_id=$2 AND data->>'kind'='PROMOTED'",
              [id, actor("outsider").id],
            )
          ).rows[0].n,
        ).toBe(0);
      } finally {
        if (unavailable === "suspended")
          await business.query(
            "UPDATE users SET status='ACTIVE',suspended_at=NULL,suspension_reason=NULL WHERE id=$1",
            [actor("outsider").id],
          );
        else
          await business.query("DELETE FROM blocks WHERE candidate_user_id=$1 AND company_id=$2", [
            actor("outsider").id,
            companyId,
          ]);
      }
    }
  });
  it("respects invitation-only access, confirmation and explicit decline", async () => {
    const id = await draft({ access: "INVITATION" });
    await publish(id);
    await call("candidate", "get", mine(id)).expect(404);
    const invited = await call("recruiter", "post", `${sm(id)}/invitations`)
      .send({ videoCvIds: [videoId, hiddenVideoId] })
      .expect(200);
    checkContract("isInvitationsResult", invited.body);
    expect(invited.body.invited).toBe(1);
    expect(invited.body.skipped[0].reason).toBe("not_visible");
    const invitation = await call("candidate", "get", mine(id)).expect(200);
    expect(invitation.body.speedMeeting.registration.status).toBe("INVITED");
    await call("outsider", "post", `${mine(id)}/register`).expect(404);
    expect(
      (await call("candidate", "post", `${mine(id)}/register`).expect(200)).body.speedMeeting
        .registration.status,
    ).toBe("CONFIRMED");
    const declined = await draft({ access: "INVITATION" });
    await publish(declined);
    await call("recruiter", "post", `${sm(declined)}/invitations`)
      .send({ videoCvIds: [videoId] })
      .expect(200);
    expect(
      (await call("candidate", "post", `${mine(declined)}/decline`).expect(200)).body.speedMeeting
        .registration.status,
    ).toBe("DECLINED");
  });
  it("runs waiting-room attendance and decisions while revealing the visio link only to the called candidate", async () => {
    const id = await draft({ places: 2 });
    await publish(id);
    await call("candidate", "post", `${mine(id)}/register`).expect(200);
    await call("hidden", "post", `${mine(id)}/register`).expect(200);
    await call("recruiter", "post", `${sm(id)}/open`).expect(409);
    await approachOpening(id);
    await call("recruiter", "post", `${sm(id)}/open`).expect(200);
    const present = await call("candidate", "post", `${mine(id)}/check-in`).expect(200);
    await call("candidate", "post", `${mine(id)}/live-session`).expect(409);
    expect(present.body.speedMeeting.registration.queue.position).toBe(1);
    expect(present.body.speedMeeting.registration.session).toBeNull();
    await call("hidden", "post", `${mine(id)}/check-in`).expect(200);
    const roster = (await call("recruiter", "get", `${sm(id)}/registrations`).expect(200)).body
      .items;
    const first = roster.find(
      (r: { candidate: { firstName: string } }) => r.candidate.firstName === "candidate",
    );
    const second = roster.find(
      (r: { candidate: { firstName: string } }) => r.candidate.firstName === "hidden",
    );
    await call("recruiter", "post", `${sm(id)}/registrations/${second.id}/call`).expect(409);
    await call("otherRecruiter", "post", `${sm(id)}/registrations/${first.id}/call`).expect(404);
    const called = await call(
      "recruiter",
      "post",
      `${sm(id)}/registrations/${first.id}/call`,
    ).expect(200);
    checkContract("isRegistrationResponse", called.body);
    const candidateJoin = await call("candidate", "post", `${mine(id)}/live-session`).expect(200);
    const recruiterJoin = await call(
      "recruiter",
      "post",
      `${sm(id)}/registrations/${first.id}/live-session`,
    ).expect(200);
    expect(candidateJoin.headers["cache-control"]).toContain("no-store");
    expect(candidateJoin.body.room.id).toBe(recruiterJoin.body.room.id);
    expect(candidateJoin.body.room.token).not.toBe(recruiterJoin.body.room.token);
    await call("hidden", "post", `${mine(id)}/live-session`).expect(409);
    await call("otherRecruiter", "post", `${sm(id)}/registrations/${first.id}/live-session`).expect(
      404,
    );
    liveProvider.available = false;
    await call("candidate", "post", `${mine(id)}/live-session`).expect(503);
    liveProvider.available = true;
    expect(
      (await call("candidate", "get", mine(id)).expect(200)).body.speedMeeting.registration.session
        .live.room,
    ).toBeNull();
    expect(
      (await call("candidate", "get", mine(id)).expect(200)).body.speedMeeting.registration.session
        .visioUrl,
    ).toBe(meetingInput().visioUrl);
    expect(
      (await call("hidden", "get", mine(id)).expect(200)).body.speedMeeting.registration.session,
    ).toBeNull();
    await call("recruiter", "post", `${sm(id)}/registrations/${second.id}/call`).expect(409);
    await call("recruiter", "put", `${sm(id)}/registrations/${first.id}/decision`)
      .send({ decision: "HIRED" })
      .expect(409);
    await call("recruiter", "post", `${sm(id)}/registrations/${first.id}/finish`).expect(200);
    expect(liveProvider.closed).toContain(`${id}:${first.id}`);
    await call("candidate", "post", `${mine(id)}/live-session`).expect(409);
    await call("recruiter", "put", `${sm(id)}/registrations/${first.id}/decision`)
      .send({ decision: "HIRED" })
      .expect(200);
    expect(
      (await call("candidate", "get", mine(id)).expect(200)).body.speedMeeting.registration
        .decision,
    ).toBe("HIRED");
    await call("recruiter", "post", `${sm(id)}/registrations/${second.id}/no-show`).expect(200);
    await call("recruiter", "post", `${sm(id)}/close`).expect(200);
    const dashboard = (await call("recruiter", "get", sm(id)).expect(200)).body.speedMeeting
      .dashboard;
    expect(dashboard.done).toBe(1);
    expect(dashboard.noShow).toBe(1);
    expect(dashboard.decisions.HIRED).toBe(1);
  });
  it("sends reminders once and preserves cancellation and automatic closure states", async () => {
    const id = await draft();
    await publish(id);
    await call("candidate", "post", `${mine(id)}/register`).expect(200);
    await approachOpening(id);
    const reminders = app.get(SpeedMeetingReminders);
    const before = new Date();
    await reminders.sendDue(before);
    await reminders.sendDue(before);
    const rows = (
      await business.query(
        "SELECT data->>'kind' AS kind,count(*)::int AS n FROM notifications WHERE speed_meeting_id=$1 AND data->>'kind' LIKE 'REMINDER_%' GROUP BY data->>'kind'",
        [id],
      )
    ).rows;
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.n === 1)).toBe(true);
    await app.get(SpeedMeetingsService).closeExpired(new Date(Date.now() + 2 * 60 * 60_000));
    expect((await call("recruiter", "get", sm(id)).expect(200)).body.speedMeeting.status).toBe(
      "ENDED",
    );
    const cancelled = await draft();
    const result = await call("recruiter", "post", `${sm(cancelled)}/cancel`)
      .send({ reason: "Annulation du brouillon de test" })
      .expect(200);
    expect(result.body.speedMeeting.status).toBe("CANCELLED");
    expect(result.body.speedMeeting.publishedAt).toBeNull();
  });
  it("closes the native room on manual and automatic event closure", async () => {
    for (const action of ["manual", "automatic"] as const) {
      const id = await draft();
      await publish(id);
      await call("candidate", "post", `${mine(id)}/register`).expect(200);
      const roster = await call("recruiter", "get", `${sm(id)}/registrations`).expect(200);
      const registrationId = roster.body.items[0].id as string;
      await approachOpening(id);
      await call("recruiter", "post", `${sm(id)}/open`).expect(200);
      await call("candidate", "post", `${mine(id)}/check-in`).expect(200);
      await call("recruiter", "post", `${sm(id)}/registrations/${registrationId}/call`).expect(200);
      await call("candidate", "post", `${mine(id)}/live-session`).expect(200);
      if (action === "manual") await call("recruiter", "post", `${sm(id)}/close`).expect(200);
      else await app.get(SpeedMeetingsService).closeExpired(new Date(Date.now() + 2 * 60 * 60_000));
      expect(liveProvider.closed).toContain(`${id}:${registrationId}`);
      await call("candidate", "post", `${mine(id)}/live-session`).expect(404);
    }
  });
  it("dispatches native notifications once per device, retries partial failure and respects consent/preferences/blocks", async () => {
    await business.query("UPDATE notifications SET push_status='NONE' WHERE push_status='PENDING'");
    pushProvider.sent.length = 0;
    const id = await draft();
    const dispatcher = app.get(NativePushDispatcher);
    for (const token of ["push-one", "push-two"])
      await call("candidate", "post", "devices").send({ platform: "ANDROID", token }).expect(204);
    const pending = async (kind = "CANCELLED") => {
      const nid = randomUUID();
      await business.query(
        "INSERT INTO notifications(id,user_id,type,data,speed_meeting_id,push_status)VALUES($1,$2,'SPEED_MEETING',$3,$4,'PENDING')",
        [nid, actor("candidate").id, { kind }, id],
      );
      return nid;
    };
    const first = await pending();
    pushProvider.failing.add("push-two");
    expect((await dispatcher.dispatchPending()).retried).toBe(1);
    expect(pushProvider.sent.map((s) => s.device.token)).toEqual(["push-one"]);
    expect((await dispatcher.dispatchPending()).accepted).toBe(0);
    pushProvider.failing.clear();
    await db.pool.query(
      "UPDATE mobile_push_retries SET next_attempt_at=now()-interval '1 second' WHERE notification_id=$1",
      [first],
    );
    expect((await dispatcher.dispatchPending()).accepted).toBe(1);
    expect(pushProvider.sent.map((s) => s.device.token)).toEqual(["push-one", "push-two"]);
    expect(pushProvider.sent[0]?.message.data.speedMeetingId).toBe(id);
    expect((await dispatcher.dispatchPending()).accepted).toBe(0);
    await business.query(
      "UPDATE notifications SET notified_at=now(),push_status='PENDING',push_attempts=0 WHERE id=$1",
      [first],
    );
    expect((await dispatcher.dispatchPending()).accepted).toBe(1);
    expect(pushProvider.sent).toHaveLength(4);
    await call("candidate", "put", "account/preferences")
      .send({ language: "ar", push: { messages: true, invitations: true, speedMeetings: false } })
      .expect(200);
    const disabled = await pending();
    expect((await dispatcher.dispatchPending()).skipped).toBe(1);
    expect(
      (await business.query("SELECT push_status FROM notifications WHERE id=$1", [disabled]))
        .rows[0].push_status,
    ).toBe("NONE");
    await call("candidate", "put", "account/preferences")
      .send({ language: "fr", push: { messages: true, invitations: true, speedMeetings: true } })
      .expect(200);
    await call("candidate", "put", "candidate/speed-meeting-alerts")
      .send({ enabled: false })
      .expect(200);
    await pending("ALERT");
    expect((await dispatcher.dispatchPending()).skipped).toBe(1);
    await call("candidate", "post", `candidate/conversations/${conversationId}/block`).expect(200);
    await pending();
    expect((await dispatcher.dispatchPending()).skipped).toBe(1);
    await call("candidate", "delete", `candidate/conversations/${conversationId}/block`).expect(
      200,
    );
    pushProvider.available = false;
    const unavailable = await pending();
    expect(await dispatcher.dispatchPending()).toEqual({
      accepted: 0,
      skipped: 0,
      retried: 0,
      failed: 0,
    });
    expect(
      (await business.query("SELECT push_status FROM notifications WHERE id=$1", [unavailable]))
        .rows[0].push_status,
    ).toBe("PENDING");
    pushProvider.available = true;
    await dispatcher.dispatchPending();
    expect(logs.text).not.toContain("push-one");
    expect(logs.text).not.toContain("test-only-CANDIDATE");
  });
  it("enforces blocks, withdrawals, suspension and logout across the restored routes", async () => {
    await call("candidate", "post", `candidate/conversations/${conversationId}/block`).expect(200);
    await call("recruiter", "post", `recruiter/conversations/${conversationId}/messages`)
      .send({ body: "Blocked" })
      .expect(409);
    await call("candidate", "delete", `candidate/conversations/${conversationId}/block`).expect(
      200,
    );
    await call("candidate", "post", `candidate/applications/${applicationId}/withdraw`).expect(200);
    expect(
      (await call("recruiter", "get", `recruiter/conversations/${conversationId}`).expect(200)).body
        .conversation.closedReason,
    ).toBe("WITHDRAWN");
    await business.query(
      "UPDATE users SET status='SUSPENDED',suspended_at=now(),suspension_reason='Isolated suspension test' WHERE id=$1",
      [actor("outsider").id],
    );
    await call("outsider", "get", "candidate/jobs").expect(403);
    await identity.logout(`Bearer ${actor("candidate").token}`);
    expect(
      (
        await db.pool.query("SELECT 1 FROM mobile_devices WHERE user_id=$1", [
          actor("candidate").id,
        ])
      ).rowCount,
    ).toBe(0);
    await call("candidate", "get", "candidate/jobs").expect(401);
  });
});
