import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { migrate } from "../../db/migrator.js";
import {
  VERIFICATION_SENDER,
  type VerificationSender,
  type VerificationMessage,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { startPostgres, connect, connectionConfig } from "./database.js";
class Sender implements VerificationSender {
  sent: VerificationMessage[] = [];
  ensureAvailable() {}
  send(m: VerificationMessage) {
    this.sent.push(m);
    return Promise.resolve();
  }
}
describe("professional campaigns: API and disposable PostgreSQL", () => {
  let app: NestExpressApplication | undefined,
    db: pg.Client | undefined,
    container: StartedPostgreSqlContainer | undefined;
  const sender = new Sender();
  const users: Record<string, { token: string; id: string }> = {};
  const companies: Record<string, string> = {};
  let city: string, campaign: string;
  const sql = () => {
    if (!db) throw Error("DB not ready");
    return db;
  };
  const api = (who: string, method: "get" | "post" | "put", path: string) => {
    if (!app) throw Error("App not ready");
    const agent = request(app.getHttpServer());
    return agent[method]("/v1/" + path).set("Authorization", "Bearer " + users[who]?.token);
  };
  const input = (extra: Record<string, unknown> = {}) => ({
    title: "Recrutement de test",
    body: "Rencontrez notre entreprise pour découvrir ses emplois.",
    kind: "RECRUITMENT",
    sponsored: true,
    endsAt: "2030-01-01T12:00:00Z",
    action: { kind: "COMPANY" },
    criteria: {},
    ...extra,
  });
  beforeAll(async () => {
    container = await startPostgres();
    await migrate({ direction: "up", count: Infinity, database: connectionConfig(container) });
    db = await connect(container);
    app = await createTestApp({
      config: testConfig({
        database: connectionConfig(container) as ReturnType<typeof testConfig>["database"],
      }),
      overrides: [{ token: VERIFICATION_SENDER, value: sender }],
    });
    for (const [name, role] of [
      ["a", "RECRUITER"],
      ["b", "RECRUITER"],
      ["c", "CANDIDATE"],
      ["admin", "RECRUITER"],
    ] as const) {
      const identifier = name + "@example.com";
      await request(app.getHttpServer())
        .post("/v1/auth/register")
        .send({
          role,
          identifier,
          password: "mot-de-passe-test",
          consents: { terms: true, privacy: true, dataProcessing: true },
        })
        .expect(202);
      const r = await request(app.getHttpServer())
        .post("/v1/auth/verify")
        .send({ identifier, code: sender.sent.findLast((m) => m.to === identifier)?.code })
        .expect(200);
      users[name] = { token: r.body.session.token as string, id: r.body.user.id as string };
    }
    await sql().query("UPDATE users SET role='ADMIN' WHERE id=$1", [users["admin"]?.id]);
    await sql().query(
      "INSERT INTO candidate_profiles(user_id,first_name,last_name,visibility) VALUES($1,'Candidat','Test','HIDDEN')",
      [users["c"]?.id],
    );
    for (const name of ["a", "b"]) {
      const r = await sql().query<{ id: string }>(
        "INSERT INTO companies(name) VALUES($1) RETURNING id",
        ["Entreprise " + name],
      );
      companies[name] = r.rows[0]?.id ?? "";
      await sql().query("INSERT INTO company_members(company_id,user_id) VALUES($1,$2)", [
        companies[name],
        users[name]?.id,
      ]);
    }
    const reg = await sql().query<{ id: string }>(
      "INSERT INTO regions(code,label_fr,label_ar) VALUES('TEST_CAMPAIGN_R','Region test','اختبار') RETURNING id",
    );
    const ci = await sql().query<{ id: string }>(
      "INSERT INTO cities(code,label_fr,label_ar,region_id,latitude,longitude) VALUES('TEST_CAMPAIGN_C','Ville test','اختبار',$1,0,0) RETURNING id",
      [reg.rows[0]?.id],
    );
    city = ci.rows[0]?.id ?? "";
  });
  afterAll(async () => {
    await app?.close();
    await db?.end();
    await container?.stop();
  });
  it("creates a private draft and keeps sponsored disclosure", async () => {
    const r = await api("a", "post", "recruiter/campaigns").send(input()).expect(201);
    campaign = r.body.campaign.id as string;
    expect(r.body.campaign.status).toBe("DRAFT");
    expect(r.body.campaign.sponsored).toBe(true);
    expect((await api("c", "get", "candidate/campaigns").expect(200)).body.items).toEqual([]);
  });
  it("isolates company reads, edits, status and metrics", async () => {
    for (const path of [campaign, campaign + "/metrics"])
      await api("b", "get", "recruiter/campaigns/" + path).expect(404);
    await api("b", "put", "recruiter/campaigns/" + campaign)
      .send(input())
      .expect(404);
    await api("b", "post", "recruiter/campaigns/" + campaign + "/status")
      .send({ status: "PUBLISHED" })
      .expect(404);
  });
  it("rejects sensitive targeting and forged owner fields", async () => {
    for (const extra of [
      { criteria: { gender: "female" } },
      { companyId: companies["b"] },
      { endsAt: "2020-01-01T00:00:00Z" },
      { criteria: { cityId: "00000000-0000-4000-8000-000000000000" } },
    ])
      await api("a", "post", "recruiter/campaigns").send(input(extra)).expect(400);
  });
  it("requires role and session", async () => {
    await api("c", "post", "recruiter/campaigns").send(input()).expect(403);
    await api("a", "get", "candidate/campaigns").expect(403);
    if (!app) throw Error("missing");
    await request(app.getHttpServer()).get("/v1/candidate/campaigns").expect(401);
  });
  it("publishes and supports company filter and stable pagination", async () => {
    await api("a", "post", "recruiter/campaigns/" + campaign + "/status")
      .send({ status: "PUBLISHED" })
      .expect(200);
    const r = await api("c", "get", "candidate/campaigns?companyId=" + companies["a"]).expect(200);
    expect(r.body.items.map((x: { id: string }) => x.id)).toEqual([campaign]);
    expect(r.body.items[0].sponsored).toBe(true);
    await api("c", "get", "candidate/campaigns?cursor=forged").expect(400);
  });
  it("counts real events once per candidate; reading alone does not count", async () => {
    const path = "recruiter/campaigns/" + campaign + "/metrics";
    expect((await api("a", "get", path).expect(200)).body).toEqual({
      impressions: 0,
      views: 0,
      clicks: 0,
      applications: 0,
      registrations: 0,
      cost: null,
    });
    for (const kind of ["IMPRESSION", "VIEW", "CLICK"])
      for (let n = 0; n < 2; n++)
        await api("c", "post", "candidate/campaigns/" + campaign + "/events")
          .send({ kind })
          .expect(204);
    expect((await api("a", "get", path).expect(200)).body).toEqual({
      impressions: 1,
      views: 1,
      clicks: 1,
      applications: 0,
      registrations: 0,
      cost: null,
    });
  });
  it("honors pause and rejects events on unpublished campaign", async () => {
    await api("a", "post", "recruiter/campaigns/" + campaign + "/status")
      .send({ status: "PAUSED" })
      .expect(200);
    expect((await api("c", "get", "candidate/campaigns").expect(200)).body.items).toEqual([]);
    await api("c", "post", "candidate/campaigns/" + campaign + "/events")
      .send({ kind: "CLICK" })
      .expect(404);
    await api("a", "post", "recruiter/campaigns/" + campaign + "/status")
      .send({ status: "PUBLISHED" })
      .expect(200);
    await api("a", "put", "recruiter/campaigns/" + campaign)
      .send(input())
      .expect(409);
  });
  it("blocked company is absent; its events cannot be forged", async () => {
    await sql().query(
      "INSERT INTO blocks(candidate_user_id,company_id,blocked_by) VALUES($1,$2,'CANDIDATE')",
      [users["c"]?.id, companies["a"]],
    );
    expect((await api("c", "get", "candidate/campaigns").expect(200)).body.items).toEqual([]);
    await api("c", "post", "candidate/campaigns/" + campaign + "/events")
      .send({ kind: "CLICK" })
      .expect(404);
    await sql().query("DELETE FROM blocks WHERE candidate_user_id=$1", [users["c"]?.id]);
  });
  it("expired campaign disappears and cannot acquire events or resume", async () => {
    await sql().query(
      "UPDATE professional_campaigns SET ends_at=now()-interval '1 second' WHERE id=$1",
      [campaign],
    );
    expect((await api("c", "get", "candidate/campaigns").expect(200)).body.items).toEqual([]);
    await api("c", "post", "candidate/campaigns/" + campaign + "/events")
      .send({ kind: "IMPRESSION" })
      .expect(404);
    await api("a", "post", "recruiter/campaigns/" + campaign + "/status")
      .send({ status: "PAUSED" })
      .expect(200);
    await api("a", "post", "recruiter/campaigns/" + campaign + "/status")
      .send({ status: "PUBLISHED" })
      .expect(409);
  });
  it("city targeting excludes profiles with no matching declared city", async () => {
    const r = await api("a", "post", "recruiter/campaigns")
      .send(input({ criteria: { cityId: city } }))
      .expect(201);
    await api("a", "post", "recruiter/campaigns/" + r.body.campaign.id + "/status")
      .send({ status: "PUBLISHED" })
      .expect(200);
    expect((await api("c", "get", "candidate/campaigns").expect(200)).body.items).toEqual([]);
  });
  it("administration can remove; business actors cannot; decision has history", async () => {
    const r = await api("a", "post", "recruiter/campaigns").send(input()).expect(201);
    const id = r.body.campaign.id as string;
    await api("a", "post", "recruiter/campaigns/" + id + "/status")
      .send({ status: "PUBLISHED" })
      .expect(200);
    await api("a", "post", "admin/campaigns/" + id + "/remove")
      .send({ reason: "Contenu hors emploi" })
      .expect(403);
    await api("admin", "post", "admin/campaigns/" + id + "/remove")
      .send({ reason: "Contenu hors emploi" })
      .expect(200);
    await api("a", "post", "recruiter/campaigns/" + id + "/status")
      .send({ status: "PUBLISHED" })
      .expect(409);
    expect(
      (
        await sql().query(
          "SELECT action,reason FROM professional_campaign_history WHERE campaign_id=$1 AND action='REMOVE'",
          [id],
        )
      ).rows,
    ).toEqual([{ action: "REMOVE", reason: "Contenu hors emploi" }]);
  });
  it("positive city targeting includes only the matching candidate", async () => {
    const r = await api("a", "post", "recruiter/campaigns")
      .send(input({ criteria: { cityId: city } }))
      .expect(201);
    const id = r.body.campaign.id as string;
    await api("a", "post", "recruiter/campaigns/" + id + "/status")
      .send({ status: "PUBLISHED" })
      .expect(200);
    await sql().query("UPDATE candidate_profiles SET city_id=$2 WHERE user_id=$1", [
      users["c"]?.id,
      city,
    ]);
    expect(
      (await api("c", "get", "candidate/campaigns").expect(200)).body.items.map(
        (i: { id: string }) => i.id,
      ),
    ).toContain(id);
  });
  it("target must belong to the recruiter and be published", async () => {
    const insert = await sql().query<{ id: string }>(
      "INSERT INTO job_offers(company_id,title,description) VALUES($1,'Offre test','Description test') RETURNING id",
      [companies["b"]],
    );
    const target = insert.rows[0]?.id;
    await api("a", "post", "recruiter/campaigns")
      .send(input({ action: { kind: "JOB", id: target } }))
      .expect(400);
    const r = await api("b", "post", "recruiter/campaigns")
      .send(input({ action: { kind: "JOB", id: target } }))
      .expect(201);
    const id = r.body.campaign.id as string;
    await api("b", "post", "recruiter/campaigns/" + id + "/status")
      .send({ status: "PUBLISHED" })
      .expect(409);
    await sql().query("UPDATE job_offers SET status='PUBLISHED',published_at=now() WHERE id=$1", [
      target,
    ]);
    await api("b", "post", "recruiter/campaigns/" + id + "/status")
      .send({ status: "PUBLISHED" })
      .expect(200);
    expect(
      (await api("c", "get", "candidate/campaigns").expect(200)).body.items.map(
        (i: { id: string }) => i.id,
      ),
    ).toContain(id);
    await sql().query("UPDATE job_offers SET status='PAUSED' WHERE id=$1", [target]);
    await api("c", "post", "candidate/campaigns/" + id + "/events")
      .send({ kind: "CLICK" })
      .expect(404);
  });
  it("own data export contains own events and company campaigns only", async () => {
    const c = await api("c", "get", "account/data-export").expect(200);
    expect(c.body.campaignEvents).toHaveLength(3);
    expect(
      c.body.campaignEvents.every((e: { campaign_id: string }) => e.campaign_id === campaign),
    ).toBe(true);
    const a = await api("a", "get", "account/data-export").expect(200);
    expect(
      a.body.campaigns.every((e: { title: string }) => e.title === "Recrutement de test"),
    ).toBe(true);
  });
  it("restricted companies cannot publish and disappear from the feed", async () => {
    await sql().query(
      "UPDATE companies SET verification_status='RESTRICTED',verification_reason='Test restriction' WHERE id=$1",
      [companies["a"]],
    );
    const r = await api("a", "get", "recruiter/campaigns").expect(200);
    const owned = r.body.items[0]?.id as string;
    await api("a", "post", "recruiter/campaigns/" + owned + "/status")
      .send({ status: "PUBLISHED" })
      .expect(409);
    expect(
      (await api("c", "get", "candidate/campaigns").expect(200)).body.items.filter(
        (i: { company: { id: string } }) => i.company.id === companies["a"],
      ),
    ).toEqual([]);
  });
  it("migration rollback and reapply succeeds on this disposable DB", async () => {
    // Streaming des annonces, envoi par morceaux, sous-titres, streaming, cibles de signalement, mesure et médias des annonces (migrations suivantes) puis annonces.
    await migrate({
      direction: "down",
      count: 8,
      database: connectionConfig(container as StartedPostgreSqlContainer),
    });
    expect(
      (await sql().query("SELECT to_regclass('professional_campaigns') AS t")).rows[0]?.t,
    ).toBe(null);
    await migrate({
      direction: "up",
      count: 8,
      database: connectionConfig(container as StartedPostgreSqlContainer),
    });
  });
});
