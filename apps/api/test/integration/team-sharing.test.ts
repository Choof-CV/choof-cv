import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Database } from "../../src/database/database.js";
import { loadApiConfig } from "../../src/config/app-config.js";
import { IdentityService } from "../../src/identity/service.js";
import { LEGAL_VERSION } from "../../src/identity/model.js";
import type { VerificationDelivery, VerificationMessage } from "../../src/identity/delivery.js";
import type { TeamDelivery, TeamMessage } from "../../src/restored/team/team-delivery.js";
import { TeamService } from "../../src/restored/team/team.service.js";
import { CandidateVideoService } from "../../src/restored/candidate-profile/candidate-video.service.js";
import type { MediaStorage } from "../../src/restored/media/media-storage.js";
import { migrateRestoredBusiness } from "../../src/restored/migrate.js";
import { createTestApp } from "../helpers.js";
import { jpeg, mp4 } from "../restored-media-fixtures.js";

class Delivery implements VerificationDelivery, TeamDelivery {
  sent: VerificationMessage[] = [];
  teamSent: TeamMessage[] = [];
  available = true;
  async send(message: VerificationMessage | TeamMessage) {
    if ("companyName" in message) {
      if (!this.available) throw new Error("Isolated delivery failure");
      this.teamSent.push(message);
    } else this.sent.push(message);
  }
}
class Storage implements MediaStorage {
  files = new Map<string, Buffer>();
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
    this.files.delete(key);
  }
}
describe("company team invitations and private profile sharing", () => {
  const suffix = randomBytes(6).toString("hex");
  const identitySchema = "team_identity_it_" + suffix,
    businessSchema = "team_business_it_" + suffix;
  const delivery = new Delivery(),
    storage = new Storage();
  const accounts: Record<string, { id: string; token: string; email: string }> = {};
  const refs: Record<string, string> = {};
  let app: NestExpressApplication,
    base: Database,
    db: Database,
    business: pg.Pool,
    identity: IdentityService;
  let videoId: string, secondVideoId: string, companyId: string, joinedInvitation: string;
  const input = {
    name: "Entreprise équipe",
    sizeRange: null,
    description: "Entreprise de test",
    websiteUrl: null,
    socialUrls: [],
    representative: {
      firstName: "Test",
      lastName: "RH",
      jobTitle: "Responsable",
      professionalEmail: "rh@choofcv.example",
      professionalPhone: "+212600000000",
    },
  };
  const actor = (who: string) => {
    const value = accounts[who];
    if (!value) throw new Error("Missing test account: " + who);
    return value;
  };
  const call = (who: string, method: "get" | "post" | "put" | "delete", path: string) => {
    const agent = request(app.getHttpServer());
    return agent[method]("/v1/recruiter/" + path).auth(actor(who).token, { type: "bearer" });
  };
  async function account(name: string, role: "candidate" | "recruiter" = "recruiter") {
    const email = name.toLowerCase() + "-" + suffix + "@choofcv.example";
    const signup = await identity.signup({
      email,
      password: "test-password-team-2026",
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
    const session = await identity.login(email, "test-password-team-2026");
    accounts[name] = { id: session.account.id, token: session.token, email };
  }
  async function video(who: string) {
    const candidate = (method: "post" | "put", path: string) => {
      const agent = request(app.getHttpServer());
      return agent[method]("/v1/candidate/" + path).auth(actor(who).token, { type: "bearer" });
    };
    await candidate("put", "profile")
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
    const created = await candidate("post", "video-cvs")
      .attach("video", mp4({ width: 1080, height: 1920 }), {
        filename: "test.mp4",
        contentType: "video/mp4",
      })
      .attach("thumbnail", jpeg(540, 960), { filename: "test.jpg", contentType: "image/jpeg" })
      .expect(201);
    const id = created.body.videoCv.id as string;
    await app.get(CandidateVideoService).processPending(0);
    await candidate("put", "video-cvs/" + id + "/metadata")
      .send({ title: "Profil " + who, occupationId: refs.occupation, skillIds: [refs.skill] })
      .expect(200);
    await candidate("post", "video-cvs/" + id + "/publish").expect(200);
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
    for (const [table, name] of [
      ["regions", "region"],
      ["cities", "city"],
      ["sectors", "sector"],
      ["occupations", "family"],
      ["occupations", "occupation"],
      ["skills", "skill"],
    ] as const) {
      const id = randomUUID();
      refs[name] = id;
      const columns = ["id", "code", "label_fr", "label_ar"],
        values: unknown[] = [id, "TEST_" + name.toUpperCase(), "Test métier", "اختبار"];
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
      if (["regions", "cities", "sectors"].includes(table)) {
        const data = (
          await business.query("SELECT to_jsonb(r) AS data FROM " + table + " r WHERE id=$1", [id])
        ).rows[0].data;
        await db.pool.query(
          "INSERT INTO mobile_referentials(kind,id,active,data) VALUES($1,$2,true,$3)",
          [table, id, data],
        );
      }
    }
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
      teamDelivery: delivery,
      restoredMediaStorage: storage,
    });
    identity = app.get(IdentityService);
    for (const who of ["owner", "outsider", "wrong"]) await account(who);
    for (const who of ["candidate", "second"]) await account(who, "candidate");
    for (const who of ["owner", "outsider"])
      await call(who, "post", "company")
        .send({ ...input, name: "Entreprise " + who, cityId: refs.city, sectorId: refs.sector })
        .expect(201);
    videoId = await video("candidate");
    secondVideoId = await video("second");
    await call("owner", "get", "team").expect(200);
    companyId = (
      await business.query("SELECT company_id FROM company_members WHERE user_id=$1", [
        actor("owner").id,
      ])
    ).rows[0].company_id;
  });
  afterAll(async () => {
    await app?.close();
    await db?.onApplicationShutdown();
    await business?.end();
    if (base) {
      for (const schema of [identitySchema, businessSchema]) {
        if (!/^team_(identity|business)_it_[a-f0-9]{12}$/.test(schema))
          throw new Error("Unsafe test cleanup");
        await base.pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      }
      await base.onApplicationShutdown();
    }
  });
  it("invites by normalized e-mail, accepts with the same verified recruiter account and keeps one company", async () => {
    await request(app.getHttpServer()).get("/v1/recruiter/team").expect(401);
    await call("candidate", "get", "team").expect(403);
    const email = "member-" + suffix + "@choofcv.example";
    const invited = await call("owner", "post", "team/invitations")
      .send({ email: "  " + email.toUpperCase() + "  ", language: "ar" })
      .expect(201);
    joinedInvitation = invited.body.invitation.id;
    expect(invited.body.invitation.delivery).toBe("SENT");
    expect(delivery.teamSent.at(-1)?.to).toBe(email);
    expect(delivery.teamSent.at(-1)?.language).toBe("ar");
    await call("owner", "post", "team/invitations").send({ email }).expect(409);
    await call("wrong", "post", "team/invitations/" + joinedInvitation + "/accept").expect(404);
    await account("member");
    expect((await call("member", "get", "team").expect(200)).body.received[0].id).toBe(
      joinedInvitation,
    );
    await call("member", "post", "team/invitations/" + joinedInvitation + "/accept").expect(200);
    await call("member", "post", "team/invitations/" + joinedInvitation + "/accept").expect(200);
    const overview = (await call("member", "get", "team").expect(200)).body;
    expect(overview.team.role).toBe("MEMBER");
    expect(overview.team.members.map((m: { userId: string }) => m.userId).sort()).toEqual(
      [actor("owner").id, actor("member").id].sort(),
    );
    expect(overview.team.invitations).toEqual([]);
    const ownerCompany = (await call("owner", "get", "company").expect(200)).body.company;
    const memberCompany = (await call("member", "get", "company").expect(200)).body.company;
    expect(memberCompany.id).toBe(ownerCompany.id);
    expect(memberCompany.name).toBe(ownerCompany.name);
    expect(memberCompany.membershipRole).toBe("MEMBER");
    for (const method of ["post", "put"] as const)
      await call("member", method, "company")
        .send({ ...input, cityId: refs.city, sectorId: refs.sector })
        .expect(403);
    await call("member", "put", "company/logo")
      .attach("file", jpeg(80, 80), { filename: "logo.jpg", contentType: "image/jpeg" })
      .expect(403);
    await call("member", "delete", "company/logo").expect(403);
    await call("member", "post", "team/invitations")
      .send({ email: "someone@choofcv.example" })
      .expect(403);
    await call("owner", "post", "team/invitations").send({ email }).expect(409);
    expect(
      (
        await business.query("SELECT company_id FROM company_members WHERE user_id=$1", [
          actor("member").id,
        ])
      ).rows[0].company_id,
    ).toBe(companyId);
  });
  it("shares profiles with notes and pagination, keeps personal favorites private and isolates companies", async () => {
    await call("owner", "post", "candidates/" + videoId + "/share")
      .send({ note: "À revoir ensemble" })
      .expect(200);
    await call("member", "post", "candidates/" + videoId + "/share")
      .send({ note: "Ne remplace pas la note" })
      .expect(200);
    expect(
      (
        await business.query(
          "SELECT count(*)::int AS n FROM company_candidate_shares WHERE company_id=$1 AND video_cv_id=$2",
          [companyId, videoId],
        )
      ).rows[0].n,
    ).toBe(1);
    const ownerShare = (await call("member", "get", "team/shares").expect(200)).body.items[0];
    expect(ownerShare.note).toBe("À revoir ensemble");
    expect(ownerShare.canRemove).toBe(false);
    expect(JSON.stringify(ownerShare)).not.toContain("@choofcv.example");
    await call("member", "delete", "team/shares/" + ownerShare.id).expect(403);
    expect((await call("outsider", "get", "team/shares").expect(200)).body.items).toEqual([]);
    await call("outsider", "delete", "team/shares/" + ownerShare.id).expect(404);
    await call("owner", "post", "candidates/" + videoId + "/favorite").expect(201);
    expect((await call("member", "get", "candidate-favorites").expect(200)).body.items).toEqual([]);
    await call("member", "post", "candidates/" + secondVideoId + "/share")
      .send({})
      .expect(200);
    const page = (await call("member", "get", "team/shares?limit=1").expect(200)).body;
    expect(page.items).toHaveLength(1);
    const next = (
      await call(
        "member",
        "get",
        "team/shares?limit=1&cursor=" + encodeURIComponent(page.nextCursor),
      ).expect(200)
    ).body;
    expect(new Set([page.items[0].candidate.id, next.items[0].candidate.id])).toEqual(
      new Set([videoId, secondVideoId]),
    );
    expect(next.nextCursor).toBeNull();
    await call("member", "get", "team/shares?companyId=" + companyId).expect(400);
    await call("member", "get", "team/shares?cursor=invalid").expect(400);
    await call("owner", "post", "candidates/" + videoId + "/share")
      .send({ note: "x".repeat(1001) })
      .expect(400);
    const own = (await call("member", "get", "team/shares").expect(200)).body.items.find(
      (i: { candidate: { id: string } }) => i.candidate.id === secondVideoId,
    );
    expect(own.canRemove).toBe(true);
    await call("member", "delete", "team/shares/" + own.id).expect(204);
  });
  it("rechecks candidate visibility, company restrictions and blocking on every shared-profile access", async () => {
    const candidateId = actor("candidate").id;
    for (const visibility of ["HIDDEN", "ON_APPLICATION_ONLY"]) {
      await business.query("UPDATE candidate_profiles SET visibility=$2 WHERE user_id=$1", [
        candidateId,
        visibility,
      ]);
      expect((await call("member", "get", "team/shares").expect(200)).body.items).toEqual([]);
      await call("member", "get", "candidates/" + videoId).expect(404);
      await call("member", "get", "candidates/" + videoId + "/video").expect(404);
      await call("owner", "post", "candidates/" + videoId + "/share")
        .send({})
        .expect(404);
    }
    await business.query("UPDATE candidate_profiles SET visibility='VISIBLE' WHERE user_id=$1", [
      candidateId,
    ]);
    await business.query(
      "INSERT INTO blocks(candidate_user_id,company_id,blocked_by) VALUES($1,$2,'COMPANY')",
      [candidateId, companyId],
    );
    expect((await call("member", "get", "team/shares").expect(200)).body.items).toEqual([]);
    await business.query("DELETE FROM blocks WHERE company_id=$1 AND candidate_user_id=$2", [
      companyId,
      candidateId,
    ]);
    await business.query(
      "UPDATE users SET status='SUSPENDED',suspended_at=now(),suspension_reason='Test' WHERE id=$1",
      [candidateId],
    );
    expect((await call("member", "get", "team/shares").expect(200)).body.items).toEqual([]);
    await business.query(
      "UPDATE users SET status='ACTIVE',suspended_at=NULL,suspension_reason=NULL WHERE id=$1",
      [candidateId],
    );
    await db.pool.query(
      "UPDATE companies SET verification_status='rejected',verification_reason='Test' WHERE owner_id=$1",
      [actor("owner").id],
    );
    await call("owner", "get", "team").expect(200); // synchronise la décision réelle
    await call("member", "get", "team/shares").expect(403);
    await call("member", "post", "candidates/" + videoId + "/share")
      .send({})
      .expect(403);
    await db.pool.query(
      "UPDATE companies SET verification_status='pending',verification_reason=NULL,updated_at=now() WHERE owner_id=$1",
      [actor("owner").id],
    );
    await call("owner", "get", "team").expect(200);
    expect((await call("member", "get", "team/shares").expect(200)).body.items).toHaveLength(1);
  });
  it("handles delivery retry, revoked, expired and declined invitations and concurrent company joins", async () => {
    const invite = async (who: string, email: string) =>
      (await call(who, "post", "team/invitations").send({ email }).expect(201)).body.invitation;
    delivery.available = false;
    const delayed = await invite("owner", actor("wrong").email);
    expect(delayed.delivery).toBe("PENDING");
    delivery.available = true;
    await business.query(
      "UPDATE company_team_invitations SET delivery_attempted_at=NULL WHERE id=$1",
      [delayed.id],
    );
    await app.get(TeamService).flushOutbox(delayed.id);
    expect(delivery.teamSent.some((m) => m.id === delayed.id)).toBe(true);
    await call("owner", "post", "team/invitations/" + delayed.id + "/resend").expect(429);
    await call("member", "delete", "team/invitations/" + delayed.id).expect(403);
    await call("outsider", "delete", "team/invitations/" + delayed.id).expect(404);
    await call("owner", "delete", "team/invitations/" + delayed.id).expect(204);
    await call("wrong", "post", "team/invitations/" + delayed.id + "/accept").expect(409);
    const expired = await invite("owner", actor("wrong").email);
    await business.query(
      "UPDATE company_team_invitations SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day' WHERE id=$1",
      [expired.id],
    );
    await call("wrong", "post", "team/invitations/" + expired.id + "/accept").expect(409);
    const declined = await invite("owner", actor("wrong").email);
    await call("wrong", "post", "team/invitations/" + declined.id + "/decline").expect(200);
    await call("wrong", "post", "team/invitations/" + declined.id + "/accept").expect(409);
    const conflict = await invite("owner", actor("outsider").email);
    await call("outsider", "post", "team/invitations/" + conflict.id + "/accept").expect(409);
    await account("concurrent");
    const one = await invite("owner", actor("concurrent").email),
      two = await invite("outsider", actor("concurrent").email);
    const results = await Promise.all([
      call("concurrent", "post", "team/invitations/" + one.id + "/accept"),
      call("concurrent", "post", "team/invitations/" + two.id + "/accept"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      (
        await business.query("SELECT count(*)::int AS n FROM company_members WHERE user_id=$1", [
          actor("concurrent").id,
        ])
      ).rows[0].n,
    ).toBe(1);
    const share = (await call("owner", "get", "team/shares").expect(200)).body.items[0];
    await call("owner", "delete", "team/shares/" + share.id).expect(204);
    expect((await call("member", "get", "team/shares").expect(200)).body.items).toEqual([]);
  });
});
