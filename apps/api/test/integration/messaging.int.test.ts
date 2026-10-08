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
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { PushDispatcher } from "../../src/notifications/push-dispatcher.js";
import {
  PUSH_PROVIDER,
  type PushDevice,
  type PushMessage,
  type PushProvider,
} from "../../src/notifications/push-provider.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Messagerie, blocage, signalement, notifications et file push (Lot 3.J) : API + PostgreSQL 18.6 + stockage S3
// (SeaweedFS) JETABLES. Comptes, entreprises, profils, référentiels et fichiers : données de TEST uniquement.

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

/** Fournisseur push de test : enregistre les envois ; peut échouer à la demande. */
class CapturingPush implements PushProvider {
  readonly available = true;
  readonly sent: { device: PushDevice; message: PushMessage }[] = [];
  failing = false;
  send(device: PushDevice, message: PushMessage): Promise<void> {
    if (this.failing) return Promise.reject(new Error("fournisseur indisponible"));
    this.sent.push({ device, message });
    return Promise.resolve();
  }
}

interface Account {
  token: string;
  userId: string;
}
type Candidate = "alice" | "bob" | "carol" | "dave";
type Recruiter = "recruiterA" | "recruiterB" | "rookie";
type Name = Candidate | Recruiter;
type Method = "get" | "post" | "put" | "delete";
type Body = Record<string, unknown>;
type Json = Record<string, unknown>;
interface Conversation {
  id: string;
  canSend: boolean;
  closedReason: string | null;
  blockedByMe: boolean;
  archived: boolean;
  unreadCount: number;
  counterpart: { side: string; name: string | null };
  lastMessage: { kind: string; mine: boolean; excerpt: string | null } | null;
  [key: string]: unknown;
}
interface Message {
  id: string;
  kind: string;
  mine: boolean;
  body: string | null;
  senderSide: string | null;
  system: { event: string; status: string | null; invitationKind: string | null } | null;
  attachment: { filename: string; mimeType: string; sizeBytes: number } | null;
}
interface Notification {
  id: string;
  type: string;
  read: boolean;
  count: number | null;
  status: string | null;
  invitationKind: string | null;
  target: {
    conversationId: string | null;
    applicationId: string | null;
    invitationId: string | null;
  };
  jobTitle: string | null;
  companyName: string | null;
  candidateName: string | null;
}
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const FUTURE = () => new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
const PDF = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n", "latin1");

describe("messagerie, blocage, signalement et notifications (API + PostgreSQL + S3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: ObservedStorage | undefined;
  const sender = new CapturingSender();
  const push = new CapturingPush();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const video = {} as Record<Candidate, string>;
  const jobs: Record<string, string> = {};
  const applications: Record<string, string> = {};
  /** Toutes les réponses JSON reçues : contrôle final « aucune coordonnée, aucun identifiant de compte ». */
  const seen: string[] = [];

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
    seen.push(JSON.stringify(response.body));
    return response.body as Json;
  };
  const space = (who: Name) =>
    who.startsWith("recruiter") || who === "rookie" ? "recruiter" : "candidate";
  const open = async (who: Name, body: Body, status = 200) =>
    call(who, "post", `${space(who)}/conversations`, status, body);
  const conversationOf = (body: Json) => body["conversation"] as Conversation;
  const get = async (who: Name, id: string) =>
    conversationOf(await call(who, "get", `${space(who)}/conversations/${id}`, 200));
  const send = (who: Name, id: string, text: string, status = 201) =>
    call(who, "post", `${space(who)}/conversations/${id}/messages`, status, { body: text });
  const messages = async (who: Name, id: string, query = "") =>
    (await call(who, "get", `${space(who)}/conversations/${id}/messages${query}`, 200)) as {
      items: Message[];
      nextCursor: string | null;
    };
  const notifications = async (who: Name, query = "") =>
    (await call(who, "get", `notifications${query}`, 200))["items"] as Notification[];
  const errors = (body: Json) => body["errors"];
  const settings = (values: Record<string, number | null>) =>
    sql().query(
      `UPDATE messaging_settings SET ${Object.keys(values)
        .map((key, i) => `${key} = $${String(i + 1)}`)
        .join(", ")}`,
      Object.values(values),
    );
  const noLimits = () =>
    settings({
      max_messages_per_minute: null,
      max_unanswered_messages: null,
      max_new_conversations_per_day: null,
      max_reports_per_day: null,
    });

  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER"): Promise<Account> => {
    await request(server())
      .post("/v1/auth/register")
      .send({
        role,
        identifier,
        password: "mot-de-passe-test",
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
  const login = async (who: Name, identifier: string) => {
    const response = await request(server())
      .post("/v1/auth/login")
      .send({ identifier, password: "mot-de-passe-test" })
      .expect(200);
    accounts[who] = { token: response.body.session.token as string, userId: accounts[who].userId };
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
  const candidate = async (who: Candidate, visibility: string) => {
    await as(who, "put", "candidate/profile")
      .send({
        firstName: who,
        lastName: "Test",
        headline: `Titre ${who}`,
        cityId: ref["TEST_C1"],
        visibility,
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
  const applyTo = async (who: Candidate, jobKey: string) => {
    const response = await call(who, "post", "candidate/applications", 201, {
      jobOfferId: jobs[jobKey],
      videoCvId: video[who],
    });
    applications[`${who}:${jobKey}`] = (response["application"] as { id: string }).id;
    return applications[`${who}:${jobKey}`];
  };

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
    storage = new ObservedStorage(new S3MediaStorage(s3.config));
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
        { token: PUSH_PROVIDER, value: push },
      ],
    });
    for (const who of ["alice", "bob", "carol", "dave"] as const) {
      accounts[who] = await signUp(`${who}.messaging@example.com`, "CANDIDATE");
    }
    for (const who of ["recruiterA", "recruiterB", "rookie"] as const) {
      accounts[who] = await signUp(`${who.toLowerCase()}.messaging@example.com`, "RECRUITER");
    }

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
      await as(who, "post", "recruiter/company")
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
    }
    for (const who of ["alice", "bob", "carol", "dave"] as const) await candidate(who, "VISIBLE");
    for (const key of ["a1", "a2"]) await job(key, "recruiterA");
    await job("b1", "recruiterB");
    await sql().query("UPDATE recruiter_settings SET daily_invitation_limit = NULL");
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("migration", () => {
    it("limites anti-spam PROVISOIRES posées (O-047) ; une seule ligne de réglages", async () => {
      const { rows } = await sql().query("SELECT * FROM messaging_settings");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        max_messages_per_minute: 20,
        max_unanswered_messages: 5,
        max_new_conversations_per_day: 20,
        max_reports_per_day: 20,
      });
      await noLimits();
    });

    it("contraintes : message système sans auteur, pièce jointe tout ou rien, catégorie « autre » décrite", async () => {
      const id = (await sql().query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]?.id;
      await expectViolation(
        sql().query(
          "INSERT INTO messages (conversation_id, kind, sender_side, body) VALUES ($1, 'SYSTEM', 'COMPANY', 'x')",
          [id],
        ),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query(
          "INSERT INTO reports (reporter_role, target_type, target_id, category, evidence) VALUES ('CANDIDATE', 'MESSAGE', $1, 'OTHER', '{}')",
          [id],
        ),
        SQLSTATE.check,
        "reports_other_check",
      );
    });
  });

  describe("accès", () => {
    it("401 sans session, 403 autre rôle, 409 company.required sans entreprise", async () => {
      const candidateRoutes: [Method, string, Body?][] = [
        ["get", "candidate/conversations"],
        ["post", "candidate/conversations", { applicationId: UNKNOWN }],
        ["get", `candidate/conversations/${UNKNOWN}`],
        ["post", `candidate/conversations/${UNKNOWN}/messages`, { body: "Bonjour" }],
        [
          "post",
          "candidate/reports",
          { targetType: "MESSAGE", targetId: UNKNOWN, category: "SPAM" },
        ],
      ];
      for (const [method, path, body] of candidateRoutes) {
        await request(server())[method](`/v1/${path}`).send(body).expect(401);
        await as("recruiterA", method, path).send(body).expect(403);
      }
      const recruiterRoutes: [Method, string, Body?][] = [
        ["get", "recruiter/conversations"],
        ["post", "recruiter/conversations", { applicationId: UNKNOWN }],
        ["post", `recruiter/conversations/${UNKNOWN}/messages`, { body: "Bonjour" }],
        [
          "post",
          "recruiter/reports",
          { targetType: "VIDEO_CV", targetId: UNKNOWN, category: "SPAM" },
        ],
      ];
      for (const [method, path, body] of recruiterRoutes) {
        await request(server())[method](`/v1/${path}`).send(body).expect(401);
        await as("alice", method, path).send(body).expect(403);
        const rookie = await as("rookie", method, path).send(body).expect(409);
        expect(rookie.body.errors, path).toEqual([{ path: "company", code: "required" }]);
      }
      await request(server()).get("/v1/notifications").expect(401);
      await request(server())
        .post("/v1/devices")
        .send({ platform: "IOS", token: "x".repeat(32) })
        .expect(401);
    });

    it("identifiant forgé dans le corps refusé (400) ; ouverture sans relation légitime impossible", async () => {
      await open("alice", { applicationId: UNKNOWN, userId: accounts.bob.userId }, 400);
      await open("alice", { applicationId: UNKNOWN }, 404);
      await open("recruiterA", { applicationId: UNKNOWN }, 404);
      await open("recruiterA", { invitationId: UNKNOWN }, 404);
      await open("recruiterA", {}, 400);
    });
  });

  describe("ouverture (§9.1 : après candidature ou invitation)", () => {
    let aliceConversation = "";

    it("candidat : sur SA candidature ; deuxième ouverture : même conversation ; notification de candidature", async () => {
      const applicationId = await applyTo("alice", "a1");
      const first = await open("alice", { applicationId });
      expect(first["created"]).toBe(true);
      aliceConversation = conversationOf(first).id;
      expect(conversationOf(first)).toMatchObject({
        canSend: true,
        closedReason: null,
        openedBy: "CANDIDATE",
        counterpart: { side: "COMPANY", name: "Entreprise A" },
        job: { id: jobs["a1"], title: "Offre a1" },
      });
      const again = await open("alice", { applicationId });
      expect(again["created"]).toBe(false);
      expect(conversationOf(again).id).toBe(aliceConversation);
      // Candidature d'un autre candidat : introuvable pour Bob.
      await open("bob", { applicationId }, 404);
      // L'entreprise A a été notifiée de la candidature (nouvelle candidature).
      const received = (await notifications("recruiterA")).find(
        (n) => n.type === "APPLICATION_RECEIVED",
      );
      expect(received).toMatchObject({
        jobTitle: "Offre a1",
        candidateName: "alice Test",
        companyName: null,
      });
    });

    it("entreprise : sur la candidature reçue (même fil) ; autre entreprise : 404", async () => {
      const applicationId = applications["alice:a1"] ?? "";
      const opened = await open("recruiterA", { applicationId });
      expect(opened["created"]).toBe(false);
      expect(conversationOf(opened)).toMatchObject({
        id: aliceConversation,
        counterpart: { side: "CANDIDATE", name: "alice Test" },
      });
      await open("recruiterB", { applicationId }, 404);
      await call("recruiterB", "get", `recruiter/conversations/${aliceConversation}`, 404);
      await call("bob", "get", `candidate/conversations/${aliceConversation}`, 404);
    });

    it("entreprise : sur une invitation à postuler envoyée ; le candidat ne peut pas ouvrir sans candidature", async () => {
      const invited = await call("recruiterA", "post", "recruiter/invitations", 201, {
        videoCvId: video.bob,
        jobOfferId: jobs["a2"],
      });
      const invitationId = (invited["invitation"] as { id: string }).id;
      const opened = await open("recruiterA", { invitationId });
      expect(opened["created"]).toBe(true);
      expect(conversationOf(opened)).toMatchObject({
        openedBy: "COMPANY",
        applicationId: null,
        canSend: true,
      });
      await open("recruiterB", { invitationId }, 404);
      // L'invitation est notifiée au candidat (sans push : invitation à postuler).
      const notified = (await notifications("bob")).find((n) => n.type === "INVITATION");
      expect(notified).toMatchObject({
        invitationKind: "APPLY",
        companyName: "Entreprise A",
        candidateName: null,
      });
    });

    it("candidature retirée : ouverture refusée (application_withdrawn)", async () => {
      const applicationId = await applyTo("carol", "a1");
      await call("carol", "post", `candidate/applications/${applicationId}/withdraw`, 200);
      const refused = await open("carol", { applicationId }, 409);
      expect(errors(refused)).toEqual([{ path: "applicationId", code: "application_withdrawn" }]);
      await open("recruiterA", { applicationId }, 409);
      // Retrait notifié à l'entreprise, sans le nom du candidat (O-041).
      const withdrawn = (await notifications("recruiterA")).find(
        (n) => n.type === "APPLICATION_WITHDRAWN",
      );
      expect(withdrawn?.candidateName).toBeNull();
    });
  });

  describe("messages, lecture, notifications", () => {
    let conversation = "";

    beforeAll(async () => {
      conversation = conversationOf(
        await open("alice", { applicationId: applications["alice:a1"] }),
      ).id;
    });

    it("envoi et réception ; non lus ; notification regroupée par conversation ; lecture", async () => {
      const sent = (await send("alice", conversation, "Bonjour, je suis disponible."))[
        "message"
      ] as Message;
      expect(sent).toMatchObject({
        kind: "TEXT",
        mine: true,
        senderSide: "CANDIDATE",
        body: "Bonjour, je suis disponible.",
      });
      await send("alice", conversation, "Avez-vous reçu mon CV ?");

      const received = await messages("recruiterA", conversation);
      expect(received.items.map((m) => [m.body, m.mine])).toEqual([
        ["Avez-vous reçu mon CV ?", false],
        ["Bonjour, je suis disponible.", false],
      ]);
      const forA = await get("recruiterA", conversation);
      expect(forA.unreadCount).toBe(2);
      expect(forA.lastMessage).toMatchObject({
        kind: "TEXT",
        mine: false,
        excerpt: "Avez-vous reçu mon CV ?",
      });
      const unread = (await notifications("recruiterA", "?unreadOnly=true")).filter(
        (n) => n.type === "MESSAGE",
      );
      expect(unread).toHaveLength(1);
      expect(unread[0]).toMatchObject({
        count: 2,
        target: { conversationId: conversation },
        candidateName: "alice Test",
      });

      const read = conversationOf(
        await call("recruiterA", "post", `recruiter/conversations/${conversation}/read`, 200),
      );
      expect(read.unreadCount).toBe(0);
      expect(
        (await notifications("recruiterA", "?unreadOnly=true")).some((n) => n.type === "MESSAGE"),
      ).toBe(false);
      // La partie qui envoie n'a rien à lire.
      expect((await get("alice", conversation)).unreadCount).toBe(0);
    });

    it("pagination : du plus récent au plus ancien, curseur, fin de liste ; curseur illisible : 400", async () => {
      await send("recruiterA", conversation, "Bien reçu, merci.");
      const first = await messages("alice", conversation, "?limit=2");
      expect(first.items.map((m) => m.body)).toEqual([
        "Bien reçu, merci.",
        "Avez-vous reçu mon CV ?",
      ]);
      expect(first.nextCursor).not.toBeNull();
      const second = await messages(
        "alice",
        conversation,
        `?limit=2&cursor=${first.nextCursor ?? ""}`,
      );
      expect(second.items.map((m) => m.body)).toEqual(["Bonjour, je suis disponible."]);
      expect(second.nextCursor).toBeNull();
      await call(
        "alice",
        "get",
        `candidate/conversations/${conversation}/messages?cursor=illisible`,
        400,
      );
    });

    it("messages système : changement de statut et invitation à un entretien ; notifications du candidat", async () => {
      const applicationId = applications["alice:a1"] ?? "";
      await call("recruiterA", "post", `recruiter/applications/${applicationId}/status`, 200, {
        status: "SHORTLISTED",
      });
      await call(
        "recruiterA",
        "post",
        `recruiter/applications/${applicationId}/interview-invitations`,
        201,
        {
          mode: "PHONE",
          scheduledAt: FUTURE(),
        },
      );
      const system = (await messages("alice", conversation)).items.filter(
        (m) => m.kind === "SYSTEM",
      );
      expect(
        system.map((m) => [m.system?.event, m.system?.status, m.system?.invitationKind]),
      ).toEqual([
        ["INVITATION_SENT", null, "INTERVIEW"],
        ["APPLICATION_STATUS", "SHORTLISTED", null],
      ]);
      expect(system.every((m) => m.senderSide === null && !m.mine && m.body === null)).toBe(true);

      const forAlice = await notifications("alice");
      expect(forAlice.find((n) => n.type === "APPLICATION_STATUS")).toMatchObject({
        status: "SHORTLISTED",
        jobTitle: "Offre a1",
        companyName: "Entreprise A",
      });
      expect(forAlice.find((n) => n.type === "INVITATION")).toMatchObject({
        invitationKind: "INTERVIEW",
      });
      const pending = await sql().query(
        "SELECT type, push_status FROM notifications WHERE user_id = $1 AND type IN ('INVITATION', 'APPLICATION_STATUS')",
        [accounts.alice.userId],
      );
      expect(pending.rows).toEqual(
        expect.arrayContaining([
          { type: "INVITATION", push_status: "PENDING" },
          { type: "APPLICATION_STATUS", push_status: "NONE" },
        ]),
      );
    });

    it("notifications : lecture d'une seule, d'une autre personne (404), puis de toutes ; compteur", async () => {
      const [first] = await notifications("alice", "?unreadOnly=true");
      expect(first).toBeDefined();
      const counts = await call("alice", "get", "notifications/unread-count", 200);
      expect(counts["unread"]).toBeGreaterThan(0);
      await call("bob", "post", `notifications/${first?.id ?? UNKNOWN}/read`, 404);
      const read = (await call("alice", "post", `notifications/${first?.id ?? UNKNOWN}/read`, 200))[
        "notification"
      ] as Notification;
      expect(read.read).toBe(true);
      await call("alice", "post", "notifications/read-all", 204);
      expect(await call("alice", "get", "notifications/unread-count", 200)).toEqual({
        unread: 0,
        unreadMessages: 0,
        unreadSpeedMeetings: 0,
      });
    });
  });

  describe("protection contre le spam (O-047)", () => {
    it("sans réponse de l'autre partie : envois bornés (awaiting_reply) ; débit par minute : 429", async () => {
      const opened = await open("recruiterA", {
        invitationId: (
          await sql().query<{ id: string }>(
            "SELECT id FROM invitations WHERE candidate_user_id = $1 AND kind = 'APPLY'",
            [accounts.bob.userId],
          )
        ).rows[0]?.id,
      });
      const id = conversationOf(opened).id;
      await settings({ max_unanswered_messages: 2 });
      await send("recruiterA", id, "Bonjour Bob.");
      await send("recruiterA", id, "Notre offre vous intéresse-t-elle ?");
      const waiting = await send("recruiterA", id, "Relance.", 409);
      expect(errors(waiting)).toEqual([{ path: "conversation", code: "awaiting_reply" }]);
      // Une réponse du candidat lève l'attente.
      await send("bob", id, "Oui, volontiers.");
      await send("recruiterA", id, "Parfait.");

      await settings({ max_unanswered_messages: null, max_messages_per_minute: 1 });
      const limited = await send("bob", id, "Encore un message.", 429);
      expect(errors(limited)).toEqual([{ path: "", code: "message_rate_limit" }]);
      expect(limited["retryAfterSeconds"]).toBeGreaterThan(0);
      await noLimits();
    });

    it("conversations ouvertes par jour : 429 au-delà (Alice en a déjà ouvert une)", async () => {
      await settings({ max_new_conversations_per_day: 1 });
      const applicationId = await applyTo("alice", "a2");
      const limited = await open("alice", { applicationId }, 429);
      expect(errors(limited)).toEqual([{ path: "", code: "conversation_daily_limit" }]);
      await noLimits();
      expect((await open("alice", { applicationId }))["created"]).toBe(true);
    });
  });

  describe("pièces jointes (PDF, image, 5 Mio)", () => {
    let conversation = "";
    let pdfMessage = "";

    beforeAll(async () => {
      conversation = conversationOf(
        await open("alice", { applicationId: applications["alice:a1"] }),
      ).id;
    });

    it("PDF envoyé, lu par l'autre partie (même contenu), jamais par une autre entreprise", async () => {
      const sent = await as("alice", "post", `candidate/conversations/${conversation}/attachments`)
        .attach("file", PDF, {
          filename: "Lettre de motivation.pdf",
          contentType: "application/pdf",
        })
        .expect(201);
      const message = sent.body.message as Message;
      pdfMessage = message.id;
      expect(message).toMatchObject({
        kind: "ATTACHMENT",
        body: null,
        attachment: {
          filename: "Lettre de motivation.pdf",
          mimeType: "application/pdf",
          sizeBytes: PDF.length,
        },
      });
      const downloaded = await as(
        "recruiterA",
        "get",
        `recruiter/conversations/${conversation}/messages/${pdfMessage}/attachment`,
      )
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(Buffer.compare(downloaded.body as Buffer, PDF)).toBe(0);
      expect(downloaded.headers["content-type"]).toContain("application/pdf");
      expect(downloaded.headers["cache-control"]).toBe("private, no-store");
      await as(
        "recruiterB",
        "get",
        `recruiter/conversations/${conversation}/messages/${pdfMessage}/attachment`,
      ).expect(404);
      await as(
        "bob",
        "get",
        `candidate/conversations/${conversation}/messages/${pdfMessage}/attachment`,
      ).expect(404);
      // Clé référencée (protégée de la purge du stockage).
      const referenced = await sql().query(
        "SELECT 1 FROM media_storage_references r JOIN messages m ON m.attachment_key = r.storage_key WHERE m.id = $1",
        [pdfMessage],
      );
      expect(referenced.rowCount).toBe(1);
    });

    it("image JPEG acceptée ; type non pris en charge : 415 ; trop volumineux : 413 ; vide : 400", async () => {
      await as("recruiterA", "post", `recruiter/conversations/${conversation}/attachments`)
        .attach("file", jpeg(200, 200), { filename: "photo.jpg", contentType: "image/jpeg" })
        .expect(201);
      await as("alice", "post", `candidate/conversations/${conversation}/attachments`)
        .attach("file", Buffer.from("texte simple"), {
          filename: "note.txt",
          contentType: "text/plain",
        })
        .expect(415);
      await as("alice", "post", `candidate/conversations/${conversation}/attachments`)
        .attach("file", Buffer.alloc(5 * 1024 * 1024 + 1, 1), {
          filename: "gros.pdf",
          contentType: "application/pdf",
        })
        .expect(413);
      await as("alice", "post", `candidate/conversations/${conversation}/attachments`).expect(400);
    });
  });

  describe("blocage (côté serveur, dans les deux sens)", () => {
    let conversation = "";

    beforeAll(async () => {
      conversation = conversationOf(
        await open("alice", { applicationId: applications["alice:a1"] }),
      ).id;
    });

    it("le candidat bloque l'entreprise : envoi impossible des deux côtés, invitations refusées, absent du fil", async () => {
      const blocked = conversationOf(
        await call("alice", "post", `candidate/conversations/${conversation}/block`, 200),
      );
      expect(blocked).toMatchObject({ blockedByMe: true, canSend: false, closedReason: "BLOCKED" });
      // L'entreprise ne sait pas qu'elle est bloquée : conversation « indisponible ».
      expect(await get("recruiterA", conversation)).toMatchObject({
        canSend: false,
        closedReason: "UNAVAILABLE",
        blockedByMe: false,
      });
      expect(errors(await send("recruiterA", conversation, "Bonjour ?", 409))).toEqual([
        { path: "conversation", code: "unavailable" },
      ]);
      expect(errors(await send("alice", conversation, "Bonjour ?", 409))).toEqual([
        { path: "conversation", code: "blocked" },
      ]);
      const invitation = await call(
        "recruiterA",
        "post",
        `recruiter/applications/${applications["alice:a1"] ?? ""}/info-requests`,
        409,
        {
          question: "Une question ?",
        },
      );
      expect(errors(invitation)).toEqual([{ path: "application", code: "blocked" }]);
      const feed = (await call("recruiterA", "get", "recruiter/candidates", 200))["items"] as {
        id: string;
      }[];
      expect(feed.map((item) => item.id)).not.toContain(video.alice);
      await call("recruiterA", "get", `recruiter/candidates/${video.alice}`, 404);
      // L'autre entreprise n'est pas concernée.
      const otherFeed = (await call("recruiterB", "get", "recruiter/candidates", 200))["items"] as {
        id: string;
      }[];
      expect(otherFeed.map((item) => item.id)).toContain(video.alice);
    });

    it("blocage levé : l'échange reprend", async () => {
      const unblocked = conversationOf(
        await call("alice", "delete", `candidate/conversations/${conversation}/block`, 200),
      );
      expect(unblocked).toMatchObject({ blockedByMe: false, canSend: true, closedReason: null });
      await send("recruiterA", conversation, "Merci pour votre retour.");
    });

    it("l'entreprise bloque le candidat : le candidat ne peut plus écrire ni ouvrir de conversation", async () => {
      const bobConversation = (
        (await call("recruiterA", "get", "recruiter/conversations", 200))["items"] as Conversation[]
      ).find((c) => c.counterpart.name === "bob Test");
      expect(bobConversation).toBeDefined();
      const id = bobConversation?.id ?? UNKNOWN;
      await call("recruiterA", "post", `recruiter/conversations/${id}/block`, 200);
      expect(await get("bob", id)).toMatchObject({ canSend: false, closedReason: "UNAVAILABLE" });
      await send("bob", id, "Bonjour ?", 409);
      await call("recruiterA", "delete", `recruiter/conversations/${id}/block`, 200);
    });
  });

  describe("archivage", () => {
    it("archivée : hors de la liste active ; ressort à l'arrivée d'un message de l'autre partie", async () => {
      const id = conversationOf(
        await open("alice", { applicationId: applications["alice:a1"] }),
      ).id;
      await call("alice", "post", `candidate/conversations/${id}/archive`, 200);
      const active = (await call("alice", "get", "candidate/conversations", 200))[
        "items"
      ] as Conversation[];
      expect(active.map((c) => c.id)).not.toContain(id);
      const archived = (await call("alice", "get", "candidate/conversations?archived=true", 200))[
        "items"
      ] as Conversation[];
      expect(archived.map((c) => c.id)).toContain(id);
      await send("recruiterA", id, "Nouvelle information.");
      const again = (await call("alice", "get", "candidate/conversations", 200))[
        "items"
      ] as Conversation[];
      expect(again.find((c) => c.id === id)?.archived).toBe(false);
    });
  });

  describe("signalement (preuve figée)", () => {
    it("message de l'autre partie : enregistré, preuve figée ; doublon : 409 ; son propre message : 400", async () => {
      const id = conversationOf(
        await open("alice", { applicationId: applications["alice:a1"] }),
      ).id;
      const theirs = (await messages("alice", id)).items.find((m) => m.kind === "TEXT" && !m.mine);
      const mine = (await messages("alice", id)).items.find((m) => m.kind === "TEXT" && m.mine);
      const report = (
        await call("alice", "post", "candidate/reports", 201, {
          targetType: "MESSAGE",
          targetId: theirs?.id,
          category: "HARASSMENT",
          description: "Message déplacé.",
        })
      )["report"] as { id: string; status: string };
      expect(report.status).toBe("OPEN");
      const stored = await sql().query<{
        evidence: { message: { body: string } };
        reporter_role: string;
      }>("SELECT evidence, reporter_role FROM reports WHERE id = $1", [report.id]);
      expect(stored.rows[0]?.reporter_role).toBe("CANDIDATE");
      expect(stored.rows[0]?.evidence.message.body).toBe(theirs?.body);
      const duplicate = await call("alice", "post", "candidate/reports", 409, {
        targetType: "MESSAGE",
        targetId: theirs?.id,
        category: "SPAM",
      });
      expect(errors(duplicate)).toEqual([{ path: "targetId", code: "already_reported" }]);
      await call("alice", "post", "candidate/reports", 400, {
        targetType: "MESSAGE",
        targetId: mine?.id,
        category: "SPAM",
      });
      // Message d'une conversation d'un autre candidat : introuvable.
      await call("bob", "post", "candidate/reports", 404, {
        targetType: "MESSAGE",
        targetId: theirs?.id,
        category: "SPAM",
      });
      // Preuve immuable.
      await expectViolation(
        sql().query("UPDATE reports SET evidence = '{}' WHERE id = $1", [report.id]),
        SQLSTATE.check,
      );
    });

    it("conversation (messages figés), CV vidéo du fil par l'entreprise ; candidat : CV vidéo non signalable", async () => {
      const id = conversationOf(
        await open("alice", { applicationId: applications["alice:a1"] }),
      ).id;
      const report = (
        await call("recruiterA", "post", "recruiter/reports", 201, {
          targetType: "CONVERSATION",
          targetId: id,
          category: "SPAM",
        })
      )["report"] as { id: string };
      const stored = await sql().query<{ evidence: { messages: unknown[] } }>(
        "SELECT evidence FROM reports WHERE id = $1",
        [report.id],
      );
      expect(stored.rows[0]?.evidence.messages.length).toBeGreaterThan(0);
      await call("recruiterA", "post", "recruiter/reports", 201, {
        targetType: "VIDEO_CV",
        targetId: video.dave,
        category: "INAPPROPRIATE",
      });
      await call("alice", "post", "candidate/reports", 400, {
        targetType: "VIDEO_CV",
        targetId: video.bob,
        category: "SPAM",
      });
      await call("recruiterA", "post", "recruiter/reports", 400, {
        targetType: "MESSAGE",
        targetId: UNKNOWN,
        category: "OTHER",
      });
    });

    it("limite quotidienne : 429", async () => {
      // L'entreprise A a déjà envoyé deux signalements aujourd'hui.
      await settings({ max_reports_per_day: 1 });
      const limited = await call("recruiterA", "post", "recruiter/reports", 429, {
        targetType: "VIDEO_CV",
        targetId: video.bob,
        category: "SPAM",
      });
      expect(errors(limited)).toEqual([{ path: "", code: "report_daily_limit" }]);
      await noLimits();
    });
  });

  describe("notifications push (file d'envoi ; envoi réel : D-015)", () => {
    it("appareil de la session : nouveau message et invitation à un entretien envoyés ; texte sans donnée personnelle", async () => {
      const token = "apns-token-alice-0123456789";
      await call("alice", "post", "devices", 204, { platform: "IOS", token });
      const id = conversationOf(
        await open("alice", { applicationId: applications["alice:a1"] }),
      ).id;
      await send("recruiterA", id, "Pouvez-vous confirmer l'entretien ?");
      // En file : l'invitation à un entretien (avant l'enregistrement de l'appareil) et le nouveau message ; les
      // autres comptes, sans appareil, ne reçoivent rien (NONE).
      const queued = await sql().query<{ type: string; data: { kind?: string } }>(
        "SELECT type, data FROM notifications WHERE user_id = $1 AND push_status = 'PENDING' ORDER BY notified_at",
        [accounts.alice.userId],
      );
      const expected = queued.rows.filter(
        (row) =>
          row.type === "MESSAGE" || (row.type === "INVITATION" && row.data.kind === "INTERVIEW"),
      );
      const result = await app?.get(PushDispatcher).dispatchPending();
      expect(result?.sent, JSON.stringify(queued.rows)).toBe(expected.length);
      expect(push.sent.every((entry) => entry.device.token === token)).toBe(true);
      expect(push.sent).toHaveLength(expected.length);
      expect(push.sent.map((entry) => [entry.message.title, entry.message.data.type])).toEqual(
        expect.arrayContaining([
          ["Invitation à un entretien", "INVITATION"],
          ["Nouveau message", "MESSAGE"],
        ]),
      );
      expect(
        push.sent.find((entry) => entry.message.data.type === "MESSAGE")?.message.data
          .conversationId,
      ).toBe(id);
      expect(JSON.stringify(push.sent)).not.toContain("Pouvez-vous");
      const status = await sql().query(
        `SELECT push_status FROM notifications
         WHERE user_id = $1 AND conversation_id = $2 AND type = 'MESSAGE' AND read_at IS NULL`,
        [accounts.alice.userId, id],
      );
      expect(status.rows[0]?.push_status).toBe("SENT");
      expect((await app?.get(PushDispatcher).dispatchPending())?.sent).toBe(0);
    });

    it("échec du fournisseur : nouvel essai, puis FAILED après 3 essais", async () => {
      const id = conversationOf(
        await open("alice", { applicationId: applications["alice:a1"] }),
      ).id;
      await send("recruiterA", id, "Un autre message.");
      push.failing = true;
      const dispatcher = app?.get(PushDispatcher);
      expect((await dispatcher?.dispatchPending())?.retried).toBe(1);
      expect((await dispatcher?.dispatchPending())?.retried).toBe(1);
      expect((await dispatcher?.dispatchPending())?.failed).toBe(1);
      push.failing = false;
    });

    it("déconnexion : plus aucun push ; jeton repris par un autre compte", async () => {
      await request(server())
        .post("/v1/auth/logout")
        .set("Authorization", `Bearer ${accounts.alice.token}`)
        .expect(204);
      const id =
        (
          await sql().query<{ id: string }>(
            "SELECT id FROM conversations WHERE candidate_user_id = $1 LIMIT 1",
            [accounts.alice.userId],
          )
        ).rows[0]?.id ?? "";
      const before = push.sent.length;
      await send("recruiterA", id, "Message après déconnexion.");
      expect((await app?.get(PushDispatcher).dispatchPending())?.none).toBe(1);
      expect(push.sent.length).toBe(before);
      await login("alice", "alice.messaging@example.com");

      await call("bob", "post", "devices", 204, {
        platform: "IOS",
        token: "apns-token-alice-0123456789",
      });
      const owner = await sql().query("SELECT user_id FROM push_devices WHERE token = $1", [
        "apns-token-alice-0123456789",
      ]);
      expect(owner.rows[0]?.user_id).toBe(accounts.bob.userId);
      await call("bob", "post", "devices/unregister", 204, {
        token: "apns-token-alice-0123456789",
      });
      await call("bob", "post", "devices", 400, { platform: "WEB", token: "x".repeat(32) });
    });
  });

  describe("retrait de candidature", () => {
    it("conversation fermée (application_withdrawn) ; l'entreprise ne voit plus le nom du candidat", async () => {
      const applicationId = await applyTo("dave", "a2");
      const id = conversationOf(await open("dave", { applicationId })).id;
      await send("dave", id, "Bonjour.");
      await call("dave", "post", `candidate/applications/${applicationId}/withdraw`, 200);
      expect(await get("dave", id)).toMatchObject({ canSend: false, closedReason: "WITHDRAWN" });
      const forA = await get("recruiterA", id);
      expect(forA).toMatchObject({
        canSend: false,
        closedReason: "WITHDRAWN",
        counterpart: { name: null },
      });
      expect(errors(await send("recruiterA", id, "Pourquoi ?", 409))).toEqual([
        { path: "conversation", code: "application_withdrawn" },
      ]);
      // Les messages restent lisibles (preuves).
      expect((await messages("recruiterA", id)).items.some((m) => m.body === "Bonjour.")).toBe(
        true,
      );
    });
  });

  it("aucune réponse ne contient de coordonnées ni d'identifiant de compte", () => {
    const all = seen.join("\n");
    for (const forbidden of [
      "recruitera.pro@example.com",
      "+212612345678",
      accounts.alice.userId,
      accounts.bob.userId,
      accounts.recruiterA.userId,
      "candidate-media/",
    ]) {
      expect(all).not.toContain(forbidden);
    }
  });
});
