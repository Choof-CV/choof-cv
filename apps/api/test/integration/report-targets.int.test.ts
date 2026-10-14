import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, migrationsSince, startPostgres } from "./database.js";

// Signalement des offres, des entreprises et des annonces par un candidat (CDC §5, §7.5, §10, §13), traité par
// l'administration comme les autres signalements. PostgreSQL 18.6 JETABLE ; comptes et textes de TEST uniquement.

class Sender implements VerificationSender {
  sent: VerificationMessage[] = [];
  ensureAvailable() {}
  send(m: VerificationMessage) {
    this.sent.push(m);
    return Promise.resolve();
  }
}

describe("signalement des offres, entreprises et annonces", () => {
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let container: StartedPostgreSqlContainer | undefined;
  const sender = new Sender();
  const users: Record<string, { token: string; id: string }> = {};
  const companies: Record<string, string> = {};
  let job = "";
  let draftJob = "";
  let campaign = "";

  const sql = () => {
    if (!db) throw Error("base non démarrée");
    return db;
  };
  const api = (who: string, method: "get" | "post", path: string) => {
    if (!app) throw Error("application non démarrée");
    const agent = request(app.getHttpServer());
    return agent[method]("/v1/" + path).set("Authorization", "Bearer " + users[who]?.token);
  };
  const report = (targetType: string, targetId: string, category = "FRAUD") => ({
    targetType,
    targetId,
    category,
    description: "Signalement de test.",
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
      ["c", "CANDIDATE"],
      ["admin", "RECRUITER"],
    ] as const) {
      const identifier = name + ".signalement@example.com";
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
    for (const [name, status, reason] of [
      ["a", "VERIFIED", null],
      ["rejected", "REJECTED", "Motif de test."],
    ] as const) {
      const r = await sql().query<{ id: string }>(
        `INSERT INTO companies(name,verification_status,verification_reason,verified_at)
         VALUES($1,$2,$3,CASE WHEN $2 = 'VERIFIED' THEN now() END) RETURNING id`,
        ["Entreprise " + name, status, reason],
      );
      companies[name] = r.rows[0]?.id ?? "";
    }
    await sql().query("INSERT INTO company_members(company_id,user_id) VALUES($1,$2)", [
      companies["a"],
      users["a"]?.id,
    ]);
    const jobs = await sql().query<{ id: string }>(
      `INSERT INTO job_offers(company_id,title,description,status,published_at)
       VALUES ($1,'Offre publiée','Description test','PUBLISHED',now()),
              ($1,'Offre brouillon','Description test','DRAFT',NULL)
       RETURNING id`,
      [companies["a"]],
    );
    job = jobs.rows[0]?.id ?? "";
    draftJob = jobs.rows[1]?.id ?? "";
    const created = await api("a", "post", "recruiter/campaigns")
      .send({
        title: "Journée de recrutement",
        body: "Rencontrez notre équipe.",
        kind: "RECRUITMENT",
        sponsored: true,
        endsAt: "2030-01-01T12:00:00Z",
        action: { kind: "COMPANY" },
        criteria: {},
      })
      .expect(201);
    campaign = created.body.campaign.id as string;
    await api("a", "post", `recruiter/campaigns/${campaign}/status`)
      .send({ status: "PUBLISHED" })
      .expect(200);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await container?.stop();
  });

  it("offre visible : signalée avec une preuve figée ; doublon refusé ; brouillon introuvable", async () => {
    const r = await api("c", "post", "candidate/reports")
      .send(report("JOB_OFFER", job))
      .expect(201);
    expect(r.body.report).toMatchObject({ targetType: "JOB_OFFER", targetId: job, status: "OPEN" });
    const { rows } = await sql().query<{ evidence: Record<string, unknown>; urgency: string }>(
      "SELECT evidence, urgency FROM reports WHERE id = $1",
      [r.body.report.id],
    );
    expect(rows[0]?.urgency).toBe("HIGH");
    expect(rows[0]?.evidence).toMatchObject({
      companyId: companies["a"],
      jobOffer: { id: job, title: "Offre publiée", status: "PUBLISHED" },
    });
    await api("c", "post", "candidate/reports").send(report("JOB_OFFER", job)).expect(409);
    await api("c", "post", "candidate/reports").send(report("JOB_OFFER", draftJob)).expect(404);
  });

  it("entreprise visible signalée ; entreprise refusée sans relation avec le candidat : introuvable", async () => {
    const r = await api("c", "post", "candidate/reports")
      .send(report("COMPANY", companies["a"] ?? "", "SPAM"))
      .expect(201);
    const { rows } = await sql().query<{ evidence: Record<string, unknown> }>(
      "SELECT evidence FROM reports WHERE id = $1",
      [r.body.report.id],
    );
    expect(rows[0]?.evidence).toMatchObject({
      company: { id: companies["a"], name: "Entreprise a", verificationStatus: "VERIFIED" },
    });
    await api("c", "post", "candidate/reports")
      .send(report("COMPANY", companies["rejected"] ?? ""))
      .expect(404);
  });

  it("annonce affichée au candidat signalée ; annonce close : introuvable", async () => {
    const r = await api("c", "post", "candidate/reports")
      .send(report("CAMPAIGN", campaign, "INAPPROPRIATE"))
      .expect(201);
    const { rows } = await sql().query<{ evidence: Record<string, unknown> }>(
      "SELECT evidence FROM reports WHERE id = $1",
      [r.body.report.id],
    );
    expect(rows[0]?.evidence).toMatchObject({
      companyId: companies["a"],
      campaign: { id: campaign, title: "Journée de recrutement", sponsored: true },
    });
    const closed = await api("a", "post", "recruiter/campaigns")
      .send({
        title: "Annonce close",
        body: "Texte.",
        kind: "RECRUITMENT",
        sponsored: false,
        endsAt: "2030-01-01T12:00:00Z",
        action: { kind: "COMPANY" },
        criteria: {},
      })
      .expect(201);
    await api("c", "post", "candidate/reports")
      .send(report("CAMPAIGN", closed.body.campaign.id as string))
      .expect(404);
  });

  it("réservé au candidat : un recruteur ne peut pas signaler une offre, une entreprise ni une annonce", async () => {
    for (const [type, id] of [
      ["JOB_OFFER", job],
      ["COMPANY", companies["a"] ?? ""],
      ["CAMPAIGN", campaign],
    ] as const) {
      await api("a", "post", "recruiter/reports").send(report(type, id)).expect(400);
    }
  });

  it("administration : file filtrée par objet, entreprise concernée retrouvée", async () => {
    for (const type of ["JOB_OFFER", "COMPANY", "CAMPAIGN"]) {
      const list = await api("admin", "get", `admin/reports?targetType=${type}`).expect(200);
      expect(list.body.items).toHaveLength(1);
      const id = list.body.items[0].id as string;
      const detail = await api("admin", "get", `admin/reports/${id}`).expect(200);
      expect(detail.body.report.concerned.companyId).toBe(companies["a"]);
    }
  });

  it("rollback de la migration puis réapplication", async () => {
    const database = connectionConfig(container as StartedPostgreSqlContainer);
    // Cibles de signalement et toutes les migrations suivantes.
    const count = migrationsSince("20261018090000000_report_targets.sql");
    await migrate({ direction: "down", count, database });
    const { rows } = await sql().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM reports WHERE target_type IN ('JOB_OFFER','COMPANY','CAMPAIGN')",
    );
    expect(rows[0]?.n).toBe(0);
    await migrate({ direction: "up", count, database });
  });
});
