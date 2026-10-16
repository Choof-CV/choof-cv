import { randomBytes, randomUUID } from "node:crypto";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadApiConfig, type ApiConfig } from "../../src/config/app-config.js";
import { Database } from "../../src/database/database.js";
import type { VerificationDelivery, VerificationMessage } from "../../src/identity/delivery.js";
import { LEGAL_VERSION } from "../../src/identity/model.js";
import { IdentityService } from "../../src/identity/service.js";
import { CampaignMediaService } from "../../src/restored/campaigns/campaign-media.service.js";
import { campaignViewSchema } from "../../src/restored/campaigns/campaigns.schemas.js";
import { CandidateMediaService } from "../../src/restored/candidate-profile/candidate-media.service.js";
import type { MediaStorage } from "../../src/restored/media/media-storage.js";
import { migrateRestoredBusiness } from "../../src/restored/migrate.js";
import { createTestApp, testConfig } from "../helpers.js";
import { EXIF_MARKER, jpeg, jpegWithoutSof, mp4, png } from "../restored-media-fixtures.js";
import { POSTGRES_TEST_IMAGE } from "./postgres-image.js";

class Delivery implements VerificationDelivery {
  readonly sent: VerificationMessage[] = [];
  async send(message: VerificationMessage) {
    this.sent.push(message);
  }
}

/** No provider calls or personal files: failure switches exercise durable retries. */
class Storage implements MediaStorage {
  readonly files = new Map<string, Buffer>();
  readonly failedReads = new Set<string>();
  readonly failedDeletes = new Set<string>();
  failNextPut = false;

  async put(key: string, bytes: Buffer) {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error("synthetic storage write failure");
    }
    this.files.set(key, Buffer.from(bytes));
  }
  async get(key: string) {
    if (this.failedReads.has(key)) throw new Error("synthetic storage read failure");
    return this.files.get(key) ?? null;
  }
  async getRange(key: string, start: number, end: number) {
    if (this.failedReads.has(key)) throw new Error("synthetic storage read failure");
    return this.files.get(key)?.subarray(start, end + 1) ?? null;
  }
  async delete(key: string) {
    if (this.failedDeletes.has(key)) throw new Error("synthetic storage deletion failure");
    this.files.delete(key);
  }
}

interface Account {
  id: string;
  email: string;
  token: string;
}
interface StoredMedia {
  storage_key: string;
  thumbnail_key: string | null;
  status: string;
  processing_attempts: number;
}

describe("private professional campaign media", () => {
  const suffix = randomBytes(6).toString("hex");
  const identitySchema = "campaign_identity_it_" + suffix;
  const businessSchema = "campaign_business_it_" + suffix;
  const createdSchemas = new Set<string>();
  const accounts = new Map<string, Account>();
  const delivery = new Delivery();
  const storage = new Storage();
  const password = "campaign-test-password-2026";
  const refs = {
    region: randomUUID(),
    city: randomUUID(),
    otherCity: randomUUID(),
    sector: randomUUID(),
  };
  let app: NestExpressApplication;
  let root: Database;
  let identityDb: Database;
  let business: pg.Pool;
  let identity: IdentityService;
  let companyId: string;
  let container: StartedPostgreSqlContainer | undefined;

  function actor(name: string): Account {
    const account = accounts.get(name);
    if (!account) throw new Error("Missing synthetic account: " + name);
    return account;
  }
  function call(who: string, method: "get" | "post" | "put" | "delete", path: string) {
    const agent = request(app.getHttpServer());
    return agent[method]("/v1/" + path).auth(actor(who).token, { type: "bearer" });
  }
  async function account(name: string, role: "candidate" | "recruiter" | "admin" | "moderator") {
    const email = name + "-" + suffix + "@choofcv.example";
    if (role === "admin" || role === "moderator") {
      await identity.createAdmin(email, password, name, role);
    } else {
      const challenge = await identity.signup({
        email,
        password,
        name,
        role,
        language: "fr",
        termsVersion: LEGAL_VERSION,
        privacyVersion: LEGAL_VERSION,
        processingConsent: true,
      });
      const sent = delivery.sent.find((item) => item.id === challenge.challengeId);
      if (!sent) throw new Error("Synthetic verification message missing");
      await identity.verify(challenge.challengeId, sent.code);
    }
    const session = await identity.login(email, password);
    accounts.set(name, { id: session.account.id, email, token: session.token });
  }
  function campaignBody(cityId: string | null = null) {
    return {
      title: "Recrutement professionnel",
      body: "Présentation de nos métiers et de nos recrutements.",
      kind: "RECRUITMENT",
      sponsored: true,
      endsAt: new Date(Date.now() + 86_400_000).toISOString(),
      action: { kind: "COMPANY" },
      criteria: { cityId },
    };
  }
  async function campaign(cityId: string | null = null) {
    const response = await call("owner", "post", "recruiter/campaigns")
      .send(campaignBody(cityId))
      .expect(201);
    expect(campaignViewSchema.safeParse(response.body.campaign).success).toBe(true);
    expect(response.body.campaign.media).toBeNull();
    return response.body.campaign.id as string;
  }
  function uploadImage(id: string, who = "owner", bytes = jpeg(640, 960)) {
    return call(who, "put", `recruiter/campaigns/${id}/media`).attach("file", bytes, {
      filename: "professional-image.jpg",
      contentType: "image/jpeg",
    });
  }
  function uploadVideo(id: string, bytes = mp4()) {
    return call("owner", "put", `recruiter/campaigns/${id}/media`)
      .attach("file", bytes, { filename: "professional-video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "preview.jpg", contentType: "image/jpeg" });
  }
  async function ownView(id: string) {
    const response = await call("owner", "get", `recruiter/campaigns/${id}`).expect(200);
    const parsed = campaignViewSchema.parse(response.body.campaign);
    expect(JSON.stringify(response.body)).not.toMatch(/storage_key|thumbnail_key|campaign-media\//);
    return parsed;
  }
  async function stored(id: string): Promise<StoredMedia> {
    const result = await business.query<StoredMedia>(
      "SELECT storage_key,thumbnail_key,status,processing_attempts FROM professional_campaign_media WHERE campaign_id=$1",
      [id],
    );
    const media = result.rows[0];
    if (!media) throw new Error("Missing synthetic campaign media");
    return media;
  }
  function state(id: string, status: "PUBLISHED" | "PAUSED" | "CLOSED") {
    return call("owner", "post", `recruiter/campaigns/${id}/status`).send({ status });
  }
  function content(id: string, who = "candidate", role = "candidate") {
    return call(who, "get", `${role}/campaigns/${id}/media/content`);
  }

  beforeAll(async () => {
    let config: ApiConfig;
    if (process.env.CHOOFCV_TEST_EXISTING_DATABASE === "true") {
      // Optional local recipe only: a clean CI checkout uses its own PostgreSQL container.
      process.loadEnvFile(new URL("../../../../.env", import.meta.url));
      config = loadApiConfig({
        ...process.env,
        AUTH_ENABLED: "false",
        RESTORED_BUSINESS_ENABLED: "false",
      });
    } else {
      container = await new PostgreSqlContainer(POSTGRES_TEST_IMAGE)
        .withDatabase("campaign_media_it")
        .withUsername("campaign_media_it")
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
    root = new Database(config.database);
    for (const schema of [identitySchema, businessSchema]) {
      if (!/^campaign_(identity|business)_it_[a-f0-9]{12}$/.test(schema))
        throw new Error("Unsafe test schema");
      await root.pool.query("CREATE SCHEMA " + schema);
      createdSchemas.add(schema);
    }
    identityDb = new Database({ ...config.database, options: "-c search_path=" + identitySchema });
    await identityDb.migrate();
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
          outboxDirectory: ".local/unused-campaign-test-delivery",
          mailpitUrl: "http://127.0.0.1:8025",
        },
        restoredBusiness: {
          ...config,
          nodeEnv: "test",
          backgroundJobsEnabled: false,
          database: { ...config.database, options: "-c search_path=" + businessSchema },
        },
      },
      verificationDelivery: delivery,
      restoredMediaStorage: storage,
    });
    identity = app.get(IdentityService);
    for (const [name, role] of [
      ["owner", "recruiter"],
      ["outsider", "recruiter"],
      ["candidate", "candidate"],
      ["untargeted", "candidate"],
      ["admin", "admin"],
      ["moderator", "moderator"],
    ] as const)
      await account(name, role);

    await business.query(
      "INSERT INTO regions(id,code,label_fr,label_ar) VALUES($1,'MEDIA_TEST_REGION','Région test','اختبار')",
      [refs.region],
    );
    await business.query(
      "INSERT INTO sectors(id,code,label_fr,label_ar) VALUES($1,'MEDIA_TEST_SECTOR','Secteur test','اختبار')",
      [refs.sector],
    );
    for (const [id, code] of [
      [refs.city, "MEDIA_TEST_CITY"],
      [refs.otherCity, "MEDIA_OTHER_CITY"],
    ])
      await business.query(
        "INSERT INTO cities(id,code,label_fr,label_ar,region_id,latitude,longitude) VALUES($1,$2,'Ville test','اختبار',$3,33.57,-7.59)",
        [id, code, refs.region],
      );
    for (const table of ["regions", "sectors", "cities"])
      await identityDb.pool.query(
        `INSERT INTO mobile_referentials(kind,id,active,data) SELECT $1,id,true,to_jsonb(r) FROM ${businessSchema}.${table} r`,
        [table],
      );
    for (const who of ["owner", "outsider"])
      await call(who, "post", "recruiter/company")
        .send({
          name: "Entreprise " + who,
          cityId: refs.city,
          sectorId: refs.sector,
          sizeRange: null,
          description: "Entreprise professionnelle de test",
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
    companyId =
      (
        await business.query<{ company_id: string }>(
          "SELECT company_id FROM company_members WHERE user_id=$1",
          [actor("owner").id],
        )
      ).rows[0]?.company_id ?? "";
    expect(companyId).not.toBe("");
    await call("admin", "post", `admin/companies/${companyId}/verify`)
      .send({ reason: "Entreprise fictive vérifiée pour les tests" })
      .expect(200);
    for (const [who, cityId] of [
      ["candidate", refs.city],
      ["untargeted", refs.otherCity],
    ] as const)
      await call(who, "put", "candidate/profile")
        .send({
          firstName: who,
          lastName: "Test",
          headline: "Profil professionnel",
          cityId,
          mobilityRegionIds: [],
          availability: "IMMEDIATE",
          availableFrom: null,
          workTypes: ["FULL_TIME"],
          visibility: "VISIBLE",
        })
        .expect(200);
  });

  afterAll(async () => {
    await app?.close();
    await identityDb?.onApplicationShutdown();
    await business?.end();
    if (root) {
      for (const schema of createdSchemas) {
        if (!/^campaign_(identity|business)_it_[a-f0-9]{12}$/.test(schema))
          throw new Error("Unsafe test cleanup");
        await root.pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      }
      await root.onApplicationShutdown();
    }
    await container?.stop();
  });

  it("keeps image uploads private, checks ownership and returns only public metadata", async () => {
    const id = await campaign();
    const path = `recruiter/campaigns/${id}/media`;
    await request(app.getHttpServer())
      .get("/v1/" + path + "/content")
      .expect(401);
    await uploadImage(id, "candidate").expect(403);
    await uploadImage(id, "outsider").expect(404);
    await uploadImage(id, "owner", jpeg(640, 960, { exif: true })).expect(200);
    const view = await ownView(id);
    expect(view.media).toMatchObject({ kind: "IMAGE", status: "READY", mimeType: "image/jpeg" });
    const saved = await stored(id);
    expect(storage.files.get(saved.storage_key)?.includes(Buffer.from(EXIF_MARKER))).toBe(false);
    await content(id, "outsider", "recruiter").expect(404);
    await content(id, "candidate", "recruiter").expect(403);
    await content(id).expect(404);
    const bytes = await content(id, "owner", "recruiter").expect(200);
    expect(bytes.headers["cache-control"]).toContain("no-store");
    expect(bytes.headers["content-type"]).toContain("image/jpeg");
    await content(id, "admin", "admin").expect(200);
    await content(id, "moderator", "admin").expect(200);
    await call("outsider", "delete", path).expect(404);
  });

  it("rejects spoofed, malformed and oversized images without changing the active media", async () => {
    const id = await campaign();
    await uploadImage(id).expect(200);
    const original = await stored(id);
    const originalKeys = [...storage.files.keys()].sort();
    await uploadImage(id, "owner", jpegWithoutSof()).expect(422);
    await call("owner", "put", `recruiter/campaigns/${id}/media`)
      .attach("file", png(640, 960), { filename: "spoof.jpg", contentType: "image/jpeg" })
      .expect(422);
    await call("owner", "put", `recruiter/campaigns/${id}/media`)
      .attach("file", png(640, 960, 5 * 1024 * 1024), {
        filename: "large.png",
        contentType: "image/png",
      })
      .expect(413);
    await call("owner", "put", `recruiter/campaigns/${id}/media`)
      .attach("file", Buffer.from("<svg></svg>"), {
        filename: "image.svg",
        contentType: "image/svg+xml",
      })
      .expect(415);
    expect((await stored(id)).storage_key).toBe(original.storage_key);
    expect([...storage.files.keys()].sort()).toEqual(originalKeys);
  });

  it("rechecks targeting, blocks and campaign state on every candidate media request", async () => {
    const id = await campaign(refs.city);
    await uploadImage(id).expect(200);
    await state(id, "PUBLISHED").expect(200);
    await content(id).expect(200);
    await content(id, "untargeted").expect(404);
    await business.query(
      "INSERT INTO blocks(candidate_user_id,company_id,blocked_by,created_by_user_id) VALUES($1,$2,'CANDIDATE',$1)",
      [actor("candidate").id, companyId],
    );
    await content(id).expect(404);
    await business.query("DELETE FROM blocks WHERE candidate_user_id=$1 AND company_id=$2", [
      actor("candidate").id,
      companyId,
    ]);
    await content(id).expect(200);
    await state(id, "PAUSED").expect(200);
    await content(id).expect(404);
    await state(id, "PUBLISHED").expect(200);
    await business.query(
      "UPDATE professional_campaigns SET ends_at=now()-interval '1 second' WHERE id=$1",
      [id],
    );
    await content(id).expect(404);
    await content(id, "admin", "admin").expect(200);
  });

  it("requires vertical bounded video and a preview when using the verification-only processor", async () => {
    const id = await campaign();
    const path = `recruiter/campaigns/${id}/media`;
    await call("owner", "put", path)
      .attach("file", mp4(), { filename: "test.mp4", contentType: "video/mp4" })
      .expect(400);
    await uploadVideo(id, mp4({ width: 1920, height: 1080 })).expect(422);
    await uploadVideo(id, mp4({ width: 1080, height: 1080 })).expect(422);
    await uploadVideo(id, mp4({ durationMs: 95_000 })).expect(422);
    await uploadVideo(id, mp4({ durationMs: 100 })).expect(422);
    expect((await ownView(id)).media).toBeNull();
  });

  it("blocks publication while processing and serves a ready video with authenticated byte ranges", async () => {
    const id = await campaign();
    await uploadVideo(id).expect(200);
    expect((await ownView(id)).media).toMatchObject({
      kind: "VIDEO",
      status: "PROCESSING",
      hasThumbnail: true,
    });
    const blocked = await state(id, "PUBLISHED").expect(409);
    expect(blocked.body.errors).toContainEqual({ path: "media", code: "not_ready" });
    await app.get(CampaignMediaService).processPending(0);
    expect((await ownView(id)).media).toMatchObject({
      kind: "VIDEO",
      status: "READY",
      durationMs: 45_000,
    });
    await state(id, "PUBLISHED").expect(200);
    const saved = await stored(id);
    const bytes = storage.files.get(saved.storage_key);
    if (!bytes) throw new Error("Ready synthetic video missing from storage");
    const partial = await content(id).set("Range", "bytes=0-31").expect(206);
    expect(partial.headers["content-range"]).toBe(`bytes 0-31/${bytes.length}`);
    expect(partial.headers["content-length"]).toBe("32");
    expect(partial.headers["cache-control"]).toContain("no-store");
    expect(partial.body).toEqual(bytes.subarray(0, 32));
    await content(id).set("Range", "bytes=99999999-").expect(416);
    await call("candidate", "get", `candidate/campaigns/${id}/media/thumbnail`).expect(200);
    await call("owner", "delete", `recruiter/campaigns/${id}/media`).expect(409);
    await uploadImage(id).expect(409);
  });

  it("retries transient processing, fails durably after its budget and accepts a replacement", async () => {
    const id = await campaign();
    await uploadVideo(id).expect(200);
    const original = await stored(id);
    storage.failedReads.add(original.storage_key);
    try {
      await app.get(CampaignMediaService).processPending(0);
      expect((await ownView(id)).media?.status).toBe("PROCESSING");
      expect((await stored(id)).processing_attempts).toBe(1);
      for (let attempt = 0; attempt < 2; attempt++) {
        await business.query(
          "UPDATE professional_campaign_media SET next_attempt_at=now()-interval '1 second' WHERE campaign_id=$1",
          [id],
        );
        await app.get(CampaignMediaService).processPending(0);
      }
      expect((await ownView(id)).media?.status).toBe("FAILED");
      await state(id, "PUBLISHED").expect(409);
    } finally {
      storage.failedReads.delete(original.storage_key);
    }
    await uploadVideo(id).expect(200);
    await app.get(CampaignMediaService).processPending(0);
    expect((await ownView(id)).media?.status).toBe("READY");
    expect((await stored(id)).storage_key).not.toBe(original.storage_key);
    expect(storage.files.has(original.storage_key)).toBe(false);
    if (original.thumbnail_key) expect(storage.files.has(original.thumbnail_key)).toBe(false);
  });

  it("keeps active references, retries deletion and rolls back failed writes without losing the old image", async () => {
    const id = await campaign();
    await uploadImage(id).expect(200);
    const original = await stored(id);
    await business.query(
      "INSERT INTO media_storage_deletions(storage_key,reason) VALUES($1,'REPLACED') ON CONFLICT DO NOTHING",
      [original.storage_key],
    );
    await app.get(CandidateMediaService).purgeReleased();
    expect(storage.files.has(original.storage_key)).toBe(true);
    const keysBeforeFailure = [...storage.files.keys()].sort();
    storage.failNextPut = true;
    await uploadImage(id).expect(503);
    expect((await stored(id)).storage_key).toBe(original.storage_key);
    expect([...storage.files.keys()].sort()).toEqual(keysBeforeFailure);
    storage.failedDeletes.add(original.storage_key);
    await uploadImage(id).expect(200);
    const replacement = await stored(id);
    expect(replacement.storage_key).not.toBe(original.storage_key);
    expect(storage.files.has(original.storage_key)).toBe(true);
    expect(
      (
        await business.query("SELECT 1 FROM media_storage_deletions WHERE storage_key=$1", [
          original.storage_key,
        ])
      ).rowCount,
    ).toBe(1);
    storage.failedDeletes.delete(original.storage_key);
    await app.get(CandidateMediaService).purgeReleased();
    expect(storage.files.has(original.storage_key)).toBe(false);
    expect(storage.files.has(replacement.storage_key)).toBe(true);
    await call("owner", "delete", `recruiter/campaigns/${id}/media`).expect(200);
    expect((await ownView(id)).media).toBeNull();
    expect(storage.files.has(replacement.storage_key)).toBe(false);
    await content(id, "owner", "recruiter").expect(404);
  });

  it("withdraws removed campaigns immediately while preserving media for staff review", async () => {
    const id = await campaign();
    await uploadImage(id).expect(200);
    await state(id, "PUBLISHED").expect(200);
    await content(id).expect(200);
    const saved = await stored(id);
    await call("moderator", "post", `admin/campaigns/${id}/remove`)
      .send({ reason: "Retrait professionnel de test" })
      .expect(200);
    await content(id).expect(404);
    await content(id, "moderator", "admin").expect(200);
    await content(id, "admin", "admin").expect(200);
    await app.get(CandidateMediaService).purgeReleased();
    expect(storage.files.has(saved.storage_key)).toBe(true);
    expect(
      (
        await business.query("SELECT 1 FROM media_storage_references WHERE storage_key=$1", [
          saved.storage_key,
        ])
      ).rowCount,
    ).toBe(1);
    await uploadImage(id).expect(409);
    await call("owner", "delete", `recruiter/campaigns/${id}/media`).expect(409);
  });
});
