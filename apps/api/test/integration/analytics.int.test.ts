import { createHmac } from "node:crypto";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import { AnalyticsStore } from "../../src/analytics/analytics.store.js";
import { RequestMetricsStore } from "../../src/analytics/request-metrics.js";
import { hashPassword } from "../../src/auth/credentials.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { reportError } from "../../src/common/errors/error-reporter.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Mesure (CDC §12.1, §13, §14) : événements analytiques et erreurs techniques dans la base de l'API, avec
// PostgreSQL 18.6 JETABLE. Comptes et textes de TEST uniquement.

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

const PASSWORD = "mot-de-passe-test";
const APP = { "x-choofcv-platform": "ios", "x-choofcv-app-version": "1.0.0" };

describe("mesure : événements analytiques, erreurs techniques, indicateurs", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let db: pg.Client | undefined;
  const apps: NestExpressApplication[] = [];
  const sender = new CapturingSender();
  let adminToken = "";
  let candidateId = "";
  let candidateToken = "";

  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const start = async () => {
    if (!postgres) throw new Error("base non démarrée");
    const app = await createTestApp({
      config: testConfig({
        database: connectionConfig(postgres) as ReturnType<typeof testConfig>["database"],
      }),
      overrides: [{ token: VERIFICATION_SENDER, value: sender }],
    });
    apps.push(app);
    return app;
  };
  const flush = async () => {
    for (const app of apps) await app.get(AnalyticsStore).flush();
  };
  const events = async (action: string) =>
    (
      await sql().query<{
        actor_hash: string | null;
        app_platform: string | null;
        app_version: string | null;
      }>(
        "SELECT actor_hash, app_platform, app_version FROM analytics_events WHERE action = $1 ORDER BY occurred_at",
        [action],
      )
    ).rows;
  const pseudonym = async (userId: string) => {
    const { rows } = await sql().query<{ pseudonym_key: string }>(
      "SELECT pseudonym_key FROM analytics_settings",
    );
    return createHmac("sha256", rows[0]?.pseudonym_key ?? "")
      .update(userId)
      .digest("hex");
  };

  beforeAll(async () => {
    postgres = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    db = await connect(postgres);
    const app = await start();
    const identifier = "candidat.mesure@example.com";
    await request(app.getHttpServer())
      .post("/v1/auth/register")
      .send({
        role: "CANDIDATE",
        identifier,
        password: PASSWORD,
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    const verified = await request(app.getHttpServer())
      .post("/v1/auth/verify")
      .set(APP)
      .send({ identifier, code: sender.sent.findLast((m) => m.to === identifier)?.code })
      .expect(200);
    candidateId = verified.body.user.id as string;
    candidateToken = verified.body.session.token as string;
    await sql().query(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ('ADMIN', 'admin.mesure@example.com', $1, 'ACTIVE', now())`,
      [await hashPassword(PASSWORD)],
    );
    adminToken = (
      await request(app.getHttpServer())
        .post("/v1/auth/login")
        .send({ identifier: "admin.mesure@example.com", password: PASSWORD })
        .expect(200)
    ).body.session.token as string;
  }, 180_000);

  afterAll(async () => {
    for (const app of apps) await app.close();
    await db?.end();
    await postgres?.stop();
  });

  it("événement enregistré : pseudonyme (jamais l'identifiant), plateforme et version de l'application", async () => {
    await flush();
    const [verified] = await events("registration_verified");
    expect(verified).toEqual({
      actor_hash: await pseudonym(candidateId),
      app_platform: "ios",
      app_version: "1.0.0",
    });
    const all = await sql().query("SELECT * FROM analytics_events");
    expect(JSON.stringify(all.rows)).not.toContain(candidateId);
    expect(JSON.stringify(all.rows)).not.toContain("candidat.mesure@example.com");
  });

  it("pseudonyme stable d'une instance de l'API à l'autre ; en-têtes inattendus ignorés", async () => {
    const other = await start();
    await request(other.getHttpServer())
      .post("/v1/auth/login")
      .set({ "x-choofcv-platform": "windows", "x-choofcv-app-version": "<script>" })
      .send({ identifier: "candidat.mesure@example.com", password: PASSWORD })
      .expect(200);
    await flush();
    const logins = await events("login");
    expect(logins.at(-1)).toEqual({
      actor_hash: await pseudonym(candidateId),
      app_platform: null,
      app_version: null,
    });
  });

  it("recherche comptée seulement avec un mot-clé ou un filtre", async () => {
    const app = apps[0];
    if (!app) throw new Error("application absente");
    await request(app.getHttpServer())
      .get("/v1/candidate/jobs")
      .set("Authorization", `Bearer ${candidateToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get("/v1/candidate/jobs?q=developpeur")
      .set("Authorization", `Bearer ${candidateToken}`)
      .expect(200);
    await flush();
    expect(await events("job_search")).toHaveLength(1);
  });

  it("erreurs de l'application mobile : enregistrées masquées, taille et débit limités", async () => {
    const app = apps[0];
    if (!app) throw new Error("application absente");
    await request(app.getHttpServer())
      .post("/v1/telemetry/errors")
      .set(APP)
      .send({
        name: "TypeError",
        message:
          "échec pour candidat.mesure@example.com avec Bearer abcdefghijklmnopqrstuvwxyz0123456789",
        context: { screen: "VideoCv", password: "secret-test" },
      })
      .expect(202);
    await request(app.getHttpServer())
      .post("/v1/telemetry/errors")
      .send({ name: "", message: "x" })
      .expect(400);
    await request(app.getHttpServer())
      .post("/v1/telemetry/errors")
      .send({ name: "E", message: "x", extra: "refusé" })
      .expect(400);
    await flush();
    const { rows } = await sql().query<{
      name: string;
      message: string;
      context: Record<string, unknown>;
      app_platform: string;
    }>("SELECT name, message, context, app_platform FROM technical_errors WHERE source = 'mobile'");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.app_platform).toBe("ios");
    expect(rows[0]?.message).not.toContain("candidat.mesure@example.com");
    expect(rows[0]?.message).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
    expect(rows[0]?.context).toEqual({ screen: "VideoCv", password: "[REDACTED]" });
    let limited = 0;
    for (let i = 0; i < 12; i += 1) {
      const response = await request(app.getHttpServer())
        .post("/v1/telemetry/errors")
        .send({ name: "E", message: "x" });
      if (response.status === 429) limited += 1;
    }
    expect(limited).toBeGreaterThan(0);
  });

  it("erreur de l'API signalée : comptée en base, masquée", async () => {
    reportError(new Error("panne pour candidat.mesure@example.com"), {
      source: "http",
      status: 500,
    });
    await flush();
    const { rows } = await sql().query<{ message: string }>(
      "SELECT message FROM technical_errors WHERE source = 'api'",
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain("candidat.mesure@example.com");
  });

  it("indicateurs de pilotage (§14) : recherches, comptes actifs, erreurs techniques", async () => {
    const app = apps[0];
    if (!app) throw new Error("application absente");
    const stats = (
      await request(app.getHttpServer())
        .get("/v1/admin/stats")
        .set("Authorization", `Bearer ${adminToken}`)
        .expect(200)
    ).body;
    expect(stats.engagement).toMatchObject({ searchesLast30Days: 1, returningUsersLast7Days: 0 });
    expect(stats.engagement.activeUsersLast7Days).toBeGreaterThanOrEqual(2);
    expect(stats.technical.mobileErrorsLast7Days).toBeGreaterThanOrEqual(1);
    expect(stats.technical.apiErrorsLast7Days).toBeGreaterThanOrEqual(1);
    expect(stats.technical).toMatchObject({ videoProcessingFailures: 0, videoFailureRate: null });
  });

  it("origine des inscriptions (§14, A14) : plateforme et source du lien ; source non conforme ignorée", async () => {
    const app = apps[0];
    if (!app) throw new Error("application absente");
    const server = app.getHttpServer();
    const register = (identifier: string, source: string) =>
      request(server)
        .post("/v1/auth/register")
        .set(APP)
        .send({
          role: "CANDIDATE",
          identifier,
          password: PASSWORD,
          consents: { terms: true, privacy: true, dataProcessing: true },
          source,
        })
        .expect(202);
    await register("origine.salon@example.com", " Salon-Casablanca ");
    await register("origine.lien@example.com", "https://exemple.test/?x=1");
    const { rows } = await sql().query<{
      email: string;
      signup_platform: string;
      signup_source: string | null;
    }>(
      "SELECT email, signup_platform, signup_source FROM users WHERE email LIKE 'origine.%' ORDER BY email",
    );
    expect(rows).toEqual([
      { email: "origine.lien@example.com", signup_platform: "ios", signup_source: null },
      {
        email: "origine.salon@example.com",
        signup_platform: "ios",
        signup_source: "salon-casablanca",
      },
    ]);
    await request(server)
      .post("/v1/auth/verify")
      .send({
        identifier: "origine.salon@example.com",
        code: sender.sent.findLast((m) => m.to === "origine.salon@example.com")?.code,
      })
      .expect(200);

    const stats = (
      await request(server)
        .get("/v1/admin/stats")
        .set("Authorization", `Bearer ${adminToken}`)
        .expect(200)
    ).body;
    expect(stats.accounts.originLast30Days.byPlatform.ios).toBeGreaterThanOrEqual(2);
    expect(stats.accounts.originLast30Days.bySource).toEqual([
      { source: "salon-casablanca", registrations: 1, verified: 1 },
    ]);
  });

  it("délais et disponibilité (§12.2, §14) : par opération, sans adresse ni identifiant", async () => {
    const app = apps[0];
    if (!app) throw new Error("application absente");
    const server = app.getHttpServer();
    for (let i = 0; i < 3; i += 1) {
      await request(server)
        .get("/v1/auth/me")
        .set("Authorization", `Bearer ${candidateToken}`)
        .expect(200);
    }
    await request(server).get("/health").expect(200);
    for (const each of apps) await each.get(RequestMetricsStore).flush();

    const { rows } = await sql().query<{ operation: string; kind: string; requests: number }>(
      "SELECT operation, kind, requests, histogram FROM api_request_metrics",
    );
    const me = rows.filter((r) => r.operation === "AuthController.me");
    expect(me.reduce((sum, r) => sum + r.requests, 0)).toBe(3);
    expect(me.every((r) => r.kind === "standard")).toBe(true);
    expect(rows.some((r) => r.operation.startsWith("HealthController."))).toBe(false);
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(candidateId);
    expect(stored).not.toContain("/v1/");
    const heartbeats = await sql().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM api_heartbeats",
    );
    expect(heartbeats.rows[0]?.n).toBeGreaterThanOrEqual(1);

    const stats = (
      await request(server)
        .get("/v1/admin/stats")
        .set("Authorization", `Bearer ${adminToken}`)
        .expect(200)
    ).body;
    expect(stats.technical.responseTimes.requestsLast7Days).toBeGreaterThanOrEqual(3);
    expect(stats.technical.responseTimes.medianMs).toBeGreaterThan(0);
    expect(stats.technical.responseTimes.serverErrorRate).toBe(0);
    expect(stats.technical.availability.last7Days).toBeGreaterThan(0);
    expect(stats.technical.availability.last7Days).toBeLessThanOrEqual(1);
    expect(stats.technical.availability.observedSince).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("effacement du compte : ses événements analytiques sont supprimés", async () => {
    const app = apps[0];
    if (!app) throw new Error("application absente");
    const hash = await pseudonym(candidateId);
    const requestId = (
      await request(app.getHttpServer())
        .post("/v1/account/deletion-request")
        .set("Authorization", `Bearer ${candidateToken}`)
        .send({ password: PASSWORD })
        .expect(202)
    ).body.request.id as string;
    await request(app.getHttpServer())
      .post(`/v1/admin/data-requests/${requestId}/erase`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ confirmRequestId: requestId })
      .expect(200);
    const { rowCount } = await sql().query("SELECT 1 FROM analytics_events WHERE actor_hash = $1", [
      hash,
    ]);
    expect(rowCount).toBe(0);
  });
});
