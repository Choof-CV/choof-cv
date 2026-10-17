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
import { SpeedMeetingReminders } from "../../src/speed-meetings/speed-meeting-reminders.js";
import { SpeedMeetingsService } from "../../src/speed-meetings/speed-meetings.service.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Speed Meeting et recrutement urgent (Lot 9, CDC §9.4, §15) : parcours d'acceptation complet sur API +
// PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES. Données de TEST uniquement (TEST_*, example.com).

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
}
const CANDIDATES = [
  "alice",
  "bob",
  "carol",
  "dan",
  "eve",
  "fay",
  "gus",
  "hana",
  "ivy",
  "jo",
] as const;
type Candidate = (typeof CANDIDATES)[number];
type Recruiter = "recruiterA" | "recruiterB" | "recruiterC" | "recruiterD";
type Name = Candidate | Recruiter | "admin" | "moderator";
type Method = "get" | "post" | "put" | "delete";
type Json = Record<string, unknown>;
interface Registration {
  status: string;
  slot: { index: number; startsAt: string } | null;
  waitlistPosition: number | null;
  attendance: string;
  decision: string | null;
  invited: boolean;
  queue: { position: number; present: number; interviewInProgress: boolean } | null;
  session: {
    visioUrl: string | null;
    live: { available: boolean; provider: string | null };
  } | null;
}
interface CandidateMeeting {
  id: string;
  status: string;
  eligible: boolean;
  placesLeft: number;
  registration: Registration | null;
}
interface Dashboard {
  confirmed: number;
  waitlisted: number;
  invited: number;
  declined: number;
  cancelled: number;
  checkedIn: number;
  inInterview: number;
  done: number;
  noShow: number;
  decisions: Record<string, number>;
}
interface RecruiterMeeting {
  id: string;
  status: string;
  startsAt: string;
  alert: { sentAt: string; count: number } | null;
  dashboard: Dashboard;
  placesLeft: number;
}
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const PASSWORD = "mot-de-passe-test";
const VISIO = "https://visio.example.com/salle-test";

describe("Speed Meeting et recrutement urgent (API + PostgreSQL + S3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const video = {} as Record<Candidate, string>;
  const companies = {} as Record<Recruiter, string>;
  let tomorrow = "";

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
    body?: Json,
  ): Promise<Json> => {
    const test = as(who, method, path);
    const response = await (body === undefined ? test : test.send(body)).expect(status);
    return response.body as Json;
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
    };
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
  const publishVideo = async (who: Candidate, occupation: string) => {
    const created = await as(who, "post", "candidate/video-cvs")
      .attach("video", mp4(), { filename: "video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "miniature.jpg", contentType: "image/jpeg" })
      .expect(201);
    video[who] = created.body.videoCv.id as string;
    await app?.get(CandidateVideoService).processPending(0);
    await call(who, "put", `candidate/video-cvs/${video[who]}/metadata`, 200, {
      title: `Vidéo ${who}`,
      occupationId: ref[occupation],
      skillIds: [ref["TEST_S1"]],
    });
    await call(who, "post", `candidate/video-cvs/${video[who]}/publish`, 200);
  };
  /** Candidat : profil, expérience de 3 ans, CV vidéo publié dans le métier donné, consentement aux alertes. */
  const candidate = async (
    who: Candidate,
    options: { occupation?: string; consent?: boolean; visibility?: string } = {},
  ) => {
    await call(who, "put", "candidate/profile", 200, {
      firstName: who,
      lastName: "Test",
      cityId: ref["TEST_CASA"],
      availability: "IMMEDIATE",
      visibility: options.visibility ?? "VISIBLE",
    });
    await call(who, "post", "candidate/experiences", 201, {
      jobTitle: "Poste",
      startMonth: "2020-01",
      endMonth: "2023-01",
    });
    await publishVideo(who, options.occupation ?? "TEST_DEV");
    if (options.consent !== false) {
      await call(who, "put", "candidate/speed-meeting-alerts", 200, { enabled: true });
    }
  };
  const meetingBody = (overrides: Json = {}): Json => ({
    title: "Développeur web — recrutement express",
    description: "Entretiens de 10 minutes.",
    cityId: ref["TEST_CASA"],
    mode: "REMOTE",
    visioUrl: VISIO,
    access: "REGISTRATION",
    urgent: true,
    date: tomorrow,
    startTime: "10:00",
    endTime: "11:00",
    interviewMinutes: 10,
    places: 2,
    criteria: {
      occupationId: ref["TEST_FAM"],
      regionId: ref["TEST_R1"],
      minExperienceYears: 2,
      skillIds: [ref["TEST_S1"]],
      availableByEvent: true,
    },
    ...overrides,
  });
  const create = async (who: Recruiter, overrides: Json = {}) =>
    (
      (await call(who, "post", "recruiter/speed-meetings", 201, meetingBody(overrides)))[
        "speedMeeting"
      ] as RecruiterMeeting
    ).id;
  const publish = async (who: Recruiter, id: string) =>
    (await call(who, "post", `recruiter/speed-meetings/${id}/publish`, 200))[
      "speedMeeting"
    ] as RecruiterMeeting;
  const recruiterMeeting = async (who: Recruiter, id: string) =>
    (await call(who, "get", `recruiter/speed-meetings/${id}`, 200))[
      "speedMeeting"
    ] as RecruiterMeeting;
  const act = async (who: Candidate, id: string, action: string, status = 200) =>
    (await call(who, "post", `candidate/speed-meetings/${id}/${action}`, status))[
      "speedMeeting"
    ] as CandidateMeeting;
  const detail = async (who: Candidate, id: string) =>
    (await call(who, "get", `candidate/speed-meetings/${id}`, 200))[
      "speedMeeting"
    ] as CandidateMeeting;
  const registrations = async (who: Recruiter, id: string) =>
    (await call(who, "get", `recruiter/speed-meetings/${id}/registrations`, 200))["items"] as {
      id: string;
      status: string;
      attendance: string;
      decision: string | null;
      slot: { index: number } | null;
      waitlistPosition: number | null;
      candidate: { firstName: string; videoCvId: string | null };
    }[];
  const registrationOf = async (who: Recruiter, id: string, name: Candidate) => {
    const found = (await registrations(who, id)).find((item) => item.candidate.firstName === name);
    if (found === undefined) throw new Error(`inscription de ${name} absente`);
    return found;
  };
  const speedNotifications = async (who: Candidate, id: string) => {
    const { rows } = await sql().query<{ kind: string; push_status: string }>(
      `SELECT data ->> 'kind' AS kind, push_status FROM notifications
       WHERE user_id = $1 AND speed_meeting_id = $2 ORDER BY notified_at, id`,
      [accounts[who].userId, id],
    );
    return rows;
  };
  /** Événement ramené à « maintenant » (début dans 5 minutes) pour l'ouvrir pendant le test. */
  const startSoon = async (id: string) => {
    await sql().query(
      `UPDATE speed_meetings SET starts_at = now() + interval '5 minutes',
         ends_at = now() + interval '5 minutes' + (ends_at - starts_at) WHERE id = $1`,
      [id],
    );
  };

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(postgres),
    });
    db = await connect(postgres);
    const storage = new S3MediaStorage(s3.config);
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
    for (const who of CANDIDATES) {
      accounts[who] = await signUp(`${who}.speed-it@example.com`, "CANDIDATE");
    }
    for (const who of ["recruiterA", "recruiterB", "recruiterC", "recruiterD"] as const) {
      accounts[who] = await signUp(`${who.toLowerCase()}.speed-it@example.com`, "RECRUITER");
    }
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ('ADMIN', 'admin.speed@example.com', $1, 'ACTIVE', now()) RETURNING id`,
      [await hashPassword(PASSWORD)],
    );
    const login = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: "admin.speed@example.com", password: PASSWORD })
      .expect(200);
    accounts.admin = { token: login.body.session.token as string, userId: rows[0]?.id ?? "" };
    tomorrow =
      (
        await sql().query<{ day: string }>(
          `SELECT to_char((now() AT TIME ZONE 'Africa/Casablanca')::date + 1, 'YYYY-MM-DD') AS day`,
        )
      ).rows[0]?.day ?? "";

    await insert("regions", { code: "TEST_R1", label_fr: "Région 1", label_ar: "جهة" });
    await insert("regions", { code: "TEST_R2", label_fr: "Région 2", label_ar: "جهة" });
    await insert("cities", {
      code: "TEST_CASA",
      label_fr: "Casablanca",
      label_ar: "مدينة",
      region_id: ref["TEST_R1"],
      latitude: 33.57,
      longitude: -7.59,
    });
    await insert("sectors", { code: "TEST_SECTOR", label_fr: "Secteur", label_ar: "قطاع" });
    await insert("contract_types", { code: "TEST_CDI", label_fr: "CDI", label_ar: "عقد" });
    for (const family of ["TEST_FAM", "TEST_FAM_FOOD"]) {
      await insert("occupations", {
        code: family,
        label_fr: family,
        label_ar: "عائلة",
        kind: "FAMILY",
      });
    }
    for (const [code, family] of [
      ["TEST_DEV", "TEST_FAM"],
      ["TEST_COOK", "TEST_FAM_FOOD"],
    ] as const) {
      await insert("occupations", {
        code,
        label_fr: code,
        label_ar: "مهنة",
        kind: "OCCUPATION",
        parent_id: ref[family],
        parent_kind: "FAMILY",
      });
    }
    await insert("skills", {
      code: "TEST_S1",
      label_fr: "JavaScript",
      label_ar: "مهارة",
      status: "APPROVED",
    });
    for (const who of ["recruiterA", "recruiterB", "recruiterC"] as const) {
      const created = await call(who, "post", "recruiter/company", 201, {
        name: `Entreprise ${who}`,
        sectorId: ref["TEST_SECTOR"],
        cityId: ref["TEST_CASA"],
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
    // A et C vérifiées par l'administrateur ; B non vérifiée ; D sans entreprise.
    for (const who of ["recruiterA", "recruiterC"] as const) {
      await call("admin", "post", `admin/companies/${companies[who]}/verify`, 200, {});
    }
    await candidate("alice");
    await candidate("bob");
    await candidate("carol", { consent: false });
    await candidate("dan", { occupation: "TEST_COOK" });
    await candidate("eve");
    await candidate("fay");
    await candidate("gus", { visibility: "ON_APPLICATION_ONLY" });
    await candidate("hana", { visibility: "HIDDEN" });
    // Consolidation (SM-6) : sans consentement, pour ne pas modifier les alertes des autres scénarios.
    await candidate("ivy", { consent: false });
    await candidate("jo", { consent: false });
    const moderator = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ('MODERATOR', 'moderator.speed@example.com', $1, 'ACTIVE', now()) RETURNING id`,
      [await hashPassword(PASSWORD)],
    );
    const moderatorLogin = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: "moderator.speed@example.com", password: PASSWORD })
      .expect(200);
    accounts.moderator = {
      token: moderatorLogin.body.session.token as string,
      userId: moderator.rows[0]?.id ?? "",
    };
    await sql().query(
      "INSERT INTO blocks (candidate_user_id, company_id, blocked_by) VALUES ($1, $2, 'CANDIDATE')",
      [accounts.eve.userId, companies.recruiterA],
    );
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("permissions et validation", () => {
    it("sans session : 401 ; candidat ↔ recruteur : 403 ; recruteur sans entreprise : 409", async () => {
      const recruiterRoutes: [Method, string][] = [
        ["get", "recruiter/speed-meetings"],
        ["post", "recruiter/speed-meetings"],
        ["get", `recruiter/speed-meetings/${UNKNOWN}`],
        ["post", `recruiter/speed-meetings/${UNKNOWN}/publish`],
        ["get", `recruiter/speed-meetings/${UNKNOWN}/registrations`],
      ];
      const candidateRoutes: [Method, string][] = [
        ["get", "candidate/speed-meetings"],
        ["get", `candidate/speed-meetings/${UNKNOWN}`],
        ["post", `candidate/speed-meetings/${UNKNOWN}/register`],
        ["get", "candidate/speed-meeting-alerts"],
      ];
      for (const [method, path] of [...recruiterRoutes, ...candidateRoutes]) {
        await request(server())[method](`/v1/${path}`).expect(401);
      }
      for (const [method, path] of recruiterRoutes) await as("alice", method, path).expect(403);
      for (const [method, path] of candidateRoutes)
        await as("recruiterA", method, path).expect(403);
      await as("admin", "get", "candidate/speed-meetings").expect(403);
      const noCompany = await call("recruiterD", "get", "recruiter/speed-meetings", 409);
      expect(noCompany["errors"]).toEqual([{ path: "company", code: "required" }]);
    });

    it("création : places ≤ créneaux, horaires, visio seulement à distance, référentiels, offre de l'entreprise", async () => {
      const errorsOf = async (overrides: Json) =>
        (await call("recruiterA", "post", "recruiter/speed-meetings", 400, meetingBody(overrides)))[
          "errors"
        ];
      expect(await errorsOf({ places: 7 })).toEqual([{ path: "places", code: "custom" }]);
      expect(await errorsOf({ endTime: "09:00" })).toEqual([{ path: "endTime", code: "custom" }]);
      expect(await errorsOf({ mode: "IN_PERSON" })).toEqual([{ path: "visioUrl", code: "custom" }]);
      expect(await errorsOf({ cityId: UNKNOWN })).toEqual([
        { path: "cityId", code: "unknown_or_inactive" },
      ]);
      expect(await errorsOf({ visioUrl: "http://non-securise.example.com" })).toEqual([
        { path: "visioUrl", code: "invalid_format" },
      ]);
      await call("recruiterA", "post", "recruiter/speed-meetings", 400, {
        ...meetingBody(),
        companyId: UNKNOWN,
      });
      const otherJob = (
        (
          await call("recruiterB", "post", "recruiter/jobs", 201, {
            title: "Offre B",
            description: "D.",
          })
        )["job"] as { id: string }
      ).id;
      expect(await errorsOf({ jobOfferId: otherJob })).toEqual([
        { path: "jobOfferId", code: "unknown_or_inactive" },
      ]);
    });

    it("consentement aux alertes : désactivé par défaut, modifiable par le candidat seulement", async () => {
      expect(await call("carol", "get", "candidate/speed-meeting-alerts", 200)).toEqual({
        enabled: false,
      });
      expect(await call("alice", "get", "candidate/speed-meeting-alerts", 200)).toEqual({
        enabled: true,
      });
      await call("carol", "put", "candidate/speed-meeting-alerts", 400, { enabled: "oui" });
      await call("carol", "put", "candidate/speed-meeting-alerts", 400, {
        enabled: true,
        userId: UNKNOWN,
      });
    });
  });

  describe("création, diffusion et alerte urgente", () => {
    let meeting = "";

    it("brouillon : invisible des candidats ; publication : visible dans le fil et l'espace de l'entreprise", async () => {
      meeting = await create("recruiterA", { alertReach: 50 });
      await call("alice", "get", `candidate/speed-meetings/${meeting}`, 404);
      const published = await publish("recruiterA", meeting);
      expect(published.status).toBe("PUBLISHED");
      const feed = (await call("alice", "get", "candidate/speed-meetings", 200))[
        "items"
      ] as CandidateMeeting[];
      expect(feed.map((item) => item.id)).toContain(meeting);
      const company = (
        await call(
          "alice",
          "get",
          `candidate/speed-meetings?companyId=${companies.recruiterA}`,
          200,
        )
      )["items"] as CandidateMeeting[];
      expect(company.map((item) => item.id)).toEqual([meeting]);
      expect((await detail("alice", meeting)).eligible).toBe(true);
      expect((await detail("dan", meeting)).eligible).toBe(false);
    });

    it("alerte immédiate : candidats éligibles ET consentants seulement ; jamais bloqué ; push en attente", async () => {
      const notified = async (who: Candidate) =>
        (await speedNotifications(who, meeting)).map((n) => n.kind);
      expect(await notified("alice")).toEqual(["ALERT"]);
      expect(await notified("bob")).toEqual(["ALERT"]);
      expect(await notified("fay")).toEqual(["ALERT"]);
      // gus et hana : éligibles et consentants (la visibilité du profil ne concerne que l'entreprise).
      expect(await notified("carol")).toEqual([]); // sans consentement
      expect(await notified("dan")).toEqual([]); // autre métier
      expect(await notified("eve")).toEqual([]); // a bloqué l'entreprise
      expect((await speedNotifications("alice", meeting))[0]?.push_status).toBe("PENDING");
      const unread = await call("alice", "get", "notifications/unread-count", 200);
      const expectedUnread = await sql().query<{ n: number }>(
        "SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND type='SPEED_MEETING' AND read_at IS NULL",
        [accounts.alice.userId],
      );
      expect(unread["unreadSpeedMeetings"]).toBe(expectedUnread.rows[0]?.n);
      expect(Number(unread["unreadSpeedMeetings"])).toBeGreaterThan(0);
      const alert = (await recruiterMeeting("recruiterA", meeting)).alert;
      expect(alert?.count).toBe(5);
      const list = (await call("alice", "get", "notifications", 200))["items"] as {
        type: string;
        target: { speedMeetingId: string | null };
        speedMeeting: { kind: string; urgent: boolean; title: string } | null;
        companyName: string | null;
      }[];
      expect(list[0]).toMatchObject({
        type: "SPEED_MEETING",
        target: { speedMeetingId: meeting },
        speedMeeting: {
          kind: "ALERT",
          urgent: true,
          title: "Développeur web — recrutement express",
        },
        companyName: "Entreprise recruiterA",
      });
      // Blocage : événement invisible pour eve.
      await call("eve", "get", `candidate/speed-meetings/${meeting}`, 404);
    });

    it("relance : jamais deux fois le même candidat ; portée : nombre maximal de candidats notifiés", async () => {
      await call("carol", "put", "candidate/speed-meeting-alerts", 200, { enabled: true });
      const again = (
        await call("recruiterA", "post", `recruiter/speed-meetings/${meeting}/alert`, 200)
      )["speedMeeting"] as RecruiterMeeting;
      expect(again.alert?.count).toBe(6);
      expect((await speedNotifications("carol", meeting)).map((n) => n.kind)).toEqual(["ALERT"]);
      expect((await speedNotifications("alice", meeting)).map((n) => n.kind)).toEqual(["ALERT"]);
      await call("carol", "put", "candidate/speed-meeting-alerts", 200, { enabled: false });
      const narrow = await create("recruiterA", { alertReach: 1 });
      expect((await publish("recruiterA", narrow)).alert?.count).toBe(1);
    });

    it("entreprise non vérifiée : publication permise, alerte ciblée refusée (anti-spam)", async () => {
      const unverified = await create("recruiterB", { criteria: {} });
      expect((await publish("recruiterB", unverified)).alert).toBeNull();
      const refused = await call(
        "recruiterB",
        "post",
        `recruiter/speed-meetings/${unverified}/alert`,
        403,
      );
      expect(refused["errors"]).toEqual([{ path: "company", code: "not_verified" }]);
      expect((await speedNotifications("alice", unverified)).length).toBe(0);
      expect((await detail("alice", unverified)).status).toBe("PUBLISHED");
    });
  });

  describe("inscription, liste d'attente, désinscription", () => {
    let meeting = "";

    it("critères vérifiés ; un clic → place et créneau ; complet → liste d'attente ; aucun doublon", async () => {
      meeting = await create("recruiterA", { urgent: false });
      await publish("recruiterA", meeting);
      const refused = await call(
        "dan",
        "post",
        `candidate/speed-meetings/${meeting}/register`,
        409,
      );
      expect(refused["errors"]).toEqual([{ path: "criteria", code: "not_eligible" }]);
      expect((await act("alice", meeting, "register")).registration).toMatchObject({
        status: "CONFIRMED",
        slot: { index: 0 },
      });
      expect((await act("bob", meeting, "register")).registration?.slot?.index).toBe(1);
      expect((await act("fay", meeting, "register")).registration).toMatchObject({
        status: "WAITLISTED",
        waitlistPosition: 1,
        slot: null,
      });
      expect((await act("gus", meeting, "register")).registration?.waitlistPosition).toBe(2);
      // Second clic : sans effet (même créneau).
      expect((await act("alice", meeting, "register")).registration?.slot?.index).toBe(0);
      const view = await recruiterMeeting("recruiterA", meeting);
      expect([view.dashboard.confirmed, view.dashboard.waitlisted, view.placesLeft]).toEqual([
        2, 2, 0,
      ]);
    });

    it("désinscription : place libérée et attribuée au premier de la liste d'attente, notifié", async () => {
      expect((await act("alice", meeting, "unregister")).registration?.status).toBe("CANCELLED");
      expect((await detail("fay", meeting)).registration).toMatchObject({
        status: "CONFIRMED",
        slot: { index: 0 },
      });
      expect((await speedNotifications("fay", meeting)).map((n) => n.kind)).toEqual(["PROMOTED"]);
      expect((await detail("gus", meeting)).registration?.waitlistPosition).toBe(1);
      // Réinscription possible : liste d'attente (complet).
      expect((await act("alice", meeting, "register")).registration?.status).toBe("WAITLISTED");
      await call("hana", "post", `candidate/speed-meetings/${meeting}/unregister`, 404);
    });

    it("aucun surbooking, même en concurrence : 1 place, 4 inscriptions simultanées", async () => {
      const single = await create("recruiterA", { urgent: false, places: 1 });
      await publish("recruiterA", single);
      const responses = await Promise.all(
        (["alice", "bob", "fay", "gus"] as const).map((who) =>
          as(who, "post", `candidate/speed-meetings/${single}/register`),
        ),
      );
      expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200]);
      const statuses = responses.map(
        (response) =>
          (response.body as { speedMeeting: CandidateMeeting }).speedMeeting.registration?.status,
      );
      expect(statuses.filter((status) => status === "CONFIRMED")).toHaveLength(1);
      expect(statuses.filter((status) => status === "WAITLISTED")).toHaveLength(3);
      // Base : un créneau hors des places ou en double est refusé.
      const { rows } = await sql().query<{ id: string }>(
        "SELECT id FROM speed_meeting_registrations WHERE speed_meeting_id = $1 AND status = 'WAITLISTED' LIMIT 1",
        [single],
      );
      await expectViolation(
        sql().query(
          "UPDATE speed_meeting_registrations SET status = 'CONFIRMED', slot_index = 1, waitlisted_at = NULL WHERE id = $1",
          [rows[0]?.id],
        ),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query(
          "UPDATE speed_meeting_registrations SET status = 'CONFIRMED', slot_index = 0, waitlisted_at = NULL WHERE id = $1",
          [rows[0]?.id],
        ),
        SQLSTATE.unique,
      );
    });

    it("visibilité : inscription → profil « après candidature » visible de l'entreprise ; profil masqué : jamais", async () => {
      const items = await registrations("recruiterA", meeting);
      const gus = items.find((item) => item.candidate.firstName === "gus");
      expect(gus?.candidate.videoCvId).toBe(video.gus);
      await call("recruiterA", "get", `recruiter/candidates/${video.gus}`, 200);
      const hidden = await create("recruiterA", { urgent: false, access: "PUBLIC", criteria: {} });
      await publish("recruiterA", hidden);
      await act("hana", hidden, "register");
      const hana = (await registrations("recruiterA", hidden)).find(
        (item) => item.candidate.firstName === "hana",
      );
      expect(hana?.candidate.videoCvId).toBeNull();
      await call("recruiterA", "get", `recruiter/candidates/${video.hana}`, 404);
    });

    it("modification : horaires figés avec des inscrits ; places jamais sous les créneaux attribués", async () => {
      const moved = await call(
        "recruiterA",
        "put",
        `recruiter/speed-meetings/${meeting}`,
        409,
        meetingBody({
          urgent: false,
          startTime: "10:30",
        }),
      );
      expect(moved["errors"]).toEqual([{ path: "date", code: "has_registrations" }]);
      const below = await call(
        "recruiterA",
        "put",
        `recruiter/speed-meetings/${meeting}`,
        409,
        meetingBody({
          urgent: false,
          places: 1,
        }),
      );
      expect(below["errors"]).toEqual([{ path: "places", code: "below_confirmed" }]);
      const wider = (
        await call(
          "recruiterA",
          "put",
          `recruiter/speed-meetings/${meeting}`,
          200,
          meetingBody({
            urgent: false,
            title: "Titre modifié",
          }),
        )
      )["speedMeeting"] as { title: string };
      expect(wider.title).toBe("Titre modifié");
    });
  });

  describe("invitations (accès réservé aux invités) et accès public", () => {
    it("invitation individuelle ou collective, confirmation en un clic, refus, candidats ignorés", async () => {
      const meeting = await create("recruiterA", {
        access: "INVITATION",
        urgent: false,
        criteria: {},
      });
      await publish("recruiterA", meeting);
      await call("alice", "get", `candidate/speed-meetings/${meeting}`, 404);
      const result = await call(
        "recruiterA",
        "post",
        `recruiter/speed-meetings/${meeting}/invitations`,
        200,
        {
          videoCvIds: [video.alice, video.dan, video.hana, video.eve, UNKNOWN],
        },
      );
      expect(result["invited"]).toBe(2);
      expect(result["skipped"]).toEqual([
        { videoCvId: video.hana, reason: "not_visible" },
        { videoCvId: video.eve, reason: "not_visible" },
        { videoCvId: UNKNOWN, reason: "not_visible" },
      ]);
      expect((await speedNotifications("alice", meeting)).map((n) => n.kind)).toEqual([
        "INVITATION",
      ]);
      expect((await detail("alice", meeting)).registration).toMatchObject({
        status: "INVITED",
        invited: true,
      });
      expect((await act("alice", meeting, "register")).registration?.status).toBe("CONFIRMED");
      expect((await act("dan", meeting, "decline")).registration?.status).toBe("DECLINED");
      const again = await call(
        "recruiterA",
        "post",
        `recruiter/speed-meetings/${meeting}/invitations`,
        200,
        {
          videoCvIds: [video.dan, video.alice],
        },
      );
      expect(again["skipped"]).toEqual([
        { videoCvId: video.dan, reason: "declined" },
        { videoCvId: video.alice, reason: "already" },
      ]);
      // Non invité : accès refusé, même en connaissant l'identifiant.
      await call("bob", "post", `candidate/speed-meetings/${meeting}/register`, 404);
      await call("recruiterA", "post", `recruiter/speed-meetings/${meeting}/invitations`, 400, {
        videoCvIds: Array.from({ length: 51 }, () => UNKNOWN),
      });
    });

    it("accès public : inscription sans contrôle des critères (éligibilité affichée vraie)", async () => {
      const meeting = await create("recruiterA", { access: "PUBLIC", urgent: false });
      await publish("recruiterA", meeting);
      expect((await detail("dan", meeting)).eligible).toBe(true);
      expect((await act("dan", meeting, "register")).registration?.status).toBe("CONFIRMED");
    });
  });

  describe("rappels, salle d'attente, entretiens, décisions, tableau de bord", () => {
    let meeting = "";

    it("rappels automatiques avant l'ouverture et avant le créneau : une seule fois chacun", async () => {
      meeting = await create("recruiterA", { urgent: false, places: 3, criteria: {} });
      await publish("recruiterA", meeting);
      for (const who of ["alice", "bob", "fay"] as const) await act(who, meeting, "register");
      const startsAt = new Date((await recruiterMeeting("recruiterA", meeting)).startsAt);
      const reminders = app?.get(SpeedMeetingReminders);
      if (reminders === undefined) throw new Error("rappels indisponibles");
      // Les autres événements du test commencent à la même heure : contrôle par événement et par candidat.
      const kinds = async (who: Candidate) =>
        (await speedNotifications(who, meeting)).map((n) => n.kind);
      expect(await reminders.sendDue(new Date(startsAt.getTime() - 25 * 3_600_000))).toEqual({
        event: 0,
        slot: 0,
      });
      expect(
        (await reminders.sendDue(new Date(startsAt.getTime() - 23 * 3_600_000))).event,
      ).toBeGreaterThanOrEqual(3);
      for (const who of ["alice", "bob", "fay"] as const)
        expect(await kinds(who)).toEqual(["REMINDER_EVENT"]);
      expect(await reminders.sendDue(new Date(startsAt.getTime() - 23 * 3_600_000))).toEqual({
        event: 0,
        slot: 0,
      });
      // Créneau 0 (10:00) : rappel 15 minutes avant ; créneau 1 (10:10) : pas encore.
      await reminders.sendDue(new Date(startsAt.getTime() - 10 * 60_000));
      expect(await kinds("alice")).toEqual(["REMINDER_EVENT", "REMINDER_SLOT"]);
      expect(await kinds("bob")).toEqual(["REMINDER_EVENT"]);
    });

    it("ouverture : trop tôt refusée ; salle d'attente virtuelle et ordre de passage", async () => {
      const early = await call(
        "recruiterA",
        "post",
        `recruiter/speed-meetings/${meeting}/open`,
        409,
      );
      expect(early["errors"]).toEqual([{ path: "status", code: "too_early" }]);
      await call("alice", "post", `candidate/speed-meetings/${meeting}/check-in`, 409);
      await startSoon(meeting);
      expect(
        (
          (await call("recruiterA", "post", `recruiter/speed-meetings/${meeting}/open`, 200))[
            "speedMeeting"
          ] as {
            status: string;
          }
        ).status,
      ).toBe("LIVE");
      // Bouton « en direct » du fil : seulement les Speed Meetings en cours qui correspondent au candidat.
      const live = async (who: Candidate) =>
        (await call(who, "get", "candidate/speed-meetings/live-count", 200))["live"] as number;
      // Sans critère de métier : ouvert à tous les candidats joignables.
      expect(await live("alice")).toBe(1);
      expect(await live("dan")).toBe(1);
      expect(await live("eve")).toBe(0); // a bloqué l'entreprise
      // Restreint à une famille de métiers : hors du domaine du candidat, il ne compte plus.
      await sql().query("UPDATE speed_meetings SET occupation_id = $2 WHERE id = $1", [
        meeting,
        ref["TEST_FAM"],
      ]);
      expect(await live("alice")).toBe(1);
      expect(await live("dan")).toBe(0); // autre métier
      await sql().query("UPDATE speed_meetings SET occupation_id = NULL WHERE id = $1", [meeting]);
      await call("recruiterA", "get", "candidate/speed-meetings/live-count", 403);
      expect((await act("bob", meeting, "check-in")).registration?.queue).toEqual({
        position: 1,
        present: 1,
        interviewInProgress: false,
      });
      expect((await act("alice", meeting, "check-in")).registration?.queue).toMatchObject({
        position: 1,
        present: 2,
      });
      // Ordre de passage = créneaux : alice (0) avant bob (1).
      expect((await detail("bob", meeting)).registration?.queue?.position).toBe(2);
      expect((await detail("alice", meeting)).registration?.session).toBeNull();
    });

    it("appel : c'est votre tour (lien de visio révélé à l'appelé seulement) ; un entretien à la fois", async () => {
      const alice = await registrationOf("recruiterA", meeting, "alice");
      const bob = await registrationOf("recruiterA", meeting, "bob");
      const base = `recruiter/speed-meetings/${meeting}/registrations`;
      const outOfOrder = await call("recruiterA", "post", `${base}/${bob.id}/call`, 409);
      expect(outOfOrder["errors"]).toEqual([{ path: "attendance", code: "not_next" }]);
      // Visio intégrée côté entreprise (D-064) : seulement pour l'entretien en cours.
      const notYet = await call("recruiterA", "get", `${base}/${alice.id}/live`, 409);
      expect(notYet["errors"]).toEqual([{ path: "attendance", code: "not_in_interview" }]);
      await call("recruiterA", "post", `${base}/${alice.id}/call`, 200);
      expect((await call("recruiterA", "get", `${base}/${alice.id}/live`, 200))["live"]).toEqual({
        available: false,
        provider: null,
        room: null,
      });
      await call("recruiterB", "get", `${base}/${alice.id}/live`, 404);
      expect((await detail("alice", meeting)).registration).toMatchObject({
        attendance: "IN_INTERVIEW",
        session: { visioUrl: VISIO, live: { available: false, provider: null } },
      });
      expect((await detail("bob", meeting)).registration).toMatchObject({
        session: null,
        queue: { interviewInProgress: true },
      });
      expect((await speedNotifications("alice", meeting)).at(-1)?.kind).toBe("CALLED");
      const busy = await call("recruiterA", "post", `${base}/${bob.id}/call`, 409);
      expect(busy["errors"]).toEqual([{ path: "attendance", code: "interview_in_progress" }]);
      const early = await call("recruiterA", "put", `${base}/${bob.id}/decision`, 409, {
        decision: "HIRED",
      });
      expect(early["errors"]).toEqual([{ path: "attendance", code: "not_interviewed" }]);
      await call("recruiterA", "post", `${base}/${alice.id}/finish`, 200);
      await call("recruiterA", "post", `${base}/${bob.id}/call`, 200);
      await call("recruiterA", "post", `${base}/${bob.id}/finish`, 200);
      await call("alice", "post", `candidate/speed-meetings/${meeting}/unregister`, 409);
    });

    it("clôture : absents enregistrés ; décisions (présélection, retenu, refusé…) ; candidats notifiés", async () => {
      const closed = (
        await call("recruiterA", "post", `recruiter/speed-meetings/${meeting}/close`, 200)
      )["speedMeeting"] as RecruiterMeeting;
      expect(closed.status).toBe("ENDED");
      const fay = await registrationOf("recruiterA", meeting, "fay");
      expect(fay.attendance).toBe("NO_SHOW");
      const base = `recruiter/speed-meetings/${meeting}/registrations`;
      const decide = async (name: Candidate, decision: string) => {
        const row = await registrationOf("recruiterA", meeting, name);
        return call("recruiterA", "put", `${base}/${row.id}/decision`, 200, { decision });
      };
      await decide("alice", "HIRED");
      await decide("bob", "SHORTLISTED");
      await decide("fay", "REJECTED");
      await decide("bob", "FURTHER_INTERVIEW");
      await call("recruiterA", "put", `${base}/${fay.id}/decision`, 400, { decision: "MAYBE" });
      expect((await detail("alice", meeting)).registration?.decision).toBe("HIRED");
      expect(
        (await speedNotifications("bob", meeting)).filter((n) => n.kind === "DECISION"),
      ).toHaveLength(2);
      const dashboard = (await recruiterMeeting("recruiterA", meeting)).dashboard;
      expect(dashboard).toMatchObject({
        confirmed: 3,
        checkedIn: 2,
        inInterview: 0,
        done: 2,
        noShow: 1,
        decisions: { HIRED: 1, FURTHER_INTERVIEW: 1, REJECTED: 1, SHORTLISTED: 0, TO_REVIEW: 0 },
      });
      // « À revoir » : interne, jamais notifié.
      await decide("alice", "TO_REVIEW");
      expect((await detail("alice", meeting)).registration?.decision).toBeNull();
      expect((await registrationOf("recruiterA", meeting, "alice")).decision).toBe("TO_REVIEW");
      const personalFeed = await call("alice", "get", "candidate/speed-meetings?mine=true", 200);
      expect(JSON.stringify(personalFeed)).not.toContain("TO_REVIEW");
      expect((await recruiterMeeting("recruiterA", meeting)).dashboard.decisions["TO_REVIEW"]).toBe(
        1,
      );
      const exported = await call("alice", "get", "account/data-export", 200);
      expect(JSON.stringify(exported)).not.toContain("TO_REVIEW");
      expect(
        (await speedNotifications("alice", meeting)).filter((n) => n.kind === "DECISION"),
      ).toHaveLength(1);
      // Événement terminé : retiré du fil, toujours dans « mes inscriptions ».
      const feed = (await call("alice", "get", "candidate/speed-meetings", 200))["items"] as {
        id: string;
      }[];
      expect(feed.map((item) => item.id)).not.toContain(meeting);
      const mine = (await call("alice", "get", "candidate/speed-meetings?mine=true", 200))[
        "items"
      ] as {
        id: string;
      }[];
      expect(mine.map((item) => item.id)).toContain(meeting);
    });

    it("call order: no-show skips the first present candidate", async () => {
      const event = await create("recruiterA", { access: "PUBLIC", urgent: false });
      await publish("recruiterA", event);
      await act("alice", event, "register");
      await act("bob", event, "register");
      await startSoon(event);
      await call("recruiterA", "post", `recruiter/speed-meetings/${event}/open`, 200);
      await act("alice", event, "check-in");
      await act("bob", event, "check-in");
      const alice = await registrationOf("recruiterA", event, "alice");
      const bob = await registrationOf("recruiterA", event, "bob");
      const base = `recruiter/speed-meetings/${event}/registrations`;
      await call("recruiterA", "post", `${base}/${bob.id}/call`, 409);
      await call("recruiterA", "post", `${base}/${alice.id}/no-show`, 200);
      await call("recruiterA", "post", `${base}/${alice.id}/call`, 409);
      await call("recruiterA", "post", `${base}/${bob.id}/call`, 200);
      expect((await detail("alice", event)).registration?.attendance).toBe("NO_SHOW");
      expect((await detail("bob", event)).registration?.attendance).toBe("IN_INTERVIEW");
      await call("recruiterA", "post", `${base}/${bob.id}/finish`, 200);
      await call("recruiterA", "post", `recruiter/speed-meetings/${event}/close`, 200);
    });

    it("présentiel : présence enregistrée par l'entreprise, pas de salle d'attente virtuelle", async () => {
      const inPerson = await create("recruiterA", {
        urgent: false,
        mode: "IN_PERSON",
        visioUrl: null,
        address: "Siège, Casablanca",
        criteria: {},
      });
      await publish("recruiterA", inPerson);
      await act("bob", inPerson, "register");
      await startSoon(inPerson);
      await call("recruiterA", "post", `recruiter/speed-meetings/${inPerson}/open`, 200);
      const refused = await call(
        "bob",
        "post",
        `candidate/speed-meetings/${inPerson}/check-in`,
        409,
      );
      expect(refused["errors"]).toEqual([{ path: "mode", code: "in_person" }]);
      const bob = await registrationOf("recruiterA", inPerson, "bob");
      const checked = (
        await call(
          "recruiterA",
          "post",
          `recruiter/speed-meetings/${inPerson}/registrations/${bob.id}/check-in`,
          200,
        )
      )["registration"] as { attendance: string };
      expect(checked.attendance).toBe("CHECKED_IN");
      await call(
        "recruiterA",
        "post",
        `recruiter/speed-meetings/${inPerson}/registrations/${bob.id}/finish`,
        409,
      );
    });
  });

  describe("annulation, restriction, signalement", () => {
    it("annulation : motif obligatoire ; inscrits notifiés ; inscription close", async () => {
      const meeting = await create("recruiterA", { urgent: false, criteria: {} });
      await publish("recruiterA", meeting);
      await act("alice", meeting, "register");
      await call("recruiterA", "post", `recruiter/speed-meetings/${meeting}/cancel`, 400, {});
      const cancelled = (
        await call("recruiterA", "post", `recruiter/speed-meetings/${meeting}/cancel`, 200, {
          reason: "Poste pourvu.",
        })
      )["speedMeeting"] as RecruiterMeeting & { cancelReason: string };
      expect([cancelled.status, cancelled.cancelReason]).toEqual(["CANCELLED", "Poste pourvu."]);
      expect((await detail("alice", meeting)).registration?.status).toBe("CANCELLED");
      expect((await speedNotifications("alice", meeting)).map((n) => n.kind)).toEqual([
        "CANCELLED",
      ]);
      await call("alice", "post", `candidate/speed-meetings/${meeting}/register`, 404);
    });

    it("entreprise restreinte : création, publication, invitations refusées (403) ; événements retirés du fil", async () => {
      const meeting = await create("recruiterC", { urgent: false, criteria: {} });
      await publish("recruiterC", meeting);
      await call("admin", "post", `admin/companies/${companies.recruiterC}/restrict`, 200, {
        reason: "Contrôle en cours.",
      });
      for (const [method, path, body] of [
        ["post", "recruiter/speed-meetings", meetingBody()],
        ["post", `recruiter/speed-meetings/${meeting}/invitations`, { videoCvIds: [video.alice] }],
        ["post", `recruiter/speed-meetings/${meeting}/open`, undefined],
      ] as const) {
        const response = await call("recruiterC", method, path, 403, body as Json | undefined);
        expect(response["errors"]).toEqual([{ path: "company", code: "restricted" }]);
      }
      await call("alice", "get", `candidate/speed-meetings/${meeting}`, 404);
    });

    it("signalement d'un événement par le candidat ; jamais par l'entreprise", async () => {
      const meeting = await create("recruiterA", { urgent: false, access: "PUBLIC", criteria: {} });
      await publish("recruiterA", meeting);
      const report = await call("alice", "post", "candidate/reports", 201, {
        targetType: "SPEED_MEETING",
        targetId: meeting,
        category: "FRAUD",
      });
      expect(report["report"]).toMatchObject({ targetType: "SPEED_MEETING", status: "OPEN" });
      await call("recruiterA", "post", "recruiter/reports", 400, {
        targetType: "SPEED_MEETING",
        targetId: meeting,
        category: "SPAM",
      });
      await call("eve", "post", "candidate/reports", 404, {
        targetType: "SPEED_MEETING",
        targetId: meeting,
        category: "SPAM",
      });
    });
  });

  describe("consolidation (audit du 05/10/2026)", () => {
    const service = () => {
      const found = app?.get(SpeedMeetingsService);
      if (found === undefined) throw new Error("service indisponible");
      return found;
    };
    const statusOf = async (id: string) =>
      (
        await sql().query<{ status: string; opened_at: Date | null; published_at: Date | null }>(
          "SELECT status, opened_at, published_at FROM speed_meetings WHERE id = $1",
          [id],
        )
      ).rows[0];

    it("SM-4 : annulation d'un brouillon → 200 CANCELLED ; invariants de publication conservés", async () => {
      const draft = await create("recruiterA", { urgent: false, criteria: {} });
      const cancelled = (
        await call("recruiterA", "post", `recruiter/speed-meetings/${draft}/cancel`, 200, {
          reason: "Brouillon abandonné.",
        })
      )["speedMeeting"] as { status: string; publishedAt: string | null; cancelReason: string };
      expect([cancelled.status, cancelled.publishedAt, cancelled.cancelReason]).toEqual([
        "CANCELLED",
        null,
        "Brouillon abandonné.",
      ]);
      // Base : un événement publié, en cours ou terminé reste daté ; un brouillon jamais.
      await expectViolation(
        sql().query("UPDATE speed_meetings SET status = 'PUBLISHED' WHERE id = $1", [draft]),
        SQLSTATE.check,
      );
      const other = await create("recruiterA", { urgent: false, criteria: {} });
      await expectViolation(
        sql().query("UPDATE speed_meetings SET published_at = now() WHERE id = $1", [other]),
        SQLSTATE.check,
      );
    });

    it("SM-5 : clôture automatique après l'heure de fin ; absents et entretien en cours enregistrés", async () => {
      const unopened = await create("recruiterA", { urgent: false, criteria: {} });
      await publish("recruiterA", unopened);
      await act("alice", unopened, "register");
      const running = await create("recruiterA", { urgent: false, criteria: {} });
      await publish("recruiterA", running);
      await act("bob", running, "register");
      await startSoon(running);
      await call("recruiterA", "post", `recruiter/speed-meetings/${running}/open`, 200);
      await act("bob", running, "check-in");
      const bob = await registrationOf("recruiterA", running, "bob");
      await call(
        "recruiterA",
        "post",
        `recruiter/speed-meetings/${running}/registrations/${bob.id}/call`,
        200,
      );
      await sql().query(
        `UPDATE speed_meetings SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour'
         WHERE id = ANY($1::uuid[])`,
        [[unopened, running]],
      );
      expect(await service().closeExpired(new Date())).toBeGreaterThanOrEqual(2);
      expect(await statusOf(unopened)).toMatchObject({ status: "ENDED", opened_at: null });
      expect((await statusOf(running))?.status).toBe("ENDED");
      expect((await registrationOf("recruiterA", unopened, "alice")).attendance).toBe("NO_SHOW");
      expect((await registrationOf("recruiterA", running, "bob")).attendance).toBe("DONE");
      expect(await service().closeExpired(new Date())).toBe(0);
    });

    it("SM-6 : rappels jamais envoyés à un compte suspendu ni à un candidat qui a bloqué l'entreprise", async () => {
      const meeting = await create("recruiterA", { urgent: false, criteria: {} });
      await publish("recruiterA", meeting);
      for (const who of ["alice", "ivy", "jo"] as const) await act(who, meeting, "register");
      await call("admin", "post", `admin/users/${accounts.ivy.userId}/suspend`, 200, {
        reason: "Contrôle.",
      });
      await sql().query(
        "INSERT INTO blocks (candidate_user_id, company_id, blocked_by) VALUES ($1, $2, 'CANDIDATE')",
        [accounts.jo.userId, companies.recruiterA],
      );
      const startsAt = new Date((await recruiterMeeting("recruiterA", meeting)).startsAt);
      await app?.get(SpeedMeetingReminders).sendDue(new Date(startsAt.getTime() - 10 * 60_000));
      const kinds = async (who: Candidate) =>
        (await speedNotifications(who, meeting)).map((n) => n.kind).sort();
      // Les deux rappels sont créés dans la même transaction (même date) : ordre indifférent.
      expect(await kinds("alice")).toEqual(["REMINDER_EVENT", "REMINDER_SLOT"]);
      expect(await kinds("ivy")).toEqual([]);
      expect(await kinds("jo")).toEqual([]);
    });

    it("SM-8 : isolation entre entreprises (événement, inscriptions, déroulement, décision) → 404", async () => {
      const meeting = await create("recruiterA", { urgent: false, criteria: {} });
      await publish("recruiterA", meeting);
      await act("alice", meeting, "register");
      const alice = await registrationOf("recruiterA", meeting, "alice");
      const own = await create("recruiterB", { urgent: false, criteria: {} });
      const base = `recruiter/speed-meetings/${meeting}`;
      for (const [method, path, body] of [
        ["get", base, undefined],
        ["put", base, meetingBody({ urgent: false })],
        ["post", `${base}/publish`, undefined],
        ["post", `${base}/cancel`, { reason: "Motif." }],
        ["post", `${base}/invitations`, { videoCvIds: [video.bob] }],
        ["get", `${base}/registrations`, undefined],
        ["post", `${base}/registrations/${alice.id}/check-in`, undefined],
        ["put", `${base}/registrations/${alice.id}/decision`, { decision: "HIRED" }],
        // Inscription de A sous l'événement de B : jamais atteinte.
        ["post", `recruiter/speed-meetings/${own}/registrations/${alice.id}/check-in`, undefined],
        [
          "put",
          `recruiter/speed-meetings/${own}/registrations/${alice.id}/decision`,
          { decision: "HIRED" },
        ],
      ] as const) {
        await call("recruiterB", method, path, 404, body as Json | undefined);
      }
      expect((await registrationOf("recruiterA", meeting, "alice")).attendance).toBe("NONE");
    });

    it("appel : ignore les absents, suspendus et bloqués, puis respecte les créneaux", async () => {
      const meeting = await create("recruiterA", { urgent: false, places: 5, criteria: {} });
      await publish("recruiterA", meeting);
      for (const who of ["alice", "bob", "fay", "gus", "dan"] as const)
        await act(who, meeting, "register");
      await startSoon(meeting);
      await call("recruiterA", "post", `recruiter/speed-meetings/${meeting}/open`, 200);
      for (const who of ["bob", "fay", "gus", "dan"] as const) await act(who, meeting, "check-in");
      const base = `recruiter/speed-meetings/${meeting}/registrations`;
      const gus = await registrationOf("recruiterA", meeting, "gus");
      const dan = await registrationOf("recruiterA", meeting, "dan");
      try {
        await sql().query(
          "UPDATE users SET status = 'SUSPENDED', suspended_at = now(), suspension_reason = 'TEST ordre appel' WHERE id = $1",
          [accounts.bob.userId],
        );
        await sql().query(
          "INSERT INTO blocks (candidate_user_id, company_id, blocked_by) VALUES ($1, $2, 'CANDIDATE')",
          [accounts.fay.userId, companies.recruiterA],
        );
        const rejected = await call("recruiterA", "post", `${base}/${dan.id}/call`, 409);
        expect(rejected["errors"]).toEqual([{ path: "attendance", code: "not_next" }]);
        expect((await registrationOf("recruiterA", meeting, "dan")).attendance).toBe("CHECKED_IN");
        await call("recruiterA", "post", `${base}/${gus.id}/call`, 200);
        await call("recruiterA", "post", `${base}/${gus.id}/finish`, 200);
        await call("recruiterA", "post", `${base}/${dan.id}/call`, 200);
      } finally {
        await sql().query(
          "UPDATE users SET status = 'ACTIVE', suspended_at = NULL, suspension_reason = NULL WHERE id = $1",
          [accounts.bob.userId],
        );
        await sql().query("DELETE FROM blocks WHERE candidate_user_id = $1 AND company_id = $2", [
          accounts.fay.userId,
          companies.recruiterA,
        ]);
      }
    });

    it("SM-9 : inscriptions paginées sans doublon ni saut, dans l'ordre de passage ; filtre par statut", async () => {
      const meeting = await create("recruiterA", { urgent: false, places: 3, criteria: {} });
      await publish("recruiterA", meeting);
      for (const who of ["alice", "bob", "fay", "gus", "dan"] as const)
        await act(who, meeting, "register");
      await call("recruiterA", "post", `recruiter/speed-meetings/${meeting}/invitations`, 200, {
        videoCvIds: [video.carol],
      });
      const names: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string = `?limit=2${cursor === null ? "" : `&cursor=${cursor}`}`;
        const page = (await call(
          "recruiterA",
          "get",
          `recruiter/speed-meetings/${meeting}/registrations${query}`,
          200,
        )) as {
          items: { candidate: { firstName: string } }[];
          nextCursor: string | null;
        };
        expect(page.items.length).toBeLessThanOrEqual(2);
        names.push(...page.items.map((item) => item.candidate.firstName));
        cursor = page.nextCursor;
      } while (cursor !== null);
      expect(names).toEqual(["alice", "bob", "fay", "gus", "dan", "carol"]);
      const waitlist = (
        await call(
          "recruiterA",
          "get",
          `recruiter/speed-meetings/${meeting}/registrations?status=WAITLISTED`,
          200,
        )
      )["items"] as { candidate: { firstName: string }; waitlistPosition: number }[];
      expect(waitlist.map((item) => [item.candidate.firstName, item.waitlistPosition])).toEqual([
        ["gus", 1],
        ["dan", 2],
      ]);
      await call(
        "recruiterA",
        "get",
        `recruiter/speed-meetings/${meeting}/registrations?cursor=abc`,
        400,
      );
      await call(
        "recruiterA",
        "get",
        `recruiter/speed-meetings/${meeting}/registrations?limit=51`,
        400,
      );
    });

    it("SM-10 : retrait par la modération, motif obligatoire, journal en ajout seulement, notifications", async () => {
      const meeting = await create("recruiterA", { urgent: false, criteria: {} });
      await publish("recruiterA", meeting);
      await act("alice", meeting, "register");
      await call("alice", "post", "candidate/reports", 201, {
        targetType: "SPEED_MEETING",
        targetId: meeting,
        category: "FRAUD",
      });
      for (const who of ["alice", "recruiterA"] as const) {
        await call(who, "post", `admin/speed-meetings/${meeting}/remove`, 403, {
          reason: "Motif.",
        });
      }
      await call("moderator", "post", `admin/speed-meetings/${meeting}/remove`, 400, {});
      const before = (await call("moderator", "get", `admin/speed-meetings/${meeting}`, 200))[
        "speedMeeting"
      ] as {
        openReports: number;
        history: unknown[];
      };
      expect([before.openReports, before.history.length]).toEqual([1, 0]);
      const removed = (
        await call("moderator", "post", `admin/speed-meetings/${meeting}/remove`, 200, {
          reason: "Annonce trompeuse.",
        })
      )["speedMeeting"] as {
        status: string;
        removal: { reason: string } | null;
        history: { decision: string; reason: string; moderatorRole: string }[];
      };
      expect(removed.status).toBe("REMOVED");
      expect(removed.removal?.reason).toBe("Annonce trompeuse.");
      expect(removed.history).toEqual([
        expect.objectContaining({
          decision: "REMOVE",
          reason: "Annonce trompeuse.",
          moderatorRole: "MODERATOR",
        }),
      ]);
      expect((await detail("alice", meeting)).registration?.status).toBe("CANCELLED");
      expect((await speedNotifications("alice", meeting)).map((n) => n.kind)).toEqual([
        "CANCELLED",
      ]);
      const { rows } = await sql().query<{ kind: string }>(
        `SELECT data ->> 'kind' AS kind FROM notifications WHERE user_id = $1 AND speed_meeting_id = $2`,
        [accounts.recruiterA.userId, meeting],
      );
      expect(rows.map((row) => row.kind)).toEqual(["REMOVED"]);
      expect((await recruiterMeeting("recruiterA", meeting)) as unknown).toMatchObject({
        status: "REMOVED",
        removal: { reason: "Annonce trompeuse." },
      });
      const feed = (await call("bob", "get", "candidate/speed-meetings", 200))["items"] as {
        id: string;
      }[];
      expect(feed.map((item) => item.id)).not.toContain(meeting);
      await call("moderator", "post", `admin/speed-meetings/${meeting}/remove`, 409, {
        reason: "Encore.",
      });
      const draft = await create("recruiterA", { urgent: false, criteria: {} });
      await call("admin", "post", `admin/speed-meetings/${draft}/remove`, 409, {
        reason: "Motif.",
      });
      await call("admin", "get", `admin/speed-meetings/${UNKNOWN}`, 404);
      await expectViolation(
        sql().query(
          "UPDATE moderation_decisions SET reason = 'x' WHERE object_type = 'SPEED_MEETING'",
        ),
        SQLSTATE.check,
      );
      await expectViolation(
        sql().query("UPDATE speed_meetings SET removal_reason = NULL WHERE id = $1", [meeting]),
        SQLSTATE.check,
      );
    });

    it("espace de l'entreprise (§7.1, §9.4) : fiche publique, offres ouvertes, événements visibles", async () => {
      const job = (
        await call("recruiterA", "post", "recruiter/jobs", 201, {
          title: "Offre ouverte",
          description: "D.",
          occupationId: ref["TEST_DEV"],
          cityId: ref["TEST_CASA"],
          contractTypeId: ref["TEST_CDI"],
        })
      )["job"] as { id: string };
      await call("recruiterA", "post", `recruiter/jobs/${job.id}/publish`, 200);
      const draft = (
        await call("recruiterA", "post", "recruiter/jobs", 201, {
          title: "Offre brouillon",
          description: "D.",
        })
      )["job"] as { id: string };
      const space = (await call("bob", "get", `candidate/companies/${companies.recruiterA}`, 200))[
        "company"
      ] as {
        name: string;
        verified: boolean;
        jobs: { total: number; items: { id: string }[] };
        speedMeetings: { total: number; items: { id: string; status: string; access: string }[] };
      } & Json;
      expect([space.name, space.verified]).toEqual(["Entreprise recruiterA", true]);
      expect(space.jobs.items.map((item) => item.id)).toContain(job.id);
      expect(space.jobs.items.map((item) => item.id)).not.toContain(draft.id);
      expect(space.jobs.total).toBe(space.jobs.items.length);
      expect(space.speedMeetings.items.length).toBeGreaterThan(0);
      expect(
        space.speedMeetings.items.every((item) => ["PUBLISHED", "LIVE"].includes(item.status)),
      ).toBe(true);
      // Événement réservé aux invités : visible du seul candidat invité.
      expect(space.speedMeetings.items.some((item) => item.access === "INVITATION")).toBe(false);
      const invitedView = (
        await call("alice", "get", `candidate/companies/${companies.recruiterA}`, 200)
      )["company"] as { speedMeetings: { items: { access: string }[] } };
      expect(invitedView.speedMeetings.items.some((item) => item.access === "INVITATION")).toBe(
        true,
      );
      // Jamais le représentant ni ses coordonnées.
      expect(JSON.stringify(space)).not.toMatch(/professional|representative|recruitera\.pro/i);
      await call("bob", "get", `candidate/companies/${companies.recruiterA}/logo`, 404);
    });

    it("espace de l'entreprise : refusée ou restreinte, bloquée, inconnue → 404 ; rôles", async () => {
      await call("bob", "get", `candidate/companies/${companies.recruiterC}`, 404);
      await call("eve", "get", `candidate/companies/${companies.recruiterA}`, 404);
      await call("bob", "get", `candidate/companies/${UNKNOWN}`, 404);
      await call("bob", "get", "candidate/companies/pas-un-uuid", 400);
      await call("recruiterA", "get", `candidate/companies/${companies.recruiterA}`, 403);
      await request(server()).get(`/v1/candidate/companies/${companies.recruiterA}`).expect(401);
      // Entreprise non vérifiée : visible, marquée non vérifiée.
      const unverified = (
        await call("bob", "get", `candidate/companies/${companies.recruiterB}`, 200)
      )["company"] as { verified: boolean };
      expect(unverified.verified).toBe(false);
      await call("admin", "post", `admin/companies/${companies.recruiterB}/reject`, 200, {
        reason: "Dossier refusé.",
      });
      await call("bob", "get", `candidate/companies/${companies.recruiterB}`, 404);
    });
  });

  describe("recommandations au candidat (compatibilité avec le CV structuré, §8)", () => {
    type Recommended = {
      items: {
        speedMeeting: { id: string };
        match: { score: number; reasons: { kind: string; criterion: string }[] };
      }[];
    };
    const recommended = async (who: Candidate) =>
      (await call(who, "get", "candidate/speed-meetings/recommended", 200)) as Recommended;
    let cooking = "";
    let developers = "";

    it("classés par compatibilité, avec l'explication ; critères non remplis : jamais recommandé", async () => {
      // Scénario isolé : les Speed Meetings des scénarios précédents sont annulés.
      await sql().query(
        `UPDATE speed_meetings SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'Fin de scénario.'
         WHERE status IN ('PUBLISHED', 'LIVE')`,
      );
      // Ouvert à tous, cuisine : dan (cuisinier) très compatible, alice (développeuse) moins.
      cooking = await create("recruiterA", {
        access: "PUBLIC",
        urgent: false,
        criteria: {
          occupationId: ref["TEST_FAM_FOOD"],
          regionId: null,
          minExperienceYears: null,
          skillIds: [],
          availableByEvent: false,
        },
      });
      await publish("recruiterA", cooking);
      // Sur inscription, développement (critères par défaut) : alice éligible et très compatible ; dan non éligible.
      developers = await create("recruiterA", { urgent: false });
      await publish("recruiterA", developers);

      const alice = await recommended("alice");
      expect(alice.items.map((item) => item.speedMeeting.id)).toEqual([developers, cooking]);
      const [first, second] = alice.items;
      expect(first?.match.score).toBeGreaterThan(second?.match.score ?? 100);
      expect(first?.match.reasons.some((reason) => reason.kind === "STRENGTH")).toBe(true);
      expect(second?.match.reasons.some((reason) => reason.criterion === "occupation")).toBe(true);

      const dan = await recommended("dan");
      expect(dan.items.map((item) => item.speedMeeting.id)).toEqual([cooking]);
      expect(dan.items[0]?.match.score).toBeGreaterThan(second?.match.score ?? 100);
    });

    it("entreprise bloquée par le candidat : jamais recommandé ; rôles et session", async () => {
      expect((await recommended("eve")).items).toEqual([]);
      await call("recruiterA", "get", "candidate/speed-meetings/recommended", 403);
      await request(server()).get("/v1/candidate/speed-meetings/recommended").expect(401);
    });
  });
});
