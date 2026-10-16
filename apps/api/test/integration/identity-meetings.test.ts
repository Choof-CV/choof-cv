import { randomBytes, randomUUID } from "node:crypto";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { Database } from "../../src/database/database.js";
import { loadApiConfig, type ApiConfig } from "../../src/config/app-config.js";
import { IdentityService } from "../../src/identity/service.js";
import { LEGAL_VERSION, type Signup } from "../../src/identity/model.js";
import type { VerificationDelivery, VerificationMessage } from "../../src/identity/delivery.js";
import { PostgresMeetingStore } from "../../src/speed-meetings/postgres-store.js";
import { SpeedMeetingService } from "../../src/speed-meetings/service.js";
import { createTestApp, testConfig } from "../helpers.js";
import { POSTGRES_TEST_IMAGE } from "./postgres-image.js";

class CapturedDelivery implements VerificationDelivery {
  readonly messages: VerificationMessage[] = [];
  async send(message: VerificationMessage) {
    this.messages.push(message);
  }
  code(id: string) {
    const message = this.messages.find((item) => item.id === id);
    if (!message) throw new Error("Verification was not delivered");
    return message.code;
  }
}
describe("real PostgreSQL identity and Speed Meeting journeys", () => {
  let db: Database,
    rootDb: Database,
    app: NestExpressApplication,
    config: ApiConfig,
    identity: IdentityService,
    container: StartedPostgreSqlContainer | undefined;
  const delivery = new CapturedDelivery(),
    key = randomBytes(32).toString("hex"),
    schema = `identity_it_${randomBytes(8).toString("hex")}`;
  const password = "test-password-2026",
    email = (prefix: string) => `${prefix}-${randomBytes(4).toString("hex")}@choofcv.example`;
  let adminToken: string,
    recruiterToken: string,
    candidateToken: string,
    secondToken: string,
    recruiterEmail: string,
    recruiterId: string,
    candidateEmail: string,
    candidateId: string;
  const server = () => app.getHttpServer();
  const signupBody = (address: string, role: "candidate" | "recruiter" = "candidate"): Signup => ({
    email: address,
    password,
    name: "Test user",
    role,
    language: "fr",
    termsVersion: LEGAL_VERSION,
    privacyVersion: LEGAL_VERSION,
    processingConsent: true,
  });
  const companyBody = {
    name: "Test recruiter",
    companyName: "Entreprise test",
    city: "Casablanca",
    sector: "Commerce",
    representativeFunction: "RH",
    phone: "+212600000000",
    description: "Entreprise de recette",
    language: "fr",
  };
  async function user(address: string, role: "candidate" | "recruiter") {
    const challenge = await identity.signup(signupBody(address, role));
    await identity.verify(challenge.challengeId, delivery.code(challenge.challengeId));
    return identity.login(address, password);
  }
  beforeAll(async () => {
    if (process.env.CHOOFCV_TEST_EXISTING_DATABASE === "true") {
      process.loadEnvFile(new URL("../../../../.env", import.meta.url));
      config = loadApiConfig({
        ...process.env,
        AUTH_ENABLED: "false",
        RESTORED_BUSINESS_ENABLED: "false",
      });
    } else {
      container = await new PostgreSqlContainer(POSTGRES_TEST_IMAGE)
        .withDatabase("choofcv_identity_it")
        .withUsername("choofcv_identity_it")
        .withPassword(randomBytes(18).toString("hex"))
        .start();
      config = testConfig({
        database: {
          host: container.getHost(),
          port: container.getPort(),
          database: container.getDatabase(),
          user: container.getUsername(),
          password: container.getPassword(),
        },
      });
    }
    rootDb = new Database(config.database);
    if (!/^identity_it_[a-f0-9]{16}$/.test(schema)) throw new Error("Unsafe test schema");
    await rootDb.pool.query(`CREATE SCHEMA ${schema}`);
    config = {
      ...config,
      nodeEnv: "test",
      database: { ...config.database, options: `-c search_path=${schema}` },
      identity: {
        key,
        delivery: "outbox",
        outboxDirectory: ".local/test-unused",
        mailpitUrl: "http://127.0.0.1:8025",
      },
    };
    db = new Database(config.database);
    await db.migrate();
    await db.migrate();
    identity = new IdentityService(db, key, delivery);
    app = await createTestApp({ config, verificationDelivery: delivery });
    const adminEmail = email("admin");
    await identity.createAdmin(adminEmail, password, "Admin test");
    adminToken = (await identity.login(adminEmail, password)).token;
    recruiterEmail = email("recruiter");
    const recruiter = await user(recruiterEmail, "recruiter");
    recruiterToken = recruiter.token;
    recruiterId = recruiter.account.id;
    candidateEmail = email("candidate");
    const candidate = await user(candidateEmail, "candidate");
    candidateToken = candidate.token;
    candidateId = candidate.account.id;
    const second = await user(email("second"), "candidate");
    secondToken = second.token;
    for (const token of [candidateToken, secondToken])
      await request(server())
        .put("/v1/profiles/candidate")
        .auth(token, { type: "bearer" })
        .send({
          name: "Candidate test",
          city: "Casablanca",
          title: "Commercial",
          skills: ["vente"],
          urgentConsent: true,
          language: "fr",
        })
        .expect(200);
    await request(server())
      .put("/v1/profiles/company")
      .auth(recruiterToken, { type: "bearer" })
      .send(companyBody)
      .expect(200);
  });
  afterAll(async () => {
    await app?.close();
    await db?.onApplicationShutdown();
    if (rootDb) {
      if (!/^identity_it_[a-f0-9]{16}$/.test(schema)) throw new Error("Unsafe cleanup schema");
      await rootDb.pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await rootDb.onApplicationShutdown();
    }
    await container?.stop();
  });
  it("applies migrations once and refuses an edited migration checksum", async () => {
    expect((await db.pool.query("SELECT * FROM schema_migrations")).rows).toHaveLength(4);
    await db.pool.query(
      "UPDATE schema_migrations SET checksum='modified' WHERE name='001-identity-and-meetings.sql'",
    );
    await expect(db.migrate()).rejects.toThrow("Applied migration changed");
    // Restore from the immutable source by dropping only this test migration ledger entry after the check.
    const { createHash } = await import("node:crypto");
    const { readFile } = await import("node:fs/promises");
    const sql = await readFile(
      new URL(
        "../../migrations/001-identity-and-meetings.sql",
        new URL("../../src/database/database.ts", import.meta.url),
      ),
      "utf8",
    );
    await db.pool.query(
      "UPDATE schema_migrations SET checksum=$1 WHERE name='001-identity-and-meetings.sql'",
      [createHash("sha256").update(sql).digest("hex")],
    );
  });
  it("rejects unverified login, then verifies once and persists consent and hashed secrets", async () => {
    const address = email("signup");
    const registered = await request(server())
      .post("/v1/auth/signup")
      .send(signupBody(address))
      .expect(201);
    expect(registered.body).not.toHaveProperty("code");
    await request(server()).post("/v1/auth/login").send({ email: address, password }).expect(401);
    await request(server())
      .post("/v1/auth/verify")
      .send({
        challengeId: registered.body.challengeId,
        code: delivery.code(registered.body.challengeId),
      })
      .expect(200);
    await request(server())
      .post("/v1/auth/verify")
      .send({
        challengeId: registered.body.challengeId,
        code: delivery.code(registered.body.challengeId),
      })
      .expect(401);
    const login = await request(server())
      .post("/v1/auth/login")
      .send({ email: address, password })
      .expect(200);
    const me = await request(server())
      .get("/v1/auth/me")
      .auth(login.body.token, { type: "bearer" })
      .expect(200);
    expect(me.body.consents).toMatchObject({
      terms_version: LEGAL_VERSION,
      privacy_version: LEGAL_VERSION,
      processing: true,
    });
    const stored = (
      await db.pool.query("SELECT password_hash FROM users WHERE email=$1", [address])
    ).rows[0];
    expect(stored.password_hash).not.toContain(password);
    expect(
      (
        await db.pool.query("SELECT token_hash FROM auth_sessions WHERE user_id=$1", [
          login.body.account.id,
        ])
      ).rows[0].token_hash,
    ).not.toBe(login.body.token);
  });
  it("commits incorrect-code attempts and locks a challenge after five failures", async () => {
    const challenge = await identity.signup(signupBody(email("attempts")));
    const correct = delivery.code(challenge.challengeId);
    const wrong = correct === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++)
      await expect(identity.verify(challenge.challengeId, wrong)).rejects.toThrow("UNAUTHORIZED");
    await expect(identity.verify(challenge.challengeId, correct)).rejects.toThrow("UNAUTHORIZED");
    expect(
      (
        await db.pool.query("SELECT attempts FROM auth_challenges WHERE id=$1", [
          challenge.challengeId,
        ])
      ).rows[0].attempts,
    ).toBe(5);
  });
  it("invalidates the previous verification code when resent and expires old challenges", async () => {
    const address = email("resend");
    const old = await identity.signup(signupBody(address));
    const next = await identity.requestCode(address, "verify");
    await expect(identity.verify(old.challengeId, delivery.code(old.challengeId))).rejects.toThrow(
      "UNAUTHORIZED",
    );
    const later = new IdentityService(db, key, delivery, () => Date.now() + 601_000);
    await expect(later.verify(next.challengeId, delivery.code(next.challengeId))).rejects.toThrow(
      "UNAUTHORIZED",
    );
  });
  it("forbids unverified company publication and non-admin company validation", async () => {
    const body = {
      title: "Commercial",
      company: "Entreprise test",
      city: "Casablanca",
      mode: "remote",
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 1800000).toISOString(),
      durationMinutes: 5,
      capacity: 1,
      urgent: true,
      access: "public",
    };
    await request(server())
      .post("/v1/speed-meetings")
      .auth(recruiterToken, { type: "bearer" })
      .send(body)
      .expect(403);
    await request(server())
      .post(`/v1/profiles/companies/${recruiterId}/verification`)
      .auth(candidateToken, { type: "bearer" })
      .send({ status: "verified", reason: "Test" })
      .expect(403);
    await request(server())
      .post(`/v1/profiles/companies/${recruiterId}/verification`)
      .auth(adminToken, { type: "bearer" })
      .send({ status: "verified", reason: "Documents checked for test" })
      .expect(200);
  });
  it("uses PostgreSQL capacity locks across instances and keeps sessions/data after restart", async () => {
    const actor = await identity.authenticate(`Bearer ${recruiterToken}`),
      candidate = await identity.authenticate(`Bearer ${candidateToken}`),
      second = await identity.authenticate(`Bearer ${secondToken}`);
    const firstService = new SpeedMeetingService(new PostgresMeetingStore(db), Date.now, false),
      secondService = new SpeedMeetingService(new PostgresMeetingStore(db), Date.now, false);
    const meeting = await firstService.create(actor, {
      title: "Commercial urgent",
      company: "Spoofed company name",
      description: "",
      city: "Casablanca",
      mode: "remote",
      location: "",
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 1800000).toISOString(),
      durationMinutes: 5,
      capacity: 1,
      urgent: true,
      access: "public",
      skills: ["vente"],
      targetCity: "Casablanca",
    });
    expect(meeting.company).toBe("Entreprise test");
    await Promise.all([
      firstService.register(candidate, meeting.id),
      secondService.register(second, meeting.id),
    ]);
    const roster =
      (await firstService.list(actor)).find((item) => item.id === meeting.id)?.registrations ?? [];
    expect(roster.map((item) => item.status).sort()).toEqual(["confirmed", "waitlisted"]);
    const confirmed = roster.find((item) => item.status === "confirmed");
    if (!confirmed) throw new Error("No confirmed registration");
    await firstService.withdraw(
      confirmed.candidateId === candidate.id ? candidate : second,
      meeting.id,
    );
    expect(
      (await secondService.list(actor)).find((item) => item.id === meeting.id)?.counts.confirmed,
    ).toBe(1);
    const restartedIdentity = new IdentityService(db, key, delivery);
    expect((await restartedIdentity.authenticate(`Bearer ${candidateToken}`)).id).toBe(candidateId);
    expect(
      (await db.pool.query("SELECT * FROM live_slots WHERE event_id=$1", [meeting.id])).rows,
    ).toHaveLength(1);
    expect(
      (await db.pool.query("SELECT * FROM live_audit WHERE event_id=$1", [meeting.id])).rows.length,
    ).toBeGreaterThan(2);
  });
  it("does not accept any demo session on the real API", async () => {
    await request(server())
      .post("/v1/speed-meetings/session")
      .send({ accountId: "recruiter" })
      .expect(403);
    await request(server()).get("/v1/speed-meetings").expect(401);
    await request(server())
      .get("/v1/profiles/companies")
      .auth(candidateToken, { type: "bearer" })
      .expect(403);
  });
  it("rejects role changes through profile input and invalidates approval after a company edit", async () => {
    await request(server())
      .put("/v1/profiles/candidate")
      .auth(candidateToken, { type: "bearer" })
      .send({
        name: "Test",
        city: "Casablanca",
        title: "Vente",
        skills: [],
        urgentConsent: false,
        language: "fr",
        role: "admin",
      })
      .expect(400);
    await request(server())
      .put("/v1/profiles/company")
      .auth(recruiterToken, { type: "bearer" })
      .send(companyBody)
      .expect(200);
    expect((await identity.authenticate(`Bearer ${recruiterToken}`)).companyVerified).toBe(false);
  });
  it("serves the restored company form, saves its fields and isolates logo access", async () => {
    const regionId = randomUUID(),
      cityId = randomUUID(),
      sectorId = randomUUID(),
      inactiveId = randomUUID();
    for (const [kind, id, active, extra] of [
      ["regions", regionId, true, {}],
      ["cities", cityId, true, { region_id: regionId }],
      ["sectors", sectorId, true, {}],
      ["sectors", inactiveId, false, {}],
    ] as const) {
      await db.pool.query(
        "INSERT INTO mobile_referentials(kind,id,active,data)VALUES($1,$2,$3,$4)",
        [
          kind,
          id,
          active,
          JSON.stringify({
            code: id,
            label_fr: "Recette",
            label_ar: "اختبار",
            sort_order: 0,
            ...extra,
          }),
        ],
      );
    }
    await request(server()).get("/v1/referentials/sectors").expect(401);
    const refs = await request(server())
      .get("/v1/referentials/sectors")
      .auth(recruiterToken, { type: "bearer" })
      .expect(200);
    expect(refs.body.items.some((r: { id: string }) => r.id === sectorId)).toBe(true);
    expect(refs.body.items.some((r: { id: string }) => r.id === inactiveId)).toBe(false);
    await request(server())
      .get("/v1/referentials/cities?limit=-1")
      .auth(recruiterToken, { type: "bearer" })
      .expect(400);
    const owner = await user(email("company-form"), "recruiter");
    const other = await user(email("other-company"), "recruiter");
    const auth = { type: "bearer" } as const;
    expect(
      (await request(server()).get("/v1/recruiter/company").auth(owner.token, auth).expect(200))
        .body.company,
    ).toBeNull();
    const body = {
      name: "Entreprise formulaire",
      sectorId,
      cityId,
      sizeRange: "SIZE_1_9",
      description: "Présentation entreprise",
      websiteUrl: "https://example.com",
      socialUrls: [],
      representative: {
        firstName: "Test",
        lastName: "Recruteur",
        jobTitle: "RH",
        professionalEmail: "rh@choofcv.example",
        professionalPhone: "+212600000000",
      },
    };
    await request(server())
      .post("/v1/recruiter/company")
      .auth(candidateToken, auth)
      .send(body)
      .expect(403);
    await request(server())
      .post("/v1/recruiter/company")
      .auth(owner.token, auth)
      .send({ ...body, sectorId: inactiveId })
      .expect(400);
    const created = await request(server())
      .post("/v1/recruiter/company")
      .auth(owner.token, auth)
      .send(body)
      .expect(201);
    expect(created.body.company.city.id).toBe(cityId);
    expect(created.body.company.representative).toEqual(body.representative);
    await request(server())
      .post("/v1/recruiter/company")
      .auth(owner.token, auth)
      .send(body)
      .expect(409);
    await identity.verifyCompany(
      await identity.authenticate(`Bearer ${adminToken}`),
      owner.account.id,
      "verified",
      "Validated in isolated integration test",
    );
    const saved = await request(server())
      .put("/v1/recruiter/company")
      .auth(owner.token, auth)
      .send({ ...body, name: "Entreprise modifiée" })
      .expect(200);
    expect(saved.body.company.verificationStatus).toBe("PENDING");
    const png = Buffer.alloc(24);
    Buffer.from("89504e470d0a1a0a", "hex").copy(png);
    png.write("IHDR", 12);
    png.writeUInt32BE(100, 16);
    png.writeUInt32BE(100, 20);
    await request(server())
      .put("/v1/recruiter/company/logo")
      .auth(owner.token, auth)
      .attach("file", Buffer.from("bad"), { filename: "logo.png", contentType: "image/png" })
      .expect(422);
    const upload = await request(server())
      .put("/v1/recruiter/company/logo")
      .auth(owner.token, auth)
      .attach("file", png, { filename: "logo.png", contentType: "image/png" })
      .expect(200);
    expect(upload.body.company.logo.width).toBe(100);
    await request(server()).get("/v1/recruiter/company/logo").auth(other.token, auth).expect(404);
    await request(server())
      .get("/v1/recruiter/company/logo")
      .auth(owner.token, auth)
      .expect("Content-Type", "image/png")
      .expect(200);
    await request(server())
      .delete("/v1/recruiter/company/logo")
      .auth(owner.token, auth)
      .expect(204);
    expect(
      (await request(server()).get("/v1/recruiter/company").auth(owner.token, auth).expect(200))
        .body.company.logo,
    ).toBeNull();
  }, 30_000);
  it("lists real meeting notifications with pagination, owner-only reads and persistent device registration", async () => {
    const auth = { type: "bearer" } as const;
    const page = await request(server())
      .get("/v1/notifications?limit=1")
      .auth(secondToken, auth)
      .expect(200);
    expect(page.body.items.length).toBe(1);
    const notice = page.body.items[0];
    expect(notice.type).toBe("SPEED_MEETING");
    expect(notice.target.speedMeetingId).toBeTruthy();
    if (page.body.nextCursor) {
      const next = await request(server())
        .get(`/v1/notifications?limit=1&cursor=${page.body.nextCursor}`)
        .auth(secondToken, auth)
        .expect(200);
      expect(next.body.items[0]?.id).not.toBe(notice.id);
    }
    await request(server())
      .post(`/v1/notifications/${notice.id}/read`)
      .auth(recruiterToken, auth)
      .expect(404);
    await request(server())
      .get(`/v1/notifications?cursor=${notice.id}`)
      .auth(recruiterToken, auth)
      .expect(400);
    const read = await request(server())
      .post(`/v1/notifications/${notice.id}/read`)
      .auth(secondToken, auth)
      .expect(200);
    expect(read.body.notification.read).toBe(true);
    await request(server()).post("/v1/notifications/read-all").auth(secondToken, auth).expect(204);
    expect(
      (
        await request(server())
          .get("/v1/notifications/unread-count")
          .auth(secondToken, auth)
          .expect(200)
      ).body.unread,
    ).toBe(0);
    const token = "local-device-test";
    await request(server())
      .post("/v1/devices")
      .auth(secondToken, auth)
      .send({ platform: "ANDROID", token })
      .expect(204);
    await request(server())
      .post("/v1/devices")
      .auth(secondToken, auth)
      .send({ platform: "ANDROID", token })
      .expect(204);
    expect(
      (await db.pool.query("SELECT * FROM mobile_devices WHERE token=$1", [token])).rowCount,
    ).toBe(1);
    await request(server())
      .post("/v1/devices/unregister")
      .auth(recruiterToken, auth)
      .send({ token })
      .expect(204);
    expect(
      (await db.pool.query("SELECT * FROM mobile_devices WHERE token=$1", [token])).rowCount,
    ).toBe(1);
    await request(server())
      .post("/v1/devices/unregister")
      .auth(secondToken, auth)
      .send({ token })
      .expect(204);
    expect(
      (await db.pool.query("SELECT * FROM mobile_devices WHERE token=$1", [token])).rowCount,
    ).toBe(0);
  });
  it("recovers a password and revokes every previous session", async () => {
    const challenge = await identity.requestCode(candidateEmail, "reset");
    await identity.reset(
      challenge.challengeId,
      delivery.code(challenge.challengeId),
      "replacement-password-2026",
    );
    await expect(identity.authenticate(`Bearer ${candidateToken}`)).rejects.toThrow("UNAUTHORIZED");
    await expect(identity.login(candidateEmail, password)).rejects.toThrow("UNAUTHORIZED");
    const login = await identity.login(candidateEmail, "replacement-password-2026");
    expect(login.account.id).toBe(candidateId);
    await identity.logout(`Bearer ${login.token}`);
    await expect(identity.authenticate(`Bearer ${login.token}`)).rejects.toThrow("UNAUTHORIZED");
  });
  it("enforces rate limits without storing the email/IP as rate keys", async () => {
    for (let i = 0; i < 3; i++) await identity.throttle("unit-rate-key", 3);
    await expect(identity.throttle("unit-rate-key", 3)).rejects.toThrow("TOO_MANY_REQUESTS");
    expect(
      (await db.pool.query("SELECT key_hash FROM auth_rate_limits")).rows.every((row) =>
        /^[a-f0-9]{64}$/.test(row.key_hash),
      ),
    ).toBe(true);
  });
});
