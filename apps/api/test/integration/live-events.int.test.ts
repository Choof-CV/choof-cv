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
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { LIVE_PROVIDER, LiveKitProvider } from "../../src/speed-meetings/live-provider.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Directs (CDC §9.3 : événements emploi des entreprises, pitchs des candidats ; D-064) avec PostgreSQL 18.6
// JETABLE. Clés LiveKit de TEST : aucun serveur contacté (jetons produits, exclusions enregistrées par un faux
// client HTTP). Comptes et textes de TEST uniquement.

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

type Json = Record<string, unknown>;
type Method = "get" | "post" | "put";
const PASSWORD = "mot-de-passe-test";
type Who = "alice" | "bob" | "recruiterA" | "recruiterB" | "admin";

const claims = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as {
    sub: string;
    video: { room: string; canPublish: boolean; canSubscribe: boolean; roomAdmin?: boolean };
  };

describe("directs : événements emploi et pitchs (§9.3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let db: pg.Client | undefined;
  let app: NestExpressApplication | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Who, { token: string; userId: string }>;
  const removed: { room: string; identity: string }[] = [];
  const live = new LiveKitProvider(
    {
      url: "wss://live.example.test",
      apiKey: "APItest",
      apiSecret: "secret-de-test-livekit-0123456789abcdef",
    },
    Date.now,
    (async (_url: string | URL | Request, init?: RequestInit) => {
      removed.push(JSON.parse(String(init?.body)) as { room: string; identity: string });
      return new Response("{}", { status: 200 });
    }) as typeof fetch,
  );
  let event = "";
  let pitch = "";

  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const call = async (who: Who, method: Method, path: string, status: number, body?: Json) => {
    const agent = request(server());
    const test = agent[method](`/v1/${path}`).set("Authorization", `Bearer ${accounts[who].token}`);
    const response = await (body === undefined ? test : test.send(body)).expect(status);
    return response.body as Json;
  };
  const errors = (body: Json) => body["errors"];
  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER") => {
    await request(server())
      .post("/v1/auth/register")
      .send({
        role,
        identifier,
        password: PASSWORD,
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    const code = sender.sent.findLast((m) => m.to === identifier)?.code ?? "";
    const verified = await request(server())
      .post("/v1/auth/verify")
      .send({ identifier, code })
      .expect(200);
    return {
      token: verified.body.session.token as string,
      userId: verified.body.user.id as string,
    };
  };
  const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

  beforeAll(async () => {
    postgres = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    db = await connect(postgres);
    app = await createTestApp({
      config: testConfig({
        database: connectionConfig(postgres) as ReturnType<typeof testConfig>["database"],
      }),
      overrides: [
        { token: VERIFICATION_SENDER, value: sender },
        { token: LIVE_PROVIDER, value: live },
      ],
    });
    for (const who of ["alice", "bob"] as const) {
      accounts[who] = await signUp(`${who}.live@example.com`, "CANDIDATE");
    }
    for (const who of ["recruiterA", "recruiterB"] as const) {
      accounts[who] = await signUp(`${who.toLowerCase()}.live@example.com`, "RECRUITER");
    }
    const admin = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ('ADMIN', 'admin.live@example.com', $1, 'ACTIVE', now()) RETURNING id`,
      [await hashPassword(PASSWORD)],
    );
    const login = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: "admin.live@example.com", password: PASSWORD })
      .expect(200);
    accounts.admin = { token: login.body.session.token as string, userId: admin.rows[0]?.id ?? "" };

    const id = async (query: string, values: unknown[]) =>
      (await sql().query<{ id: string }>(query, values)).rows[0]?.id ?? "";
    const region = await id(
      "INSERT INTO regions (code, label_fr, label_ar) VALUES ('LIVE_R', 'Région', 'جهة') RETURNING id",
      [],
    );
    const city = await id(
      `INSERT INTO cities (code, label_fr, label_ar, region_id, latitude, longitude)
       VALUES ('LIVE_CASA', 'Casablanca', 'مدينة', $1, 33.57, -7.59) RETURNING id`,
      [region],
    );
    const sector = await id(
      "INSERT INTO sectors (code, label_fr, label_ar) VALUES ('LIVE_SECTOR', 'Secteur', 'قطاع') RETURNING id",
      [],
    );
    for (const who of ["alice", "bob"] as const) {
      await call(who, "put", "candidate/profile", 200, {
        firstName: who === "alice" ? "Alice" : "Bob",
        lastName: "Test",
        cityId: city,
        availability: "IMMEDIATE",
        visibility: "VISIBLE",
        headline: "Développeuse web",
      });
    }
    const companies = {} as Record<"recruiterA" | "recruiterB", string>;
    for (const who of ["recruiterA", "recruiterB"] as const) {
      const created = await call(who, "post", "recruiter/company", 201, {
        name: `Entreprise ${who}`,
        sectorId: sector,
        cityId: city,
        description: "Présentation.",
        representative: {
          firstName: "Rita",
          lastName: "Recrute",
          jobTitle: "RH",
          professionalEmail: `${who.toLowerCase()}.pro@example.com`,
          professionalPhone: "0612345678",
        },
      });
      companies[who] = (created["company"] as { id: string }).id;
    }
    // A vérifiée ; B non vérifiée.
    await call("admin", "post", `admin/companies/${companies.recruiterA}/verify`, 200, {});
  }, 240_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await postgres?.stop();
  });

  it("événement emploi : réservé aux entreprises vérifiées ; date contrôlée", async () => {
    const body = {
      title: "Journée de recrutement",
      description: "Postes ouverts",
      scheduledAt: inMinutes(5),
    };
    expect(errors(await call("recruiterB", "post", "recruiter/live-events", 403, body))).toEqual([
      { path: "company", code: "not_verified" },
    ]);
    expect(
      errors(
        await call("recruiterA", "post", "recruiter/live-events", 400, {
          ...body,
          scheduledAt: inMinutes(-60),
        }),
      ),
    ).toEqual([{ path: "scheduledAt", code: "past" }]);
    const created = (await call("recruiterA", "post", "recruiter/live-events", 201, body))[
      "liveEvent"
    ] as Json;
    expect(created).toMatchObject({
      kind: "EVENT",
      status: "SCHEDULED",
      isHost: true,
      host: { name: "Entreprise recruiterA" },
    });
    event = created["id"] as string;
    const feed = (await call("alice", "get", "candidate/live-events", 200))["items"] as Json[];
    expect(feed.map((e) => e["id"])).toContain(event);
    // Une entreprise ne voit pas les événements des autres entreprises comme public.
    await call("recruiterB", "get", `recruiter/live/${event}`, 404);
  });

  it("démarrage : salle du présentateur (publie) et du public (reçoit seulement)", async () => {
    expect(errors(await call("alice", "get", `candidate/live/${event}/room`, 409))).toEqual([
      { path: "status", code: "not_live" },
    ]);
    await call("alice", "post", `candidate/live/${event}/start`, 403);
    expect(
      (
        (await call("recruiterA", "post", `recruiter/live/${event}/start`, 200))[
          "liveEvent"
        ] as Json
      )["status"],
    ).toBe("LIVE");
    const host = (await call("recruiterA", "get", `recruiter/live/${event}/room`, 200))["live"] as {
      room: { id: string; token: string; url: string };
    };
    const viewer = (await call("alice", "get", `candidate/live/${event}/room`, 200))[
      "live"
    ] as typeof host;
    expect(host.room.id).toBe(`le_${event}`);
    expect(claims(host.room.token)).toMatchObject({
      sub: `host_${accounts.recruiterA.userId}`,
      video: { room: `le_${event}`, canPublish: true, canSubscribe: true },
    });
    expect(claims(viewer.room.token)).toMatchObject({
      sub: `viewer_${accounts.alice.userId}`,
      video: { canPublish: false, canSubscribe: true },
    });
    expect(claims(viewer.room.token).video.roomAdmin).toBeUndefined();
  });

  it("chat : questions, limite de débit, masquage et exclusion par le présentateur", async () => {
    await call("alice", "post", `candidate/live/${event}/messages`, 201, {
      body: "Quels postes ?",
    });
    await call("alice", "post", `candidate/live/${event}/messages`, 429, { body: "Encore" });
    await call("bob", "post", `candidate/live/${event}/messages`, 201, { body: "Message abusif" });
    const hostView = (await call("recruiterA", "get", `recruiter/live/${event}/messages`, 200))[
      "items"
    ] as Json[];
    expect(hostView.map((m) => [m["author"], m["body"]])).toEqual([
      ["Alice T.", "Quels postes ?"],
      ["Bob T.", "Message abusif"],
    ]);
    const bobMessage = hostView[1]?.["id"] as string;
    await call("alice", "post", `candidate/live/${event}/messages/${bobMessage}/hide`, 403);
    await call("recruiterA", "post", `recruiter/live/${event}/messages/${bobMessage}/ban`, 204);
    expect(removed).toContainEqual({
      room: `le_${event}`,
      identity: `viewer_${accounts.bob.userId}`,
    });
    expect(errors(await call("bob", "get", `candidate/live/${event}/room`, 403))).toEqual([
      { path: "liveEvent", code: "banned" },
    ]);
    await call("bob", "post", `candidate/live/${event}/messages`, 403, { body: "Retour" });
    const aliceView = (await call("alice", "get", `candidate/live/${event}/messages`, 200))[
      "items"
    ] as Json[];
    expect(aliceView.map((m) => m["body"])).toEqual(["Quels postes ?"]);
    // Message conservé (preuve) et visible, marqué masqué, par le présentateur.
    const again = (await call("recruiterA", "get", `recruiter/live/${event}/messages`, 200))[
      "items"
    ] as Json[];
    expect(again.find((m) => m["id"] === bobMessage)).toMatchObject({ hidden: true });
  });

  it("pitch : visible des seules entreprises vérifiées, jamais des autres candidats", async () => {
    const created = (
      await call("alice", "post", "candidate/live-pitches", 201, {
        title: "Mon pitch : développeuse web",
        scheduledAt: inMinutes(2),
      })
    )["liveEvent"] as Json;
    expect(created).toMatchObject({
      kind: "PITCH",
      host: { name: "Alice T.", headline: "Développeuse web" },
    });
    pitch = created["id"] as string;
    expect(errors(await call("recruiterB", "get", "recruiter/live-pitches", 403))).toEqual([
      { path: "company", code: "not_verified" },
    ]);
    await call("recruiterB", "get", `recruiter/live/${pitch}`, 404);
    await call("bob", "get", `candidate/live/${pitch}`, 404);
    const feed = (await call("recruiterA", "get", "recruiter/live-pitches", 200))[
      "items"
    ] as Json[];
    expect(feed.map((e) => e["id"])).toContain(pitch);
    await call("alice", "post", `candidate/live/${pitch}/start`, 200);
    const viewer = (await call("recruiterA", "get", `recruiter/live/${pitch}/room`, 200))[
      "live"
    ] as {
      room: { token: string };
    };
    expect(claims(viewer.room.token).video.canPublish).toBe(false);
    await call("alice", "post", `candidate/live/${pitch}/end`, 200);
    await call("recruiterA", "get", `recruiter/live/${pitch}/room`, 409);
  });

  it("signalement (preuve figée) puis retrait par la modération, journalisé", async () => {
    await call("alice", "post", "candidate/reports", 201, {
      targetType: "LIVE_EVENT",
      targetId: event,
      category: "INAPPROPRIATE",
    });
    const report = await sql().query<{ evidence: Json }>(
      "SELECT evidence FROM reports WHERE target_type = 'LIVE_EVENT' AND target_id = $1",
      [event],
    );
    expect(report.rows[0]?.evidence).toMatchObject({ liveEvent: { id: event, kind: "EVENT" } });
    const listed = (await call("admin", "get", "admin/live-events?status=LIVE", 200))[
      "items"
    ] as Json[];
    expect(listed.find((e) => e["id"] === event)).toMatchObject({ openReports: 1, messages: 2 });
    const done = (
      await call("admin", "post", `admin/live-events/${event}/remove`, 200, {
        reason: "Contenu hors emploi",
      })
    )["liveEvent"] as Json;
    expect(done).toMatchObject({ status: "REMOVED", removalReason: "Contenu hors emploi" });
    const decisions = await sql().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM moderation_decisions WHERE object_type = 'LIVE_EVENT' AND object_id = $1",
      [event],
    );
    expect(decisions.rows[0]?.n).toBe(1);
    await call("alice", "get", `candidate/live/${event}`, 404);
    expect(
      ((await call("recruiterA", "get", `recruiter/live/${event}`, 200))["liveEvent"] as Json)[
        "status"
      ],
    ).toBe("REMOVED");
  });
});
