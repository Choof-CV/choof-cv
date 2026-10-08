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
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Administration et modération (Lot 3.K) : API + PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES.
// Comptes, entreprises, profils, référentiels et fichiers : données de TEST uniquement (TEST_*, example.com).

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

interface Account {
  token: string;
  userId: string;
  identifier: string;
}
type Candidate = "alice" | "bob" | "carol";
type Recruiter = "recruiterA" | "recruiterB";
type Staff = "admin" | "moderator";
type Name = Candidate | Recruiter | Staff;
type Method = "get" | "post" | "put" | "delete";
type Body = Record<string, unknown>;
type Json = Record<string, unknown>;
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const PASSWORD = "mot-de-passe-test";

describe("administration et modération (API + PostgreSQL + S3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const video = {} as Record<Candidate, string>;
  const jobs: Record<string, string> = {};
  const companies = {} as Record<Recruiter, string>;
  let application = "";
  let conversation = "";

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const as = (who: Name, method: Method, path: string) =>
    request(server())[method](`/v1/${path}`).set("Authorization", `Bearer ${accounts[who].token}`);
  const call = async (
    who: Name,
    method: Method,
    path: string,
    status: number,
    body?: Body,
  ): Promise<Json> => {
    const test = as(who, method, path);
    const response = await (body === undefined ? test : test.send(body)).expect(status);
    return response.body as Json;
  };
  const errors = (body: Json) => body["errors"];
  const login = async (identifier: string) =>
    request(server()).post("/v1/auth/login").send({ identifier, password: PASSWORD });
  const relog = async (who: Name) => {
    const response = await login(accounts[who].identifier);
    expect(response.status).toBe(200);
    accounts[who].token = response.body.session.token as string;
  };

  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER"): Promise<Account> => {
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
      identifier,
    };
  };
  /** Compte d'administration : créé directement en base, comme le fait `db/staff.ts` (jamais par l'API). */
  const staff = async (who: Staff, role: "ADMIN" | "MODERATOR"): Promise<Account> => {
    const identifier = `${who}.admin@example.com`;
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at) VALUES ($1, $2, $3, 'ACTIVE', now())
       RETURNING id`,
      [role, identifier, await hashPassword(PASSWORD)],
    );
    const response = await login(identifier);
    expect(response.status).toBe(200);
    return { token: response.body.session.token as string, userId: rows[0]?.id ?? "", identifier };
  };
  const insert = async (table: string, values: Record<string, unknown>) => {
    const columns = Object.keys(values);
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    ref[String(values["code"])] = rows[0]?.id ?? "";
  };
  const candidate = async (who: Candidate) => {
    await as(who, "put", "candidate/profile")
      .send({
        firstName: who,
        lastName: "Test",
        headline: `Titre ${who}`,
        cityId: ref["TEST_C1"],
        visibility: "VISIBLE",
      })
      .expect(200);
    const created = await as(who, "post", "candidate/video-cvs")
      .attach("video", mp4(), { filename: "video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "miniature.jpg", contentType: "image/jpeg" })
      .expect(201);
    video[who] = created.body.videoCv.id as string;
    await app?.get(CandidateVideoService).processPending(0);
    await as(who, "put", `candidate/video-cvs/${video[who]}/metadata`)
      .send({ title: `Vidéo ${who}`, occupationId: ref["TEST_DEV"], skillIds: [ref["TEST_S1"]] })
      .expect(200);
    await as(who, "post", `candidate/video-cvs/${video[who]}/publish`).expect(200);
  };
  const job = async (key: string, who: Recruiter) => {
    const created = await as(who, "post", "recruiter/jobs")
      .send({
        title: `Offre ${key}`,
        description: "Description.",
        occupationId: ref["TEST_DEV"],
        cityId: ref["TEST_C1"],
        contractTypeId: ref["TEST_CDI"],
      })
      .expect(201);
    jobs[key] = created.body.job.id as string;
    await as(who, "post", `recruiter/jobs/${jobs[key]}/publish`).expect(200);
  };
  const feed = async (who: Recruiter) =>
    ((await call(who, "get", "recruiter/candidates", 200))["items"] as { id: string }[]).map(
      (item) => item.id,
    );
  const notifications = async (who: Name) =>
    (await call(who, "get", "notifications", 200))["items"] as {
      type: string;
      status: string | null;
    }[];

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    db = await connect(postgres);
    // Synthetic fixture limit only; no default business/production limit is selected.
    await db.query("UPDATE recruiter_settings SET unverified_max_open_offers = 100 WHERE id");
    const storage = new ObservedStorage(new S3MediaStorage(s3.config));
    app = await createTestApp({
      config: testConfig({
        database: {
          host: postgres.getHost(),
          port: postgres.getPort(),
          database: postgres.getDatabase(),
          user: postgres.getUsername(),
          password: postgres.getPassword(),
        },
        media: s3.config,
      }),
      overrides: [
        { token: VERIFICATION_SENDER, value: sender },
        { token: MEDIA_STORAGE, value: storage },
        { token: VIDEO_PROCESSOR, value: new VerificationVideoProcessor(storage) },
      ],
    });
    for (const who of ["alice", "bob", "carol"] as const) {
      accounts[who] = await signUp(`${who}.admin-it@example.com`, "CANDIDATE");
    }
    for (const who of ["recruiterA", "recruiterB"] as const) {
      accounts[who] = await signUp(`${who.toLowerCase()}.admin-it@example.com`, "RECRUITER");
    }
    accounts.admin = await staff("admin", "ADMIN");
    accounts.moderator = await staff("moderator", "MODERATOR");

    await insert("regions", { code: "TEST_R1", label_fr: "Région 1", label_ar: "جهة" });
    await insert("cities", {
      code: "TEST_C1",
      label_fr: "Ville 1",
      label_ar: "مدينة",
      region_id: ref["TEST_R1"],
      latitude: 0,
      longitude: 0,
    });
    await insert("sectors", { code: "TEST_SECTOR", label_fr: "Secteur test", label_ar: "قطاع" });
    await insert("contract_types", { code: "TEST_CDI", label_fr: "CDI test", label_ar: "عقد" });
    await insert("occupations", {
      code: "TEST_FAM",
      label_fr: "Famille test",
      label_ar: "عائلة",
      kind: "FAMILY",
    });
    await insert("occupations", {
      code: "TEST_DEV",
      label_fr: "Développement web",
      label_ar: "مهنة",
      kind: "OCCUPATION",
      parent_id: ref["TEST_FAM"],
      parent_kind: "FAMILY",
    });
    await insert("skills", {
      code: "TEST_S1",
      label_fr: "JavaScript",
      label_ar: "مهارة",
      status: "APPROVED",
    });
    for (const [who, name] of [
      ["recruiterA", "Entreprise A"],
      ["recruiterB", "Entreprise B"],
    ] as const) {
      const created = await as(who, "post", "recruiter/company")
        .send({
          name,
          sectorId: ref["TEST_SECTOR"],
          cityId: ref["TEST_C1"],
          description: "Présentation.",
          representative: {
            firstName: "Rita",
            lastName: "Recrute",
            jobTitle: "RH",
            professionalEmail: `${who.toLowerCase()}.pro@example.com`,
            professionalPhone: "0612345678",
          },
        })
        .expect(201);
      companies[who] = created.body.company.id as string;
    }
    for (const who of ["alice", "bob", "carol"] as const) await candidate(who);
    await job("a1", "recruiterA");
    await job("a2", "recruiterA");
    await job("b1", "recruiterB");
    await sql().query("UPDATE recruiter_settings SET daily_invitation_limit = NULL");
    await sql().query(
      "UPDATE messaging_settings SET max_messages_per_minute = NULL, max_unanswered_messages = NULL, max_new_conversations_per_day = NULL, max_reports_per_day = NULL",
    );
    application = (
      (
        await call("alice", "post", "candidate/applications", 201, {
          jobOfferId: jobs["a1"],
          videoCvId: video.alice,
        })
      )["application"] as { id: string }
    ).id;
    conversation = (
      (await call("alice", "post", "candidate/conversations", 200, { applicationId: application }))[
        "conversation"
      ] as { id: string }
    ).id;
    await call("recruiterA", "post", `recruiter/conversations/${conversation}/messages`, 201, {
      body: "Message test.",
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("permissions (côté API)", () => {
    const adminOnly: [Method, string, Body?][] = [
      ["get", "admin/users"],
      ["get", `admin/users/${UNKNOWN}`],
      ["post", `admin/users/${UNKNOWN}/suspend`, { reason: "Motif." }],
      ["post", `admin/users/${UNKNOWN}/reactivate`, {}],
      ["get", "admin/companies"],
      ["get", `admin/companies/${UNKNOWN}`],
      ["post", `admin/companies/${UNKNOWN}/verify`, {}],
      ["post", `admin/companies/${UNKNOWN}/reject`, { reason: "Motif." }],
      ["post", `admin/companies/${UNKNOWN}/restrict`, { reason: "Motif." }],
    ];
    const staffRoutes: [Method, string, Body?][] = [
      ["get", "admin/reports"],
      ["get", `admin/reports/${UNKNOWN}`],
      ["post", `admin/reports/${UNKNOWN}/review`],
      ["post", `admin/reports/${UNKNOWN}/resolve`, { decision: "NO_ACTION", reason: "Motif." }],
      ["post", `admin/reports/${UNKNOWN}/dismiss`, { reason: "Motif." }],
      ["get", "admin/video-cvs"],
      ["get", `admin/video-cvs/${UNKNOWN}`],
      ["post", `admin/video-cvs/${UNKNOWN}/approve`, {}],
      ["post", `admin/video-cvs/${UNKNOWN}/refuse`, { reason: "Motif." }],
    ];

    it("401 sans session ; 403 pour un candidat ou un recruteur, sur toutes les routes", async () => {
      for (const [method, path, body] of [...adminOnly, ...staffRoutes]) {
        await request(server())[method](`/v1/${path}`).send(body).expect(401);
        await as("alice", method, path).send(body).expect(403);
        await as("recruiterA", method, path).send(body).expect(403);
      }
    });

    it("modérateur : signalements et vidéos seulement ; comptes et entreprises : 403", async () => {
      for (const [method, path, body] of adminOnly) {
        await as("moderator", method, path).send(body).expect(403);
      }
      await call("moderator", "get", "admin/reports", 200);
      await call("moderator", "get", "admin/video-cvs", 200);
      await call("moderator", "get", `admin/reports/${UNKNOWN}`, 404);
    });

    it("inscription publique : jamais un rôle d'administration (400)", async () => {
      for (const role of ["ADMIN", "MODERATOR"]) {
        await request(server())
          .post("/v1/auth/register")
          .send({
            role,
            identifier: `pirate.${role.toLowerCase()}@example.com`,
            password: PASSWORD,
            consents: { terms: true, privacy: true, dataProcessing: true },
          })
          .expect(400);
      }
      const me = await call("admin", "get", "auth/me", 200);
      expect((me["user"] as { role: string }).role).toBe("ADMIN");
    });
  });

  describe("comptes (§10 Utilisateurs)", () => {
    it("recherche, filtres, dossier administratif", async () => {
      const found = (await call("admin", "get", "admin/users?q=alice.admin-it", 200))[
        "items"
      ] as Json[];
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ role: "CANDIDATE", status: "ACTIVE", name: "alice Test" });
      const recruiters = (await call("admin", "get", "admin/users?role=RECRUITER", 200))[
        "items"
      ] as Json[];
      expect(recruiters.every((user) => user["role"] === "RECRUITER")).toBe(true);
      expect(
        recruiters.map((user) => (user["company"] as { name: string } | null)?.name),
      ).toContain("Entreprise A");
      const detail = (await call("admin", "get", `admin/users/${accounts.alice.userId}`, 200))[
        "user"
      ] as Json;
      expect(detail["activity"]).toMatchObject({ applications: 1, videoCvs: 1 });
      await call("admin", "get", "admin/users?q=%", 400);
    });

    it("suspension : motif obligatoire ; session coupée, connexion refusée, absente du fil, réinscription refusée", async () => {
      await call("admin", "post", `admin/users/${accounts.carol.userId}/suspend`, 400, {});
      expect(await feed("recruiterA")).toContain(video.carol);
      const suspended = (
        await call("admin", "post", `admin/users/${accounts.carol.userId}/suspend`, 200, {
          reason: "Usurpation d'identité.",
        })
      )["user"] as Json;
      expect(suspended).toMatchObject({
        status: "SUSPENDED",
        suspensionReason: "Usurpation d'identité.",
      });
      await as("carol", "get", "auth/me").expect(401);
      const refused = await login(accounts.carol.identifier);
      expect(refused.status).toBe(403);
      expect(refused.body.code).toBe("ACCOUNT_SUSPENDED");
      // Mauvais mot de passe : toujours 401, sans révéler la suspension.
      const wrong = await request(server())
        .post("/v1/auth/login")
        .send({ identifier: accounts.carol.identifier, password: "mauvais-mot-de-passe" });
      expect(wrong.status).toBe(401);
      expect(await feed("recruiterA")).not.toContain(video.carol);
      await request(server())
        .post("/v1/auth/register")
        .send({
          role: "CANDIDATE",
          identifier: accounts.carol.identifier,
          password: "autre-mot-de-passe",
          consents: { terms: true, privacy: true, dataProcessing: true },
        })
        .expect(409);
      await call("admin", "post", `admin/users/${accounts.carol.userId}/suspend`, 409, {
        reason: "Encore.",
      });
    });

    it("réactivation, historique ; soi-même et compte administrateur : refusés ; inconnu : 404", async () => {
      await call("admin", "post", `admin/users/${accounts.carol.userId}/reactivate`, 200, {});
      await relog("carol");
      expect(await feed("recruiterA")).toContain(video.carol);
      const history = (
        (await call("admin", "get", `admin/users/${accounts.carol.userId}`, 200))["user"] as Json
      )["history"] as { decision: string; reason: string | null; moderatorRole: string }[];
      expect(history.map((entry) => entry.decision)).toEqual(["REINSTATE", "SUSPEND"]);
      expect(history[1]).toMatchObject({
        reason: "Usurpation d'identité.",
        moderatorRole: "ADMIN",
      });
      expect(
        errors(
          await call("admin", "post", `admin/users/${accounts.admin.userId}/suspend`, 409, {
            reason: "x",
          }),
        ),
      ).toEqual([{ path: "id", code: "self" }]);
      await call("admin", "post", `admin/users/${UNKNOWN}/suspend`, 404, { reason: "x" });
      await call("admin", "post", `admin/users/${accounts.alice.userId}/reactivate`, 409, {});
    });
  });

  describe("entreprises (§7.1, §10) : décision et effet réel côté API", () => {
    it("à vérifier ; refus et restriction : motif obligatoire", async () => {
      const pending = (
        await call("admin", "get", "admin/companies?verificationStatus=PENDING", 200)
      )["items"] as Json[];
      expect(pending.map((company) => company["name"]).sort()).toEqual([
        "Entreprise A",
        "Entreprise B",
      ]);
      const dossier = (await call("admin", "get", `admin/companies/${companies.recruiterA}`, 200))[
        "company"
      ] as Json;
      expect(dossier).toMatchObject({
        verificationStatus: "PENDING",
        offers: { published: 2, total: 2 },
        representative: {
          professionalEmail: "recruitera.pro@example.com",
          accountStatus: "ACTIVE",
        },
      });
      await call("admin", "post", `admin/companies/${companies.recruiterA}/reject`, 400, {});
      await call("admin", "post", `admin/companies/${companies.recruiterA}/restrict`, 400, {
        reason: "   ",
      });
    });

    it("restreinte : offres en pause, actions sortantes refusées (403), lecture conservée ; motif communiqué", async () => {
      const restricted = (
        await call("admin", "post", `admin/companies/${companies.recruiterA}/restrict`, 200, {
          reason: "Offres trompeuses signalées.",
        })
      )["company"] as Json;
      expect(restricted).toMatchObject({
        verificationStatus: "RESTRICTED",
        offers: { published: 0, total: 2 },
      });
      const own = (await call("recruiterA", "get", "recruiter/company", 200))["company"] as Json;
      expect(own).toMatchObject({
        verificationStatus: "RESTRICTED",
        verificationReason: "Offres trompeuses signalées.",
      });
      expect(
        (await notifications("recruiterA")).find((n) => n.type === "COMPANY_VERIFICATION")?.status,
      ).toBe("RESTRICTED");

      const blocked = [
        await call("recruiterA", "post", `recruiter/jobs/${jobs["a1"]}/resume`, 403),
        await call("recruiterA", "get", "recruiter/candidates", 403),
        await call("recruiterA", "post", "recruiter/invitations", 403, {
          videoCvId: video.bob,
          jobOfferId: jobs["a2"],
        }),
        await call("recruiterA", "post", "recruiter/conversations", 403, {
          applicationId: application,
        }),
        await call("recruiterA", "post", `recruiter/conversations/${conversation}/messages`, 403, {
          body: "Bonjour.",
        }),
      ];
      for (const body of blocked)
        expect(errors(body)).toEqual([{ path: "company", code: "restricted" }]);
      // Lecture conservée : candidatures reçues, conversation existante.
      await call("recruiterA", "get", `recruiter/applications/${application}`, 200);
      await call("recruiterA", "get", `recruiter/conversations/${conversation}/messages`, 200);
      // Offres en pause : absentes du fil des candidats.
      const offers = (await call("alice", "get", "candidate/jobs", 200))["items"] as {
        id: string;
      }[];
      expect(offers.map((offer) => offer.id)).not.toContain(jobs["a2"]);
      // L'autre entreprise n'est pas concernée.
      await call("recruiterB", "get", "recruiter/candidates", 200);
    });

    it("vérifiée : actions de nouveau permises, plafond levé ; historique des décisions", async () => {
      await call("admin", "post", `admin/companies/${companies.recruiterA}/verify`, 200, {});
      await call("recruiterA", "post", `recruiter/jobs/${jobs["a1"]}/resume`, 200);
      await call("recruiterA", "get", "recruiter/candidates", 200);
      const own = (await call("recruiterA", "get", "recruiter/company", 200))["company"] as Json;
      expect(own).toMatchObject({ verificationStatus: "VERIFIED", verificationReason: null });
      expect(
        (own["publication"] as { unverifiedMaxOpenOffers: unknown }).unverifiedMaxOpenOffers,
      ).toBeNull();
      await call("admin", "post", `admin/companies/${companies.recruiterB}/reject`, 200, {
        reason: "Dossier incomplet.",
      });
      const history = (
        (await call("admin", "get", `admin/companies/${companies.recruiterA}`, 200))[
          "company"
        ] as Json
      )["history"] as { decision: string }[];
      expect(history.map((entry) => entry.decision)).toEqual(["VERIFY", "RESTRICT"]);
      await call("admin", "post", `admin/companies/${UNKNOWN}/verify`, 404, {});
    });
  });

  describe("signalements (§10) : preuve, urgence, traitement, notification", () => {
    let reportId = "";

    it("signalement de la messagerie visible : urgence déduite, preuve figée, personnes concernées", async () => {
      const messages = (
        await call("alice", "get", `candidate/conversations/${conversation}/messages`, 200)
      )["items"] as { id: string; mine: boolean; kind: string }[];
      const theirs = messages.find((message) => !message.mine && message.kind === "TEXT");
      reportId = (
        (
          await call("alice", "post", "candidate/reports", 201, {
            targetType: "MESSAGE",
            targetId: theirs?.id,
            category: "HARASSMENT",
            description: "Message déplacé.",
          })
        )["report"] as { id: string }
      ).id;
      const open = (await call("moderator", "get", "admin/reports?urgency=HIGH", 200))[
        "items"
      ] as Json[];
      expect(open.map((report) => report["id"])).toContain(reportId);
      const detail = (await call("moderator", "get", `admin/reports/${reportId}`, 200))[
        "report"
      ] as Json;
      expect(detail).toMatchObject({
        category: "HARASSMENT",
        urgency: "HIGH",
        status: "OPEN",
        reporter: { id: accounts.alice.userId, role: "CANDIDATE" },
        concerned: { candidateUserId: accounts.alice.userId, companyId: companies.recruiterA },
      });
      expect(((detail["evidence"] as Json)["message"] as { body: string }).body).toBe(
        "Message test.",
      );
    });

    it("prise en charge, résolution avec décision et motif ; auteur notifié ; déjà traité : 409", async () => {
      expect(
        (
          (await call("moderator", "post", `admin/reports/${reportId}/review`, 200))[
            "report"
          ] as Json
        )["status"],
      ).toBe("IN_REVIEW");
      await call("moderator", "post", `admin/reports/${reportId}/resolve`, 400, {
        decision: "BANNED",
        reason: "x",
      });
      const resolved = (
        await call("moderator", "post", `admin/reports/${reportId}/resolve`, 200, {
          decision: "ACTION_TAKEN",
          reason: "Avertissement envoyé à l'entreprise.",
        })
      )["report"] as Json;
      expect(resolved).toMatchObject({ status: "RESOLVED", decision: "ACTION_TAKEN" });
      expect(
        (resolved["history"] as { decision: string }[]).map((entry) => entry.decision),
      ).toEqual(["RESOLVE", "REVIEW"]);
      expect((await notifications("alice")).find((n) => n.type === "REPORT_HANDLED")?.status).toBe(
        "RESOLVED",
      );
      expect(
        errors(
          await call("admin", "post", `admin/reports/${reportId}/dismiss`, 409, { reason: "x" }),
        ),
      ).toEqual([{ path: "status", code: "already_handled" }]);
      const closed = (await call("moderator", "get", "admin/reports?state=closed", 200))[
        "items"
      ] as Json[];
      expect(closed.map((report) => report["id"])).toContain(reportId);
    });
  });

  describe("modération des CV vidéo (après publication, A7)", () => {
    it("file : nouvelles publications ; validation : sort de la file ; signalée : y revient", async () => {
      const queue = (
        (await call("moderator", "get", "admin/video-cvs", 200))["items"] as Json[]
      ).map((v) => v["id"]);
      expect(queue).toEqual(expect.arrayContaining([video.alice, video.bob, video.carol]));
      await call("moderator", "post", `admin/video-cvs/${video.alice}/approve`, 200, {});
      const after = (
        (await call("moderator", "get", "admin/video-cvs", 200))["items"] as Json[]
      ).map((v) => v["id"]);
      expect(after).not.toContain(video.alice);
      await call("recruiterB", "post", "recruiter/reports", 201, {
        targetType: "VIDEO_CV",
        targetId: video.alice,
        category: "INAPPROPRIATE",
      });
      const reported = (
        (await call("moderator", "get", "admin/video-cvs", 200))["items"] as Json[]
      ).find((v) => v["id"] === video.alice);
      expect(reported).toMatchObject({ pendingReview: true, openReports: 1 });
      // Lecture de la vidéo par la modération : entière et par plage.
      await as("moderator", "get", `admin/video-cvs/${video.alice}/video`).expect(200);
      await as("moderator", "get", `admin/video-cvs/${video.alice}/video`)
        .set("Range", "bytes=0-9")
        .expect(206);
      await as("moderator", "get", `admin/video-cvs/${video.alice}/thumbnail`).expect(200);
    });

    it("refus : motif obligatoire ; retirée du fil, jamais supprimée ; motif visible du candidat ; notifié", async () => {
      await call("moderator", "post", `admin/video-cvs/${video.bob}/refuse`, 400, {});
      const refused = (
        await call("moderator", "post", `admin/video-cvs/${video.bob}/refuse`, 200, {
          reason: "Coordonnées personnelles affichées dans la vidéo.",
        })
      )["videoCv"] as Json;
      expect(refused).toMatchObject({
        status: "REFUSED",
        refusalReason: "MODERATION",
        moderationReason: "Coordonnées personnelles affichées dans la vidéo.",
        publishedAt: null,
      });
      // Entreprise B refusée plus haut : le contrôle du fil se fait avec l'entreprise A, vérifiée.
      expect(await feed("recruiterA")).not.toContain(video.bob);
      await call("recruiterA", "get", `recruiter/candidates/${video.bob}`, 404);
      const own = (await call("bob", "get", `candidate/video-cvs/${video.bob}`, 200))[
        "videoCv"
      ] as Json;
      expect(own).toMatchObject({ status: "REFUSED", refusalReason: "MODERATION" });
      expect(own["moderationReason"]).toBe("Coordonnées personnelles affichées dans la vidéo.");
      expect((await notifications("bob")).some((n) => n.type === "VIDEO_CV_MODERATION")).toBe(true);
      const { rowCount } = await sql().query("SELECT 1 FROM video_cvs WHERE id = $1", [video.bob]);
      expect(rowCount).toBe(1);
      await call("moderator", "post", `admin/video-cvs/${video.bob}/approve`, 409, {});
      const history = (
        (await call("admin", "get", `admin/video-cvs/${video.bob}`, 200))["videoCv"] as Json
      )["history"] as { decision: string; moderatorRole: string }[];
      expect(history).toEqual([
        expect.objectContaining({ decision: "REMOVE", moderatorRole: "MODERATOR" }),
      ]);
    });
  });

  describe("journal des décisions", () => {
    it("en ajout seulement : ni modification ni suppression ; motif obligatoire des décisions qui pénalisent", async () => {
      const { rows } = await sql().query<{ id: string }>(
        "SELECT id FROM moderation_decisions LIMIT 1",
      );
      await expectViolation(
        sql().query("UPDATE moderation_decisions SET reason = 'modifié' WHERE id = $1", [
          rows[0]?.id,
        ]),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query("DELETE FROM moderation_decisions WHERE id = $1", [rows[0]?.id]),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query(
          "INSERT INTO moderation_decisions (object_type, object_id, decision, moderator_role) VALUES ('USER', $1, 'SUSPEND', 'ADMIN')",
          [UNKNOWN],
        ),
        SQLSTATE.check,
        "moderation_decisions_reason_required_check",
      );
    });
  });
});
