import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Database } from "../../src/database/database.js";
import { loadApiConfig } from "../../src/config/app-config.js";
import { IdentityService } from "../../src/identity/service.js";
import { LEGAL_VERSION } from "../../src/identity/model.js";
import { passwordHash } from "../../src/identity/crypto.js";
import type { VerificationDelivery, VerificationMessage } from "../../src/identity/delivery.js";
import { CandidateVideoService } from "../../src/restored/candidate-profile/candidate-video.service.js";
import { AnalyticsStore } from "../../src/restored/analytics/analytics.store.js";
import { statsSchema } from "../../src/restored/admin-platform/admin-platform.schemas.js";
import { adminUserSchema } from "../../src/restored/admin/admin.schemas.js";
import type { MediaStorage } from "../../src/restored/media/media-storage.js";
import { migrateRestoredBusiness } from "../../src/restored/migrate.js";
import { createTestApp } from "../helpers.js";
import { jpeg, mp4 } from "../restored-media-fixtures.js";

class Delivery implements VerificationDelivery {
  sent: VerificationMessage[] = [];
  async send(message: VerificationMessage) {
    this.sent.push(message);
  }
}
class Storage implements MediaStorage {
  files = new Map<string, Buffer>();
  failing = false;
  async put(key: string, bytes: Buffer) {
    this.files.set(key, bytes);
  }
  async get(key: string) {
    return this.files.get(key) ?? null;
  }
  async getRange(key: string, start: number, end: number) {
    return this.files.get(key)?.subarray(start, end + 1) ?? null;
  }
  async delete(key: string) {
    if (this.failing) throw new Error("test storage failure");
    this.files.delete(key);
  }
}
describe("administration connected to current identities and mobile contracts", () => {
  const suffix = randomBytes(6).toString("hex");
  const identitySchema = "admin_identity_it_" + suffix,
    businessSchema = "admin_business_it_" + suffix;
  const delivery = new Delivery(),
    storage = new Storage();
  const password = "test-password-admin-2026";
  const accounts: Record<string, { id: string; token: string; email: string }> = {};
  const refs: Record<string, string> = {};
  let app: NestExpressApplication,
    base: Database,
    db: Database,
    business: pg.Pool,
    identity: IdentityService;
  let companyId: string, videoId: string;
  const actor = (name: string) => {
    const a = accounts[name];
    if (!a) throw new Error("Missing actor");
    return a;
  };
  const call = (who: string, method: "get" | "post" | "put", path: string) => {
    const agent = request(app.getHttpServer());
    return agent[method]("/v1/" + path).auth(actor(who).token, { type: "bearer" });
  };

  async function account(
    name: string,
    role: "candidate" | "recruiter" | "admin" | "moderator" = "candidate",
  ) {
    const email = name + "-" + suffix + "@choofcv.example";
    if (role === "admin" || role === "moderator")
      await identity.createAdmin(email, password, name + " Test", role);
    else {
      const signup = await identity.signup({
        email,
        password,
        name: name + " Test",
        role,
        language: "fr",
        termsVersion: LEGAL_VERSION,
        privacyVersion: LEGAL_VERSION,
        processingConsent: true,
      });
      await identity.verify(
        signup.challengeId,
        delivery.sent.find((m) => m.id === signup.challengeId)?.code ?? "",
      );
    }
    const session = await identity.login(email, password);
    accounts[name] = { id: session.account.id, token: session.token, email };
  }
  async function video(who: string) {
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
        visibility: "VISIBLE",
      })
      .expect(200);
    const created = await call(who, "post", "candidate/video-cvs")
      .attach("video", mp4({ width: 1080, height: 1920 }), {
        filename: "test.mp4",
        contentType: "video/mp4",
      })
      .attach("thumbnail", jpeg(540, 960), { filename: "test.jpg", contentType: "image/jpeg" })
      .expect(201);
    const id = created.body.videoCv.id as string;
    await app.get(CandidateVideoService).processPending(0);
    await call(who, "put", "candidate/video-cvs/" + id + "/metadata")
      .send({ title: "Profil " + who, occupationId: refs.occupation, skillIds: [refs.skill] })
      .expect(200);
    await call(who, "post", "candidate/video-cvs/" + id + "/publish").expect(200);
    return id;
  }
  beforeAll(async () => {
    process.loadEnvFile(new URL("../../../../.env", import.meta.url));
    const config = loadApiConfig({
      ...process.env,
      AUTH_ENABLED: "false",
      RESTORED_BUSINESS_ENABLED: "false",
    });
    base = new Database(config.database);
    for (const schema of [identitySchema, businessSchema])
      await base.pool.query("CREATE SCHEMA " + schema);
    db = new Database({ ...config.database, options: "-c search_path=" + identitySchema });
    await db.migrate();
    business = new pg.Pool({ ...config.database, options: "-c search_path=" + businessSchema });
    await migrateRestoredBusiness(business, businessSchema);
    app = await createTestApp({
      config: {
        ...config,
        nodeEnv: "test",
        database: { ...config.database, options: "-c search_path=" + identitySchema },
        identity: {
          key: randomBytes(32).toString("hex"),
          delivery: "outbox",
          outboxDirectory: ".local/test",
          mailpitUrl: "http://127.0.0.1:8025",
        },
        restoredBusiness: {
          ...config,
          nodeEnv: "test",
          backgroundJobsEnabled: true,
          database: { ...config.database, options: "-c search_path=" + businessSchema },
        },
      },
      verificationDelivery: delivery,
      restoredMediaStorage: storage,
    });
    identity = app.get(IdentityService);
    await account("admin", "admin");
    await account("moderator", "moderator");
    await account("owner", "recruiter");
    await account("outsider", "recruiter");
    for (const name of ["candidate", "other", "erase", "cancel", "hold"]) await account(name);
    for (const [table, name] of [
      ["regions", "region"],
      ["cities", "city"],
      ["sectors", "sector"],
      ["contract_types", "contract"],
      ["occupations", "family"],
      ["occupations", "occupation"],
      ["skills", "skill"],
    ] as const) {
      const id = randomUUID();
      refs[name] = id;
      const columns = ["id", "code", "label_fr", "label_ar"];
      const values: unknown[] = [id, "TEST_" + name.toUpperCase(), "Test métier", "اختبار"];
      if (name === "city") {
        columns.push("region_id", "latitude", "longitude");
        values.push(refs.region, 33.57, -7.59);
      }
      if (table === "occupations") {
        columns.push("kind");
        values.push(name === "family" ? "FAMILY" : "OCCUPATION");
        if (name === "occupation") {
          columns.push("parent_id", "parent_kind");
          values.push(refs.family, "FAMILY");
        }
      }
      if (name === "skill") {
        columns.push("status");
        values.push("APPROVED");
      }
      await business.query(
        "INSERT INTO " +
          table +
          "(" +
          columns.join(",") +
          ") VALUES(" +
          values.map((_, i) => "$" + (i + 1)).join(",") +
          ")",
        values,
      );
      await db.pool.query(
        "INSERT INTO mobile_referentials(kind,id,active,data) VALUES($1,$2,true,$3)",
        [
          table,
          id,
          (
            await business.query("SELECT to_jsonb(r) AS data FROM " + table + " r WHERE id=$1", [
              id,
            ])
          ).rows[0].data,
        ],
      );
    }
    for (const who of ["owner", "outsider"])
      await call(who, "post", "recruiter/company")
        .send({
          name: "Entreprise " + who,
          cityId: refs.city,
          sectorId: refs.sector,
          sizeRange: null,
          description: "Test entreprise",
          websiteUrl: null,
          socialUrls: [],
          representative: {
            firstName: who,
            lastName: "RH",
            jobTitle: "Responsable",
            professionalEmail: actor(who).email,
            professionalPhone: "+212600000000",
          },
        })
        .expect(201);
    companyId = (
      await business.query("SELECT company_id FROM company_members WHERE user_id=$1", [
        actor("owner").id,
      ])
    ).rows[0].company_id;
    videoId = await video("candidate");
  });
  afterAll(async () => {
    await app?.close();
    await db?.onApplicationShutdown();
    await business?.end();
    if (base) {
      for (const schema of [identitySchema, businessSchema]) {
        if (!/^admin_(identity|business)_it_[a-f0-9]{12}$/.test(schema))
          throw new Error("Unsafe cleanup");
        await base.pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      }
      await base.onApplicationShutdown();
    }
  });
  it("enforces staff permissions and includes accounts that have never used business routes", async () => {
    for (const path of [
      "admin/users",
      "admin/companies",
      "admin/reports",
      "admin/video-cvs",
      "admin/stats",
      "admin/settings",
      "admin/data-requests",
    ]) {
      await request(app.getHttpServer())
        .get("/v1/" + path)
        .expect(401);
      for (const who of ["candidate", "owner"]) await call(who, "get", path).expect(403);
    }
    for (const path of [
      "admin/users",
      "admin/companies",
      "admin/settings",
      "admin/data-requests",
      "admin/content/pages",
      "admin/referentials/sectors",
    ])
      await call("moderator", "get", path).expect(403);
    for (const path of [
      "admin/reports",
      "admin/video-cvs",
      "admin/jobs",
      "admin/skill-proposals",
      "admin/campaigns",
    ])
      await call("moderator", "get", path).expect(200);
    const stats = await call("moderator", "get", "admin/stats").expect(200);
    expect(statsSchema.safeParse(stats.body).success).toBe(true);
    const list = await call(
      "admin",
      "get",
      "admin/users?q=" + encodeURIComponent(actor("other").email),
    ).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(adminUserSchema.safeParse(list.body.items[0]).success).toBe(true);
    expect(list.body.items[0].name).toBe("other Test");
    const serialized = JSON.stringify(list.body);
    expect(serialized).not.toMatch(/password_hash|scrypt|token_hash/);
    await call("admin", "post", "admin/users/" + actor("admin").id + "/suspend")
      .send({ reason: "Test" })
      .expect(409);
    await call("admin", "post", "admin/users/" + actor("other").id + "/suspend")
      .send({})
      .expect(400);
  });
  it("suspends across both APIs, revokes every session/device and keeps old sessions revoked after reinstatement", async () => {
    const person = actor("other");
    const second = await identity.login(person.email, password);
    await db.pool.query(
      "INSERT INTO mobile_devices(user_id,token,platform,session_hash) VALUES($1,'test-only-device','ANDROID',NULL)",
      [person.id],
    );
    await call("admin", "post", "admin/users/" + person.id + "/suspend")
      .send({ reason: "Signalement confirmé" })
      .expect(200);
    for (const token of [person.token, second.token])
      for (const path of ["auth/me", "candidate/profile"])
        await request(app.getHttpServer())
          .get("/v1/" + path)
          .auth(token, { type: "bearer" })
          .expect(401);
    await expect(identity.login(person.email, password)).rejects.toBeDefined();
    expect(
      (await db.pool.query("SELECT 1 FROM mobile_devices WHERE user_id=$1", [person.id])).rowCount,
    ).toBe(0);
    await call("admin", "post", "admin/users/" + person.id + "/reactivate")
      .send({ reason: "Réexamen terminé" })
      .expect(200);
    await call("other", "get", "auth/me").expect(401);
    person.token = (await identity.login(person.email, password)).token;
    await call("other", "get", "candidate/profile").expect(200);
    const audit = await business.query(
      "SELECT decision FROM moderation_decisions WHERE object_type='USER' AND object_id=$1 ORDER BY created_at",
      [person.id],
    );
    expect(audit.rows.map((r) => r.decision)).toEqual(["SUSPEND", "REINSTATE"]);
    await expect(
      business.query("UPDATE moderation_decisions SET reason='altération' WHERE object_id=$1", [
        person.id,
      ]),
    ).rejects.toBeDefined();
  });
  it("propagates company decisions without resetting them on the next recruiter request", async () => {
    await call("admin", "post", "admin/companies/" + companyId + "/verify")
      .send({ reason: "Pièces examinées" })
      .expect(200);
    await call("owner", "get", "recruiter/team").expect(200);
    expect(
      (await business.query("SELECT verification_status FROM companies WHERE id=$1", [companyId]))
        .rows[0].verification_status,
    ).toBe("VERIFIED");
    expect(
      (await call("owner", "get", "auth/me").expect(200)).body.profile.verificationStatus,
    ).toBe("verified");
    await call("admin", "post", "admin/companies/" + companyId + "/restrict")
      .send({ reason: "Contrôle en cours" })
      .expect(200);
    await call("owner", "get", "recruiter/team").expect(200);
    expect(
      (await business.query("SELECT verification_status FROM companies WHERE id=$1", [companyId]))
        .rows[0].verification_status,
    ).toBe("RESTRICTED");
    await call("admin", "post", "admin/companies/" + companyId + "/verify")
      .send({ reason: "Contrôle terminé" })
      .expect(200);
  });
  it("opens only attachments captured in a report, with staff authorization", async () => {
    const job = (
      await call("owner", "post", "recruiter/jobs")
        .send({
          title: "Offre pièces",
          description: "Mission test",
          occupationId: refs.occupation,
          cityId: refs.city,
          contractTypeId: refs.contract,
          minExperienceYears: 0,
          skills: [{ skillId: refs.skill, required: true }],
        })
        .expect(201)
    ).body.job.id;
    await call("owner", "post", "recruiter/jobs/" + job + "/publish").expect(200);
    const application = (
      await call("candidate", "post", "candidate/applications")
        .send({ jobOfferId: job, videoCvId: videoId, attachCv: false })
        .expect(201)
    ).body.application.id;
    const conversation = (
      await call("owner", "post", "recruiter/conversations")
        .send({ applicationId: application })
        .expect(200)
    ).body.conversation.id;
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
    const sent = await call(
      "owner",
      "post",
      "recruiter/conversations/" + conversation + "/attachments",
    )
      .attach("file", pdf, { filename: "piece.pdf", contentType: "application/pdf" })
      .expect(201);
    const message = sent.body.message.id;
    const report = (
      await call("candidate", "post", "candidate/reports")
        .send({
          targetType: "MESSAGE",
          targetId: message,
          category: "OTHER",
          description: "Pièce à examiner",
        })
        .expect(201)
    ).body.report.id;
    const path = "admin/reports/" + report + "/messages/" + message + "/attachment";
    await call("candidate", "get", path).expect(403);
    const result = await call("moderator", "get", path).expect(200);
    expect(result.headers["content-type"]).toContain("application/pdf");
    expect(result.headers["cache-control"]).toContain("no-store");
    expect(result.body).toEqual(pdf);
    await call(
      "moderator",
      "get",
      "admin/reports/" + randomUUID() + "/messages/" + message + "/attachment",
    ).expect(404);
    await call(
      "moderator",
      "get",
      "admin/reports/" + report + "/messages/" + randomUUID() + "/attachment",
    ).expect(404);
  });
  it("moderates published video with private playback, traced reasons and candidate notifications", async () => {
    await call("candidate", "get", "admin/video-cvs/" + videoId + "/video").expect(403);
    await call("moderator", "get", "admin/video-cvs/" + videoId + "/video")
      .set("Range", "bytes=0-31")
      .expect(206);
    const queue = await call("moderator", "get", "admin/video-cvs").expect(200);
    expect(queue.body.items.some((v: { id: string }) => v.id === videoId)).toBe(true);
    await call("moderator", "post", "admin/video-cvs/" + videoId + "/refuse")
      .send({ reason: "Contenu inapproprié" })
      .expect(200);
    const video = (
      await call("candidate", "get", "candidate/video-cvs").expect(200)
    ).body.items.find((v: { id: string }) => v.id === videoId);
    expect(video.status).toBe("REFUSED");
    expect(
      (
        await business.query(
          "SELECT 1 FROM notifications WHERE user_id=$1 AND type='VIDEO_CV_MODERATION'",
          [actor("candidate").id],
        )
      ).rowCount,
    ).toBe(1);
    await call("moderator", "post", "admin/video-cvs/" + videoId + "/approve")
      .send({})
      .expect(409);
  });
  it("publishes FAQ, hides drafts, synchronizes referentials and exposes current application configuration", async () => {
    await call("admin", "put", "admin/content/pages/FAQ/fr")
      .send({ title: "FAQ test", body: "Réponse approuvée", published: true })
      .expect(200);
    const faq = await request(app.getHttpServer())
      .get("/v1/content/pages/FAQ?language=fr")
      .expect(200);
    expect(faq.body.page.body).toBe("Réponse approuvée");
    await call("admin", "put", "admin/content/pages/HELP/ar")
      .send({ title: "مساعدة", body: "مسودة", published: false })
      .expect(200);
    await request(app.getHttpServer()).get("/v1/content/pages/HELP?language=ar").expect(404);
    const created = await call("admin", "post", "admin/referentials/sectors")
      .send({
        code: "ADMIN_TEST",
        labelFr: "Secteur ajouté",
        labelAr: "قطاع",
        sortOrder: 2,
        isActive: true,
      })
      .expect(201);
    const id = created.body.item.id;
    const lookup = await call("candidate", "get", "referentials/sectors").expect(200);
    expect(lookup.body.items.some((r: { id: string }) => r.id === id)).toBe(true);
    await call("admin", "put", "admin/referentials/sectors/" + id)
      .send({ labelFr: "Secteur ajouté", labelAr: "قطاع", sortOrder: 2, isActive: false })
      .expect(200);
    expect(
      (await call("candidate", "get", "referentials/sectors").expect(200)).body.items.some(
        (r: { id: string }) => r.id === id,
      ),
    ).toBe(false);
    const settings = (await call("admin", "get", "admin/settings").expect(200)).body;
    settings.app = { minVersionIos: "1.2.3", minVersionAndroid: "2.0.0" };
    await call("admin", "put", "admin/settings").send(settings).expect(200);
    expect(
      (await request(app.getHttpServer()).get("/v1/app/config").expect(200)).body.minVersion,
    ).toEqual({ ios: "1.2.3", android: "2.0.0" });
    await call("candidate", "get", "content/banners?language=fr").expect(200);
    expect((await business.query("SELECT 1 FROM admin_audit_log")).rowCount).toBeGreaterThan(0);
  });
  it("reviews and resolves reports with immutable evidence, history and reporter notification", async () => {
    await call("hold", "get", "account/data-requests").expect(200);
    const inserted = await business.query(
      "INSERT INTO reports(reporter_user_id,reporter_role,target_type,target_id,category,urgency,description,evidence) VALUES($1,'CANDIDATE','SPEED_MEETING',$2,'OTHER','HIGH','Test signalement',$3) RETURNING id",
      [
        actor("hold").id,
        randomUUID(),
        JSON.stringify({ capturedAt: new Date().toISOString(), description: "Preuve figée" }),
      ],
    );
    const id = inserted.rows[0].id;
    const detail = await call("moderator", "get", "admin/reports/" + id).expect(200);
    expect(detail.body.report.evidence.description).toBe("Preuve figée");
    await call("moderator", "post", "admin/reports/" + id + "/review").expect(200);
    await call("moderator", "post", "admin/reports/" + id + "/resolve")
      .send({ decision: "NO_ACTION", reason: "Vérification terminée" })
      .expect(200);
    await call("moderator", "post", "admin/reports/" + id + "/dismiss")
      .send({ reason: "Double traitement" })
      .expect(409);
    expect(
      (
        await business.query(
          "SELECT 1 FROM notifications WHERE user_id=$1 AND type='REPORT_HANDLED'",
          [actor("hold").id],
        )
      ).rowCount,
    ).toBe(1);
    const deletion = (
      await call("hold", "post", "account/deletion-request").send({ password }).expect(202)
    ).body.request.id;
    const blocked = await call("admin", "post", "admin/data-requests/" + deletion + "/erase")
      .send({ confirmRequestId: deletion })
      .expect(409);
    expect(blocked.body.errors[0].code).toBe("report_evidence_hold");
  });
  it("uses published legal snapshots and refuses outdated document identifiers at signup", async () => {
    const headers = await request(app.getHttpServer())
      .get("/v1/auth/consent-documents?language=fr")
      .expect(200);
    const old = headers.body.items;
    await call("admin", "put", "admin/content/pages/TERMS/fr")
      .send({ title: "Conditions test", body: "Texte approuvé de recette", published: true })
      .expect(200);
    const current = (
      await request(app.getHttpServer()).get("/v1/auth/consent-documents?language=fr").expect(200)
    ).body.items;
    expect(current[0].body).toBe("Texte approuvé de recette");
    const input = {
      email: "legal-" + suffix + "@choofcv.example",
      password,
      name: "Consentement Test",
      role: "candidate",
      language: "fr",
      termsVersion: LEGAL_VERSION,
      privacyVersion: LEGAL_VERSION,
      processingConsent: true,
    };
    const docs = (items: { id: string }[]) => ({
      terms: items[0]?.id,
      privacy: items[1]?.id,
      dataProcessing: items[2]?.id,
    });
    await request(app.getHttpServer())
      .post("/v1/auth/signup")
      .send({ ...input, consentDocuments: docs(old) })
      .expect(409);
    await request(app.getHttpServer()).post("/v1/auth/signup").send(input).expect(400);
    await request(app.getHttpServer())
      .post("/v1/auth/signup")
      .send({ ...input, consentDocuments: docs(current) })
      .expect(201);
    const proof = (
      await db.pool.query(
        "SELECT c.document_snapshots FROM user_consents c JOIN users u ON u.id=c.user_id WHERE u.email=$1",
        [input.email],
      )
    ).rows[0].document_snapshots;
    expect(proof[0].id).toBe(current[0].id);
    expect(proof[0].bodySha256).toBe(current[0].bodySha256);
    await call("admin", "get", "admin/users").expect(200);
    const count = await business.query(
      "SELECT count(*)::int AS n FROM user_consents WHERE content_page_version_id=$1",
      [current[0].id],
    );
    expect(count.rows[0].n).toBe(1);
  });
  it("exports only the session account and current consent proofs without credentials or storage keys", async () => {
    const result = await call("candidate", "get", "account/data-export").expect(200);
    expect(result.headers["cache-control"]).toContain("no-store");
    expect(result.body.identity.id).toBe(actor("candidate").id);
    expect(result.body.identityConsents[0].termsVersion).toBe(LEGAL_VERSION);
    expect(result.body.account.id).toBe(actor("candidate").id);
    expect(JSON.stringify(result.body)).not.toMatch(
      /password_hash|token_hash|scrypt|video_key|storage_key/,
    );
    expect((await call("other", "get", "account/data-export").expect(200)).body.account.id).toBe(
      actor("other").id,
    );
    await call("admin", "get", "account/data-export").expect(403);
    expect(
      (await call("candidate", "get", "account/data-requests").expect(200)).body.items[0].kind,
    ).toBe("EXPORT");
  });
  it("checks the current password after reset and can cancel deletion without reviving old sessions", async () => {
    const person = actor("cancel"),
      newPassword = "new-test-password-2026";
    await call("cancel", "get", "account/data-requests").expect(200);
    await db.pool.query("UPDATE users SET password_hash=$2 WHERE id=$1", [
      person.id,
      await passwordHash(newPassword),
    ]);
    await call("cancel", "post", "account/deletion-request").send({ password }).expect(400);
    expect(
      (await db.pool.query("SELECT status FROM users WHERE id=$1", [person.id])).rows[0].status,
    ).toBe("active");
    const deleted = await call("cancel", "post", "account/deletion-request")
      .send({ password: newPassword })
      .expect(202);
    const id = deleted.body.request.id;
    await call("cancel", "get", "auth/me").expect(401);
    await call("cancel", "get", "candidate/profile").expect(401);
    await call("moderator", "post", "admin/data-requests/" + id + "/cancel")
      .send({ reason: "Demande de réactivation" })
      .expect(403);
    await call("admin", "post", "admin/data-requests/" + id + "/cancel")
      .send({ reason: "Demande de réactivation" })
      .expect(200);
    await call("cancel", "get", "auth/me").expect(401);
    person.token = (await identity.login(person.email, newPassword)).token;
    await call("cancel", "get", "candidate/profile").expect(200);
    await call("admin", "post", "admin/data-requests/" + id + "/erase")
      .send({ confirmRequestId: id })
      .expect(409);
  });
  it("erases the candidate from both schemas and retries failed media deletion without claiming completion", async () => {
    await video("erase");
    const person = actor("erase");
    const id = (
      await call("erase", "post", "account/deletion-request").send({ password }).expect(202)
    ).body.request.id;
    await call("admin", "post", "admin/data-requests/" + id + "/erase")
      .send({ confirmRequestId: randomUUID() })
      .expect(400);
    storage.failing = true;
    const first = await call("admin", "post", "admin/data-requests/" + id + "/erase")
      .send({ confirmRequestId: id })
      .expect(200);
    expect(first.body.completed).toBe(false);
    expect(first.body.pendingMedia).toBeGreaterThan(0);
    for (const pool of [db.pool, business])
      expect((await pool.query("SELECT 1 FROM users WHERE id=$1", [person.id])).rowCount).toBe(0);
    await expect(identity.login(person.email, password)).rejects.toBeDefined();
    storage.failing = false;
    expect(
      (
        await call("admin", "post", "admin/data-requests/" + id + "/erase")
          .send({ confirmRequestId: id })
          .expect(200)
      ).body,
    ).toEqual({ completed: true, pendingMedia: 0 });
    expect(
      (await business.query("SELECT status,user_id FROM data_requests WHERE id=$1", [id])).rows[0],
    ).toEqual({ status: "COMPLETED", user_id: null });
    await call("admin", "post", "admin/data-requests/" + id + "/erase")
      .send({ confirmRequestId: id })
      .expect(200);
  });
  it("leaves company-associated deletion pending for explicit retention review", async () => {
    const id = (
      await call("outsider", "post", "account/deletion-request").send({ password }).expect(202)
    ).body.request.id;
    const held = await call("admin", "post", "admin/data-requests/" + id + "/erase")
      .send({ confirmRequestId: id })
      .expect(409);
    expect(held.body.errors[0].code).toBe("company_retention_review_required");
    expect(
      (await db.pool.query("SELECT status FROM users WHERE id=$1", [actor("outsider").id])).rows[0]
        .status,
    ).toBe("deletion_pending");
    expect(
      (await business.query("SELECT status FROM data_requests WHERE id=$1", [id])).rows[0].status,
    ).toBe("PENDING");
  });
  it("wires campaign creation, publication, deduplicated metrics and moderator removal", async () => {
    const created = await call("owner", "post", "recruiter/campaigns")
      .send({
        title: "Campagne test",
        body: "Recrutement équipe",
        kind: "RECRUITMENT",
        sponsored: false,
        endsAt: new Date(Date.now() + 86400000).toISOString(),
        action: { kind: "COMPANY" },
        criteria: {},
      })
      .expect(201);
    const id = created.body.campaign.id;
    await call("owner", "post", "recruiter/campaigns/" + id + "/status")
      .send({ status: "PUBLISHED" })
      .expect(200);
    expect(
      (await call("candidate", "get", "candidate/campaigns").expect(200)).body.items.some(
        (c: { id: string }) => c.id === id,
      ),
    ).toBe(true);
    for (let n = 0; n < 2; n++)
      await call("candidate", "post", "candidate/campaigns/" + id + "/events")
        .send({ kind: "CLICK" })
        .expect(204);
    expect(
      (await call("owner", "get", "recruiter/campaigns/" + id + "/metrics").expect(200)).body
        .clicks,
    ).toBe(1);
    await call("moderator", "post", "admin/campaigns/" + id + "/remove")
      .send({ reason: "Campagne retirée" })
      .expect(200);
    expect(
      (await call("candidate", "get", "candidate/campaigns").expect(200)).body.items.some(
        (c: { id: string }) => c.id === id,
      ),
    ).toBe(false);
    await app.get(AnalyticsStore).flush();
  });
});
