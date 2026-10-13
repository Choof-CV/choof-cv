import { createHmac } from "node:crypto";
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
import { CandidateMediaService } from "../../src/candidate-profile/candidate-media.service.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { createTestApp, testConfig } from "../helpers.js";
import { LIVE_PROVIDER, LiveKitProvider } from "../../src/speed-meetings/live-provider.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";
import { ObservedStorage } from "./observed-storage.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Invitations du recruteur vers le candidat (Lot 3.I) : API + PostgreSQL 18.6 + stockage S3 (SeaweedFS) JETABLES.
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
}
type Candidate = "alice" | "bob" | "carol" | "dave" | "erin" | "fanny";
type Recruiter = "recruiterA" | "recruiterB" | "rookie";
type Name = Candidate | Recruiter;
type Method = "get" | "post" | "put" | "delete";
type Body = Record<string, unknown>;
interface Invitation {
  id: string;
  kind: string;
  status: string;
  applicationId: string | null;
  candidate?: { firstName: string; videoCvId: string | null } | null;
  answer: string | null;
  canApply?: boolean;
  [key: string]: unknown;
}
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const FUTURE = () => new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

describe("invitations recruteur → candidat (API + PostgreSQL + S3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let storage: ObservedStorage | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const video = {} as Record<Candidate, string>;
  const jobs: Record<string, string> = {};
  /** Toutes les réponses JSON reçues : contrôle final « aucune coordonnée ». */
  const seen: string[] = [];
  /** Limite quotidienne posée par la migration (valeur provisoire, O-046). */
  let migratedLimit: unknown;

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
  /** Appel attendu au statut donné ; le corps est conservé pour le contrôle des coordonnées. */
  const call = async (
    who: Name,
    method: Method,
    path: string,
    status: number,
    body?: Body,
  ): Promise<Record<string, unknown>> => {
    const test = as(who, method, path);
    const response = await (body === undefined ? test : test.send(body)).expect(status);
    seen.push(JSON.stringify(response.body));
    return response.body as Record<string, unknown>;
  };
  const errors = (body: Record<string, unknown>) => body["errors"];
  const invite = (who: Recruiter, candidate: Candidate, jobKey: string, status = 201) =>
    call(who, "post", "recruiter/invitations", status, {
      videoCvId: video[candidate],
      jobOfferId: jobs[jobKey],
    });
  const invitationOf = (body: Record<string, unknown>) => body["invitation"] as Invitation;
  const candidateList = async (who: Candidate, query = "") =>
    (await call(who, "get", `candidate/invitations${query}`, 200))["items"] as Invitation[];
  const recruiterList = async (who: Recruiter, query = "") =>
    (await call(who, "get", `recruiter/invitations${query}`, 200))["items"] as Invitation[];
  // Visio intégrée (D-064) : clés LiveKit de TEST, aucun serveur contacté (seuls les jetons sont produits).
  const LIVE_SECRET = "secret-de-test-livekit-0123456789abcdef";
  const live = new LiveKitProvider({
    url: "wss://live.example.test",
    apiKey: "APItest",
    apiSecret: LIVE_SECRET,
  });
  const futureInterview = (extra: Body = {}) => ({
    mode: "PHONE",
    scheduledAt: FUTURE(),
    ...extra,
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
  const insert = async (table: string, values: Record<string, unknown>) => {
    const columns = Object.keys(values);
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    ref[String(values["code"])] = rows[0]?.id ?? "";
  };
  /** Profil et CV vidéo (publié ou non) d'un candidat, par les routes réelles. */
  const candidate = async (who: Candidate, visibility: string, publish: boolean) => {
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
    if (publish) await as(who, "post", `candidate/video-cvs/${video[who]}/publish`).expect(200);
  };
  /** Offre d'une entreprise, puis transitions de cycle de vie (Lot 3.G). */
  const job = async (key: string, who: Recruiter, steps: string[] = ["publish"]) => {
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
    for (const step of steps) {
      await as(who, "post", `recruiter/jobs/${jobs[key]}/${step}`).expect(200);
    }
  };
  const applyTo = async (who: Candidate, jobKey: string) =>
    (
      (
        await call(who, "post", "candidate/applications", 201, {
          jobOfferId: jobs[jobKey],
          videoCvId: video[who],
        })
      )["application"] as { id: string }
    ).id;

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
        { token: LIVE_PROVIDER, value: live },
      ],
    });
    for (const who of ["alice", "bob", "carol", "dave", "erin", "fanny"] as const) {
      accounts[who] = await signUp(`${who}.invitations@example.com`, "CANDIDATE");
    }
    for (const who of ["recruiterA", "recruiterB", "rookie"] as const) {
      accounts[who] = await signUp(`${who.toLowerCase()}.invitations@example.com`, "RECRUITER");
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

    // Entreprises A et B ; « rookie » n'a pas d'entreprise.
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

    await candidate("alice", "VISIBLE", true);
    await candidate("bob", "VISIBLE", true);
    await candidate("carol", "HIDDEN", true);
    await candidate("dave", "ON_APPLICATION_ONLY", true);
    await candidate("erin", "VISIBLE", false);
    await candidate("fanny", "VISIBLE", true);

    for (const key of ["a1", "a2", "a3", "a4"]) await job(key, "recruiterA");
    await job("aPaused", "recruiterA", ["publish", "pause"]);
    await job("aClosed", "recruiterA", ["publish", "close"]);
    await job("aDraft", "recruiterA", []);
    for (const key of ["b1", "b2"]) await job(key, "recruiterB");

    // Limite quotidienne levée pour les scénarios (contrôlée à part, plus bas).
    migratedLimit = (await sql().query("SELECT daily_invitation_limit FROM recruiter_settings"))
      .rows[0];
    await sql().query("UPDATE recruiter_settings SET daily_invitation_limit = NULL");
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("accès", () => {
    it("recruteur : 401 sans session, 403 candidat, 409 company.required sans entreprise", async () => {
      const routes: [Method, string, Body?][] = [
        ["post", "recruiter/invitations", { videoCvId: UNKNOWN, jobOfferId: UNKNOWN }],
        ["post", `recruiter/applications/${UNKNOWN}/interview-invitations`, futureInterview()],
        ["post", `recruiter/applications/${UNKNOWN}/info-requests`, { question: "Question ?" }],
        ["get", "recruiter/invitations"],
        ["get", `recruiter/invitations/${UNKNOWN}`],
        ["post", `recruiter/invitations/${UNKNOWN}/cancel`],
      ];
      for (const [method, path, body] of routes) {
        await request(server())[method](`/v1/${path}`).send(body).expect(401);
        await as("alice", method, path).send(body).expect(403);
        const rookie = await as("rookie", method, path).send(body).expect(409);
        expect(rookie.body.errors, path).toEqual([{ path: "company", code: "required" }]);
      }
    });

    it("candidat : 401 sans session, 403 recruteur", async () => {
      const routes: [Method, string, Body?][] = [
        ["get", "candidate/invitations"],
        ["get", `candidate/invitations/${UNKNOWN}`],
        ["post", `candidate/invitations/${UNKNOWN}/accept`],
        ["post", `candidate/invitations/${UNKNOWN}/decline`],
        ["post", `candidate/invitations/${UNKNOWN}/answer`, { answer: "Réponse" }],
      ];
      for (const [method, path, body] of routes) {
        await request(server())[method](`/v1/${path}`).send(body).expect(401);
        await as("recruiterA", method, path).send(body).expect(403);
        await as("alice", method, path)
          .send(body)
          .expect(path.endsWith("invitations") ? 200 : 404);
      }
    });

    it("identifiants de compte forgés refusés (corps et paramètres stricts)", async () => {
      for (const forged of ["candidateId", "companyId", "recruiterId", "userId"]) {
        const body = await call("recruiterA", "post", "recruiter/invitations", 400, {
          videoCvId: video.alice,
          jobOfferId: jobs["a1"],
          [forged]: accounts.bob.userId,
        });
        expect(errors(body)).toEqual([{ path: "", code: "unrecognized_keys" }]);
        await as("recruiterA", "get", `recruiter/invitations?${forged}=${UNKNOWN}`).expect(400);
        await as("alice", "get", `candidate/invitations?${forged}=${UNKNOWN}`).expect(400);
      }
      await as("recruiterA", "post", `recruiter/applications/${UNKNOWN}/info-requests`)
        .send({ question: "Q ?", candidateId: UNKNOWN })
        .expect(400);
      expect((await sql().query("SELECT 1 FROM invitations")).rowCount).toBe(0);
    });
  });

  describe("inviter à postuler (APPLY)", () => {
    it("règle de visibilité du fil : masqué, « après candidature » sans candidature, vidéo non publiée → refusés", async () => {
      for (const who of ["carol", "dave", "erin"] as const) {
        const body = await invite("recruiterA", who, "a1", 400);
        expect(errors(body), who).toEqual([{ path: "videoCvId", code: "not_found" }]);
      }
      const unknown = await call("recruiterA", "post", "recruiter/invitations", 400, {
        videoCvId: UNKNOWN,
        jobOfferId: jobs["a1"],
      });
      expect(errors(unknown)).toEqual([{ path: "videoCvId", code: "not_found" }]);
    });

    it("offre : en pause, clôturée, brouillon → job_unavailable ; d'une autre entreprise ou inconnue → not_found", async () => {
      for (const key of ["aPaused", "aClosed", "aDraft"]) {
        expect(errors(await invite("recruiterA", "alice", key, 409)), key).toEqual([
          { path: "jobOfferId", code: "job_unavailable" },
        ]);
      }
      expect(errors(await invite("recruiterA", "alice", "b1", 400))).toEqual([
        { path: "jobOfferId", code: "not_found" },
      ]);
      const unknown = await call("recruiterA", "post", "recruiter/invitations", 400, {
        videoCvId: video.alice,
        jobOfferId: UNKNOWN,
      });
      expect(errors(unknown)).toEqual([{ path: "jobOfferId", code: "not_found" }]);
      expect((await sql().query("SELECT 1 FROM invitations")).rowCount).toBe(0);
    });

    let aliceInvitation = "";
    let aliceApplication = "";

    it("APPLY → ACCEPTED → candidature 3.F : référence conservée, médias figés", async () => {
      const sent = invitationOf(
        await call("recruiterA", "post", "recruiter/invitations", 201, {
          videoCvId: video.alice,
          jobOfferId: jobs["a1"],
          message: "Votre profil nous intéresse.",
        }),
      );
      aliceInvitation = sent.id;
      expect(sent).toMatchObject({
        kind: "APPLY",
        status: "PENDING",
        job: { id: jobs["a1"], title: "Offre a1" },
        applicationId: null,
        candidate: { firstName: "alice", lastName: "Test", videoCvId: video.alice },
        message: "Votre profil nous intéresse.",
        interview: null,
        canCancel: true,
      });
      const { rows } = await sql().query(
        "SELECT company_id, recruiter_user_id, candidate_user_id FROM invitations WHERE id = $1",
        [aliceInvitation],
      );
      expect(rows[0]).toMatchObject({
        recruiter_user_id: accounts.recruiterA.userId,
        candidate_user_id: accounts.alice.userId,
      });

      const [listed] = await candidateList("alice");
      expect(listed).toMatchObject({
        id: aliceInvitation,
        kind: "APPLY",
        status: "PENDING",
        job: { id: jobs["a1"], company: { name: "Entreprise A" }, availability: "OPEN" },
        canAccept: true,
        canDecline: true,
        canAnswer: false,
        canApply: false,
      });

      const accepted = invitationOf(
        await call("alice", "post", `candidate/invitations/${aliceInvitation}/accept`, 200),
      );
      expect(accepted).toMatchObject({ status: "ACCEPTED", canApply: true, canAccept: false });
      expect(accepted["respondedAt"]).toEqual(expect.any(String));
      // Idempotent ; refuser après avoir accepté : impossible.
      await call("alice", "post", `candidate/invitations/${aliceInvitation}/accept`, 200);
      expect(
        errors(
          await call("alice", "post", `candidate/invitations/${aliceInvitation}/decline`, 409),
        ),
      ).toEqual([{ path: "status", code: "not_pending" }]);

      // « Postuler » : parcours de candidature du Lot 3.F, inchangé.
      aliceApplication = await applyTo("alice", "a1");
      const row = await sql().query<{
        invitation_id: string;
        video_key: string;
        video_sha256: string;
        thumbnail_key: string;
      }>(
        "SELECT invitation_id, video_key, video_sha256, thumbnail_key FROM applications WHERE id = $1",
        [aliceApplication],
      );
      const current = await sql().query(
        "SELECT video_key, video_sha256, thumbnail_key FROM video_cvs WHERE id = $1",
        [video.alice],
      );
      expect(row.rows[0]).toEqual({ invitation_id: aliceInvitation, ...current.rows[0] });

      const after = invitationOf(
        await call("alice", "get", `candidate/invitations/${aliceInvitation}`, 200),
      );
      expect(after).toMatchObject({
        status: "ACCEPTED",
        applicationId: aliceApplication,
        canApply: false,
        job: { application: { id: aliceApplication, status: "SENT" } },
      });
      const seenByCompany = invitationOf(
        await call("recruiterA", "get", `recruiter/invitations/${aliceInvitation}`, 200),
      );
      expect(seenByCompany).toMatchObject({
        applicationId: aliceApplication,
        applicationStatus: "SENT",
        canCancel: false,
      });
      const linked = await recruiterList("recruiterA", `?applicationId=${aliceApplication}`);
      expect(linked.map((item) => item.id)).toEqual([aliceInvitation]);
    });

    it("invitation doublon refusée ; candidature existante refusée", async () => {
      await invite("recruiterA", "bob", "a2");
      expect(errors(await invite("recruiterA", "bob", "a2", 409))).toEqual([
        { path: "jobOfferId", code: "already_invited" },
      ]);
      expect(errors(await invite("recruiterA", "alice", "a1", 409))).toEqual([
        { path: "jobOfferId", code: "already_applied" },
      ]);
      const { rows } = await sql().query<{ n: number }>(
        "SELECT count(*)::int AS n FROM invitations WHERE candidate_user_id = $1 AND job_offer_id = $2",
        [accounts.bob.userId, jobs["a2"]],
      );
      expect(rows[0]?.n).toBe(1);
    });

    it("postuler directement avec une invitation en attente : l'invitation est acceptée et rattachée", async () => {
      const [pending] = await candidateList("bob", "?status=PENDING");
      expect(pending).toMatchObject({ kind: "APPLY", job: { id: jobs["a2"] } });
      const application = await applyTo("bob", "a2");
      const linked = invitationOf(
        await call("bob", "get", `candidate/invitations/${pending?.id ?? ""}`, 200),
      );
      expect(linked).toMatchObject({ status: "ACCEPTED", applicationId: application });
      const { rows } = await sql().query("SELECT invitation_id FROM applications WHERE id = $1", [
        application,
      ]);
      expect(rows[0]).toEqual({ invitation_id: pending?.id });
    });

    it("« visible uniquement après candidature » : invitable par l'entreprise ayant reçu sa candidature seulement", async () => {
      await applyTo("dave", "a3");
      const sent = invitationOf(await invite("recruiterA", "dave", "a4"));
      expect(sent.candidate).toMatchObject({ firstName: "dave", videoCvId: video.dave });
      expect(errors(await invite("recruiterB", "dave", "b1", 400))).toEqual([
        { path: "videoCvId", code: "not_found" },
      ]);
    });
  });

  describe("entretien (INTERVIEW) et demande d'information (INFO_REQUEST)", () => {
    const bobApplication = async () =>
      (
        await sql().query<{ id: string }>(
          "SELECT id FROM applications WHERE user_id = $1 AND job_offer_id = $2",
          [accounts.bob.userId, jobs["a2"]],
        )
      ).rows[0]?.id ?? "";

    it("candidature d'une autre entreprise : inaccessible (404), rien n'est créé", async () => {
      const application = await bobApplication();
      await call(
        "recruiterB",
        "post",
        `recruiter/applications/${application}/interview-invitations`,
        404,
        futureInterview(),
      );
      await call("recruiterB", "post", `recruiter/applications/${application}/info-requests`, 404, {
        question: "Question ?",
      });
      await call(
        "recruiterA",
        "post",
        `recruiter/applications/${UNKNOWN}/interview-invitations`,
        404,
        futureInterview(),
      );
      const { rows } = await sql().query<{ n: number }>(
        "SELECT count(*)::int AS n FROM invitations WHERE application_id = $1",
        [application],
      );
      expect(rows[0]?.n).toBe(0);
    });

    it("entretien : présentiel avec lieu, date future à moins d'un an ; modalité inconnue refusée", async () => {
      const path = `recruiter/applications/${await bobApplication()}/interview-invitations`;
      expect(
        errors(await call("recruiterA", "post", path, 400, futureInterview({ mode: "ON_SITE" }))),
      ).toEqual([{ path: "details", code: "custom" }]);
      expect(
        errors(
          await call("recruiterA", "post", path, 400, futureInterview({ mode: "VIDEO_IN_APP" })),
        ),
      ).toEqual([{ path: "mode", code: "invalid_value" }]);
      expect(
        errors(
          await call(
            "recruiterA",
            "post",
            path,
            400,
            futureInterview({ scheduledAt: new Date(Date.now() - 60_000).toISOString() }),
          ),
        ),
      ).toEqual([{ path: "scheduledAt", code: "past" }]);
      expect(
        errors(
          await call(
            "recruiterA",
            "post",
            path,
            400,
            futureInterview({
              scheduledAt: new Date(Date.now() + 400 * 24 * 3600 * 1000).toISOString(),
            }),
          ),
        ),
      ).toEqual([{ path: "scheduledAt", code: "too_far" }]);
    });

    it("entretien : envoyé, doublon refusé, accepté ; le statut de la candidature ne change pas (O-039)", async () => {
      const application = await bobApplication();
      const before = (await call("bob", "get", `candidate/applications/${application}`, 200))[
        "application"
      ] as { status: string };
      const sent = invitationOf(
        await call(
          "recruiterA",
          "post",
          `recruiter/applications/${application}/interview-invitations`,
          201,
          futureInterview({ mode: "ON_SITE", details: "Agence centre, 2e étage" }),
        ),
      );
      expect(sent).toMatchObject({
        kind: "INTERVIEW",
        status: "PENDING",
        applicationId: application,
        interview: { mode: "ON_SITE", details: "Agence centre, 2e étage" },
      });
      expect(
        errors(
          await call(
            "recruiterA",
            "post",
            `recruiter/applications/${application}/interview-invitations`,
            409,
            futureInterview(),
          ),
        ),
      ).toEqual([{ path: "application", code: "already_invited" }]);
      expect(
        invitationOf(await call("bob", "post", `candidate/invitations/${sent.id}/accept`, 200)),
      ).toMatchObject({ status: "ACCEPTED", canApply: false });
      const after = (await call("bob", "get", `candidate/applications/${application}`, 200))[
        "application"
      ] as { status: string };
      expect(after.status).toBe(before.status);
    });

    it("entretien vidéo (§9.3) : salle réservée aux deux participants, une fois acceptée et à l'heure", async () => {
      const application = await bobApplication();
      const sent = invitationOf(
        await call(
          "recruiterA",
          "post",
          `recruiter/applications/${application}/interview-invitations`,
          201,
          futureInterview({
            mode: "VIDEO",
            scheduledAt: new Date(Date.now() + 5 * 60_000).toISOString(),
          }),
        ),
      );
      expect(sent).toMatchObject({ kind: "INTERVIEW", interview: { mode: "VIDEO" } });
      // Pas encore acceptée : aucune salle.
      expect(
        errors(await call("recruiterA", "get", `recruiter/invitations/${sent.id}/live`, 409)),
      ).toEqual([{ path: "status", code: "not_accepted" }]);
      await call("bob", "post", `candidate/invitations/${sent.id}/accept`, 200);

      const candidateLive = (
        await call("bob", "get", `candidate/invitations/${sent.id}/live`, 200)
      )["live"] as {
        available: boolean;
        provider: string;
        room: { id: string; token: string; url: string };
      };
      const companyLive = (
        await call("recruiterA", "get", `recruiter/invitations/${sent.id}/live`, 200)
      )["live"] as typeof candidateLive;
      expect(candidateLive).toMatchObject({
        available: true,
        provider: "livekit",
        room: { id: `iv_${sent.id}`, url: "wss://live.example.test" },
      });
      expect(companyLive.room.id).toBe(candidateLive.room.id);
      const claims = (token: string) => {
        const [header = "", body = "", signature = ""] = token.split(".");
        expect(
          createHmac("sha256", LIVE_SECRET).update(`${header}.${body}`).digest("base64url"),
        ).toBe(signature);
        return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
          sub: string;
          exp: number;
          video: { room: string; roomJoin: boolean; roomAdmin?: boolean };
        };
      };
      const candidateClaims = claims(candidateLive.room.token);
      expect(candidateClaims.sub).toBe(`candidate_${accounts.bob.userId}`);
      expect(candidateClaims.video).toMatchObject({ room: `iv_${sent.id}`, roomJoin: true });
      expect(candidateClaims.video.roomAdmin).toBeUndefined();
      expect(candidateClaims.exp - Date.now() / 1000).toBeLessThanOrEqual(2 * 3600 + 5);
      expect(claims(companyLive.room.token).sub).toBe(`company_${accounts.recruiterA.userId}`);

      // Autre entreprise, autre candidat, invitation non vidéo : refusés.
      await call("recruiterB", "get", `recruiter/invitations/${sent.id}/live`, 404);
      await call("alice", "get", `candidate/invitations/${sent.id}/live`, 404);
      const phone = (await recruiterList("recruiterA")).find(
        (i) => i.kind === "INTERVIEW" && i.id !== sent.id,
      );
      if (phone !== undefined) {
        expect(
          errors(await call("recruiterA", "get", `recruiter/invitations/${phone.id}/live`, 409)),
        ).toEqual([{ path: "interview", code: "not_video" }]);
      }
    });

    it("demande d'information : réponse texte unique ; ni acceptation ni refus", async () => {
      const application = await bobApplication();
      const sent = invitationOf(
        await call(
          "recruiterA",
          "post",
          `recruiter/applications/${application}/info-requests`,
          201,
          {
            question: "Êtes-vous disponible en mars ?",
          },
        ),
      );
      expect(sent).toMatchObject({
        kind: "INFO_REQUEST",
        status: "PENDING",
        message: "Êtes-vous disponible en mars ?",
        answer: null,
      });
      for (const action of ["accept", "decline"]) {
        expect(
          errors(await call("bob", "post", `candidate/invitations/${sent.id}/${action}`, 409)),
        ).toEqual([{ path: "kind", code: "not_applicable" }]);
      }
      const answered = invitationOf(
        await call("bob", "post", `candidate/invitations/${sent.id}/answer`, 200, {
          answer: "Oui, dès le 1er mars.",
        }),
      );
      expect(answered).toMatchObject({
        status: "ACCEPTED",
        answer: "Oui, dès le 1er mars.",
        canAnswer: false,
      });
      expect(
        errors(
          await call("bob", "post", `candidate/invitations/${sent.id}/answer`, 409, {
            answer: "Encore",
          }),
        ),
      ).toEqual([{ path: "status", code: "already_answered" }]);
      expect(
        invitationOf(await call("recruiterA", "get", `recruiter/invitations/${sent.id}`, 200)),
      ).toMatchObject({ answer: "Oui, dès le 1er mars." });
      // Répondre à une invitation à un entretien : non applicable.
      const interview = (await candidateList("bob")).find((item) => item.kind === "INTERVIEW");
      expect(
        errors(
          await call("bob", "post", `candidate/invitations/${interview?.id ?? ""}/answer`, 409, {
            answer: "R",
          }),
        ),
      ).toEqual([{ path: "kind", code: "not_applicable" }]);
    });

    it("candidature retenue ou refusée : plus d'entretien ni de demande (application_closed)", async () => {
      const aliceApplication =
        (
          await sql().query<{ id: string }>(
            "SELECT id FROM applications WHERE user_id = $1 AND job_offer_id = $2",
            [accounts.alice.userId, jobs["a1"]],
          )
        ).rows[0]?.id ?? "";
      await call("recruiterA", "post", `recruiter/applications/${aliceApplication}/status`, 200, {
        status: "REJECTED",
      });
      for (const [path, body] of [
        ["interview-invitations", futureInterview()],
        ["info-requests", { question: "Q ?" }],
      ] as const) {
        expect(
          errors(
            await call(
              "recruiterA",
              "post",
              `recruiter/applications/${aliceApplication}/${path}`,
              409,
              body,
            ),
          ),
        ).toEqual([{ path: "application", code: "application_closed" }]);
      }
    });
  });

  describe("expiration, annulation", () => {
    it("APPLY expire à la clôture de l'offre ; plus aucune action possible", async () => {
      const sent = invitationOf(await invite("recruiterA", "fanny", "a3"));
      await call("recruiterA", "post", `recruiter/jobs/${jobs["a3"]}/close`, 200);
      const expired = invitationOf(
        await call("fanny", "get", `candidate/invitations/${sent.id}`, 200),
      );
      expect(expired).toMatchObject({ status: "EXPIRED", canAccept: false, canDecline: false });
      expect(expired["expiredAt"]).toEqual(expect.any(String));
      expect(
        errors(await call("fanny", "post", `candidate/invitations/${sent.id}/accept`, 409)),
      ).toEqual([{ path: "status", code: "not_pending" }]);
      expect(
        errors(await call("recruiterA", "post", `recruiter/invitations/${sent.id}/cancel`, 409)),
      ).toEqual([{ path: "status", code: "not_pending" }]);
    });

    it("INTERVIEW expire une fois la date passée ; INFO_REQUEST expire au retrait de la candidature", async () => {
      const daveApplication =
        (
          await sql().query<{ id: string; job_offer_id: string }>(
            "SELECT id FROM applications WHERE user_id = $1",
            [accounts.dave.userId],
          )
        ).rows[0]?.id ?? "";
      // Date passée : écrite directement (l'API refuse une date passée à l'envoi).
      const { rows } = await sql().query<{ id: string }>(
        `INSERT INTO invitations (kind, company_id, recruiter_user_id, candidate_user_id, job_offer_id,
           application_id, interview_mode, interview_at)
         SELECT 'INTERVIEW', j.company_id, $3, a.user_id, a.job_offer_id, a.id, 'PHONE', now() - interval '1 hour'
         FROM applications a JOIN job_offers j ON j.id = a.job_offer_id WHERE a.id = $1 AND a.user_id = $2
         RETURNING id`,
        [daveApplication, accounts.dave.userId, accounts.recruiterA.userId],
      );
      const past = rows[0]?.id ?? "";
      expect(
        invitationOf(await call("dave", "get", `candidate/invitations/${past}`, 200)).status,
      ).toBe("EXPIRED");

      const info = invitationOf(
        await call(
          "recruiterA",
          "post",
          `recruiter/applications/${daveApplication}/info-requests`,
          201,
          { question: "Une précision ?" },
        ),
      );
      await call("dave", "post", `candidate/applications/${daveApplication}/withdraw`, 200);
      expect(
        invitationOf(await call("dave", "get", `candidate/invitations/${info.id}`, 200)).status,
      ).toBe("EXPIRED");
      // Candidature retirée (« visible après candidature ») : l'entreprise ne voit plus le candidat.
      const seenByCompany = invitationOf(
        await call("recruiterA", "get", `recruiter/invitations/${info.id}`, 200),
      );
      expect(seenByCompany).toMatchObject({
        status: "EXPIRED",
        candidate: null,
        applicationStatus: "WITHDRAWN",
      });
    });

    it("annulation d'une invitation en attente (idempotente) ; le candidat ne peut plus répondre", async () => {
      const sent = invitationOf(await invite("recruiterA", "fanny", "a4"));
      const cancelled = invitationOf(
        await call("recruiterA", "post", `recruiter/invitations/${sent.id}/cancel`, 200),
      );
      expect(cancelled).toMatchObject({ status: "CANCELLED", canCancel: false });
      expect(cancelled["cancelledAt"]).toEqual(expect.any(String));
      await call("recruiterA", "post", `recruiter/invitations/${sent.id}/cancel`, 200);
      expect(
        errors(await call("fanny", "post", `candidate/invitations/${sent.id}/accept`, 409)),
      ).toEqual([{ path: "status", code: "not_pending" }]);
      // Nouvelle invitation possible après une annulation ; refusée par le candidat, elle n'est plus annulable.
      const again = invitationOf(await invite("recruiterA", "fanny", "a4"));
      expect(
        invitationOf(await call("fanny", "post", `candidate/invitations/${again.id}/decline`, 200))
          .status,
      ).toBe("DECLINED");
      expect(
        errors(await call("recruiterA", "post", `recruiter/invitations/${again.id}/cancel`, 409)),
      ).toEqual([{ path: "status", code: "not_pending" }]);
    });
  });

  describe("isolation", () => {
    it("entre entreprises : invitations de A inaccessibles à B (404), listes séparées", async () => {
      const ofA = await recruiterList("recruiterA", "?limit=50");
      expect(ofA.length).toBeGreaterThan(0);
      for (const item of ofA) {
        await call("recruiterB", "get", `recruiter/invitations/${item.id}`, 404);
        await call("recruiterB", "post", `recruiter/invitations/${item.id}/cancel`, 404);
      }
      const ofB = await recruiterList("recruiterB");
      expect(ofB.filter((item) => ofA.some((other) => other.id === item.id))).toEqual([]);
      const { rows } = await sql().query<{ id: string }>(
        "SELECT id FROM invitations WHERE company_id <> (SELECT company_id FROM company_members WHERE user_id = $1)",
        [accounts.recruiterA.userId],
      );
      expect(ofA.filter((item) => rows.some((row) => row.id === item.id))).toEqual([]);
    });

    it("entre candidats : chacun ne voit et n'agit que sur ses invitations", async () => {
      for (const who of ["alice", "bob", "dave", "fanny"] as const) {
        const listed = (await candidateList(who, "?limit=50")).map((item) => item.id).sort();
        const { rows } = await sql().query<{ id: string }>(
          "SELECT id FROM invitations WHERE candidate_user_id = $1 ORDER BY id",
          [accounts[who].userId],
        );
        expect(listed, who).toEqual(rows.map((row) => row.id).sort());
      }
      const ofAlice = await candidateList("alice");
      for (const item of ofAlice) {
        await call("bob", "get", `candidate/invitations/${item.id}`, 404);
        for (const action of ["accept", "decline"]) {
          await call("bob", "post", `candidate/invitations/${item.id}/${action}`, 404);
        }
        await call("bob", "post", `candidate/invitations/${item.id}/answer`, 404, { answer: "R" });
      }
    });
  });

  describe("anti-spam (O-046)", () => {
    it("valeur provisoire 20 posée par la migration ; au-delà de la limite : 429 avec délai", async () => {
      expect(migratedLimit).toEqual({ daily_invitation_limit: 20 });
      const { rows } = await sql().query<{ n: number }>(
        `SELECT count(*)::int AS n FROM invitations
         WHERE recruiter_user_id = $1 AND created_at > now() - interval '24 hours'`,
        [accounts.recruiterB.userId],
      );
      const used = rows[0]?.n ?? 0;
      await sql().query("UPDATE recruiter_settings SET daily_invitation_limit = $1", [used + 1]);
      try {
        await invite("recruiterB", "alice", "b1");
        const refused = await invite("recruiterB", "bob", "b2", 429);
        expect(refused).toMatchObject({
          status: 429,
          code: "TOO_MANY_REQUESTS",
          errors: [{ path: "", code: "daily_invitation_limit" }],
        });
        expect(refused["retryAfterSeconds"]).toBeGreaterThan(0);
        expect(refused["retryAfterSeconds"]).toBeLessThanOrEqual(24 * 3600);
        const { rows: count } = await sql().query<{ n: number }>(
          "SELECT count(*)::int AS n FROM invitations WHERE recruiter_user_id = $1 AND candidate_user_id = $2",
          [accounts.recruiterB.userId, accounts.bob.userId],
        );
        expect(count[0]?.n).toBe(0);
      } finally {
        await sql().query("UPDATE recruiter_settings SET daily_invitation_limit = NULL");
      }
    });
  });

  describe("base de données : contraintes", () => {
    const anInvitation = async () =>
      (
        await sql().query<{ id: string; company_id: string; candidate_user_id: string }>(
          "SELECT id, company_id, candidate_user_id FROM invitations WHERE kind = 'APPLY' LIMIT 1",
        )
      ).rows[0];

    it("types, statuts définitifs, contenu immuable, offre de l'entreprise, candidature du candidat", async () => {
      const invitation = await anInvitation();
      await expectViolation(
        sql().query("UPDATE invitations SET message = 'modifié' WHERE id = $1", [invitation?.id]),
        SQLSTATE.check,
      );
      const final = (
        await sql().query<{ id: string }>(
          "SELECT id FROM invitations WHERE status <> 'PENDING' LIMIT 1",
        )
      ).rows[0];
      await expectViolation(
        sql().query(
          "UPDATE invitations SET status = 'PENDING', responded_at = NULL, cancelled_at = NULL, expired_at = NULL WHERE id = $1",
          [final?.id],
        ),
        SQLSTATE.check,
      );
      // Offre d'une autre entreprise.
      await expectViolation(
        sql().query(
          `INSERT INTO invitations (kind, company_id, recruiter_user_id, candidate_user_id, job_offer_id)
           VALUES ('APPLY', (SELECT company_id FROM company_members WHERE user_id = $1), $1, $2, $3)`,
          [accounts.recruiterA.userId, accounts.fanny.userId, jobs["b1"]],
        ),
        SQLSTATE.foreignKey,
        "invitations_job_offer_fkey",
      );
      // Demande d'information refusée ; invitation à postuler liée à une candidature.
      await expectViolation(
        sql().query(
          `INSERT INTO invitations (kind, status, company_id, recruiter_user_id, candidate_user_id, job_offer_id,
             application_id, message, responded_at)
           SELECT 'INFO_REQUEST', 'DECLINED', j.company_id, $2, a.user_id, a.job_offer_id, a.id, 'Q', now()
           FROM applications a JOIN job_offers j ON j.id = a.job_offer_id WHERE a.user_id = $1 LIMIT 1`,
          [accounts.bob.userId, accounts.recruiterA.userId],
        ),
        SQLSTATE.check,
        "invitations_info_request_check",
      );
      // Candidature d'un autre candidat que celui de l'invitation.
      await expectViolation(
        sql().query(
          `INSERT INTO invitations (kind, company_id, recruiter_user_id, candidate_user_id, job_offer_id,
             application_id, interview_mode, interview_at)
           SELECT 'INTERVIEW', j.company_id, $3, $2, a.job_offer_id, a.id, 'PHONE', now() + interval '1 day'
           FROM applications a JOIN job_offers j ON j.id = a.job_offer_id WHERE a.user_id = $1 LIMIT 1`,
          [accounts.bob.userId, accounts.alice.userId, accounts.recruiterA.userId],
        ),
        SQLSTATE.foreignKey,
        "invitations_application_fkey",
      );
      // Une candidature ne référence qu'une invitation du même candidat et de la même offre.
      const bobApplication = (
        await sql().query<{ id: string }>(
          "SELECT id FROM applications WHERE user_id = $1 LIMIT 1",
          [accounts.bob.userId],
        )
      ).rows[0];
      const aliceInvitation = (
        await sql().query<{ id: string }>(
          "SELECT id FROM invitations WHERE candidate_user_id = $1 AND kind = 'APPLY' LIMIT 1",
          [accounts.alice.userId],
        )
      ).rows[0];
      await expectViolation(
        sql().query("UPDATE applications SET invitation_id = $2 WHERE id = $1", [
          bobApplication?.id,
          aliceInvitation?.id,
        ]),
        SQLSTATE.foreignKey,
        "applications_invitation_fkey",
      );
    });
  });

  describe("confidentialité", () => {
    it("médias figés : remplacer le CV vidéo après une candidature issue d'une invitation ne change pas la candidature", async () => {
      const before = (
        await sql().query(
          `SELECT video_key, video_sha256, thumbnail_key, invitation_id FROM applications
           WHERE user_id = $1 AND invitation_id IS NOT NULL`,
          [accounts.alice.userId],
        )
      ).rows[0] as { video_key: string; invitation_id: string };
      const sent = await storage?.inner.get(before.video_key);
      expect(sent).not.toBeNull();
      await as("alice", "put", `candidate/video-cvs/${video.alice}/media`)
        .attach("video", mp4({ durationMs: 60_000 }), {
          filename: "video.mp4",
          contentType: "video/mp4",
        })
        .attach("thumbnail", jpeg(540, 960), {
          filename: "miniature.jpg",
          contentType: "image/jpeg",
        })
        .expect(200);
      await app?.get(CandidateMediaService).purgeReleased(50);
      const current = await sql().query<{ video_key: string }>(
        "SELECT video_key FROM video_cvs WHERE id = $1",
        [video.alice],
      );
      expect(current.rows[0]?.video_key).not.toBe(before.video_key);
      const after = (
        await sql().query(
          `SELECT video_key, video_sha256, thumbnail_key, invitation_id FROM applications
           WHERE user_id = $1 AND invitation_id IS NOT NULL`,
          [accounts.alice.userId],
        )
      ).rows[0];
      expect(after).toEqual(before);
      expect(await storage?.inner.get(before.video_key)).toEqual(sent);
    });

    it("aucune coordonnée privée dans les réponses (candidat ni représentant)", () => {
      expect(seen.length).toBeGreaterThan(50);
      for (const body of seen) {
        expect(body).not.toMatch(/example\.com|212612345678|0612345678/);
        expect(body).not.toMatch(/"(email|phone|professionalEmail|professionalPhone|identifier)"/);
        expect(body).not.toMatch(/candidate_user_id|recruiter_user_id|"userId"/);
      }
    });
  });
});
