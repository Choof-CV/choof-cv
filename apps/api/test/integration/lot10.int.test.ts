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
import { PushDispatcher } from "../../src/notifications/push-dispatcher.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, expectViolation, SQLSTATE, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Lot 10 — écarts MVP non bloqués (audit du CDC v1.0) sur API + PostgreSQL 18.6 + S3 JETABLES. Données de TEST.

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
type Name = "alice" | "bob" | "carol" | "recruiterA" | "recruiterB" | "admin" | "moderator";
type Method = "get" | "post" | "put" | "delete";
type Json = Record<string, unknown>;
const PASSWORD = "mot-de-passe-test";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

describe("Lot 10 — écarts MVP (API + PostgreSQL + S3)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Name, Account>;
  const ref: Record<string, string> = {};
  const video: Record<string, string> = {};
  const companies: Record<string, string> = {};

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
  const call = async (who: Name, method: Method, path: string, status: number, body?: unknown) => {
    const test = as(who, method, path);
    const response = await (body === undefined ? test : test.send(body as object)).expect(status);
    return response.body as Json;
  };
  const anonymous = (method: Method, path: string) => request(server())[method](`/v1/${path}`);
  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER"): Promise<Account> => {
    await anonymous("post", "auth/register")
      .send({
        role,
        identifier,
        password: PASSWORD,
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    const code = sender.sent.findLast((m) => m.to === identifier)?.code ?? "";
    const verified = await anonymous("post", "auth/verify").send({ identifier, code }).expect(200);
    return {
      token: verified.body.session.token as string,
      userId: verified.body.user.id as string,
    };
  };
  const login = async (identifier: string, password: string, status = 200) =>
    (await anonymous("post", "auth/login").send({ identifier, password }).expect(status))
      .body as Json;
  const staff = async (role: "ADMIN" | "MODERATOR", email: string): Promise<Account> => {
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ($1, $2, $3, 'ACTIVE', now()) RETURNING id`,
      [role, email, await hashPassword(PASSWORD)],
    );
    const session = await login(email, PASSWORD);
    return { token: (session["session"] as { token: string }).token, userId: rows[0]?.id ?? "" };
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
  const candidate = async (who: "alice" | "bob" | "carol") => {
    await call(who, "put", "candidate/profile", 200, {
      firstName: who,
      lastName: "Test",
      cityId: ref["TEST_CASA"],
      availability: "IMMEDIATE",
      visibility: "VISIBLE",
    });
    const created = await as(who, "post", "candidate/video-cvs")
      .attach("video", mp4(), { filename: "video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "miniature.jpg", contentType: "image/jpeg" })
      .expect(201);
    video[who] = created.body.videoCv.id as string;
    await app?.get(CandidateVideoService).processPending(0);
    await call(who, "put", `candidate/video-cvs/${video[who]}/metadata`, 200, {
      title: `Vidéo ${who}`,
      occupationId: ref["TEST_DEV"],
      skillIds: [ref["TEST_S1"]],
    });
    await call(who, "post", `candidate/video-cvs/${video[who]}/publish`, 200);
  };
  const feedIds = async (who: Name, query = "") =>
    (
      (await call(who, "get", `recruiter/candidates${query}`, 200))["items"] as { id: string }[]
    ).map((item) => item.id);
  const notificationsOf = async (userId: string, type: string) =>
    (
      await sql().query<{ data: Json; push_status: string; job_offer_id: string | null }>(
        "SELECT data, push_status, job_offer_id FROM notifications WHERE user_id = $1 AND type = $2 ORDER BY notified_at",
        [userId, type],
      )
    ).rows;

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
    for (const who of ["alice", "bob", "carol"] as const) {
      accounts[who] = await signUp(`${who}.lot10@example.com`, "CANDIDATE");
    }
    for (const who of ["recruiterA", "recruiterB"] as const) {
      accounts[who] = await signUp(`${who.toLowerCase()}.lot10@example.com`, "RECRUITER");
    }
    accounts.admin = await staff("ADMIN", "admin.lot10@example.com");
    accounts.moderator = await staff("MODERATOR", "moderator.lot10@example.com");

    await insert("regions", { code: "TEST_R1", label_fr: "Région 1", label_ar: "جهة" });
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
    await insert("occupations", {
      code: "TEST_FAM",
      label_fr: "Famille",
      label_ar: "عائلة",
      kind: "FAMILY",
    });
    await insert("occupations", {
      code: "TEST_DEV",
      label_fr: "Développeur",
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
    for (const who of ["recruiterA", "recruiterB"] as const) {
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
    await call("admin", "post", `admin/companies/${companies["recruiterA"]}/verify`, 200, {});
    for (const who of ["alice", "bob", "carol"] as const) await candidate(who);
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  describe("récupération du mot de passe (§9.2, §11)", () => {
    it("réponse identique pour un compte inconnu ; code à usage unique ; anciennes sessions révoquées", async () => {
      const identifier = "alice.lot10@example.com";
      const unknown = await anonymous("post", "auth/password/forgot")
        .send({ identifier: "inconnu@example.com" })
        .expect(202);
      const known = await anonymous("post", "auth/password/forgot")
        .send({ identifier })
        .expect(202);
      expect(Object.keys(unknown.body as Json)).toEqual(Object.keys(known.body as Json));
      expect(sender.sent.some((m) => m.to === "inconnu@example.com")).toBe(false);
      const message = sender.sent.findLast((m) => m.to === identifier);
      expect(message?.purpose).toBe("PASSWORD_RESET");
      // Délai entre deux envois : réponse identique, aucun nouveau code.
      const count = sender.sent.length;
      await anonymous("post", "auth/password/forgot").send({ identifier }).expect(202);
      expect(sender.sent.length).toBe(count);
      const wrong = await anonymous("post", "auth/password/reset")
        .send({
          identifier,
          code: message?.code === "000000" ? "111111" : "000000",
          password: "nouveau-mot-de-passe",
        })
        .expect(400);
      expect(wrong.body).toMatchObject({ code: "VERIFICATION_CODE_INVALID", remainingAttempts: 4 });
      await anonymous("post", "auth/password/reset")
        .send({ identifier, code: message?.code, password: "nouveau-mot-de-passe" })
        .expect(204);
      // Session précédente révoquée ; ancien mot de passe refusé ; code consommé.
      await request(server())
        .get("/v1/auth/me")
        .set("Authorization", `Bearer ${accounts.alice.token}`)
        .expect(401);
      await login(identifier, PASSWORD, 401);
      const session = await login(identifier, "nouveau-mot-de-passe");
      accounts.alice.token = (session["session"] as { token: string }).token;
      await anonymous("post", "auth/password/reset")
        .send({ identifier, code: message?.code, password: "encore-un-autre" })
        .expect(400);
      // Base : un code de réinitialisation n'est jamais un code d'inscription.
      const { rows } = await sql().query<{ purpose: string }>(
        "SELECT DISTINCT purpose FROM verification_codes WHERE user_id = $1",
        [accounts.alice.userId],
      );
      expect(rows.map((row) => row.purpose).sort()).toEqual(["PASSWORD_RESET", "REGISTRATION"]);
      await anonymous("post", "auth/password/reset")
        .send({ identifier, code: "12", password: "x" })
        .expect(400);
    });
  });

  describe("préférences du compte (§5, §6.1, §13)", () => {
    it("langue et push par catégorie ; le push refusé n'est pas envoyé, la notification reste visible", async () => {
      expect(await call("bob", "get", "account/preferences", 200)).toEqual({
        language: null,
        push: { messages: true, invitations: true, speedMeetings: true },
      });
      const saved = await call("bob", "put", "account/preferences", 200, {
        language: "ar",
        push: { messages: false, invitations: true, speedMeetings: true },
      });
      expect(saved).toMatchObject({ language: "ar", push: { messages: false } });
      await call("bob", "put", "account/preferences", 400, { language: "en", push: saved["push"] });
      await call("bob", "put", "account/preferences", 400, { language: "fr" });
      await call("bob", "post", "devices", 204, {
        platform: "ANDROID",
        token: "jeton-test-lot10-bob-0001",
      });
      const addNotification = async (type: "MESSAGE" | "ANNOUNCEMENT") => {
        await sql().query(
          `INSERT INTO notifications (user_id, type, data, push_status, conversation_id)
           VALUES ($1, $2, $3, 'PENDING', NULL)`,
          [accounts.bob.userId, type, JSON.stringify({ title: "Titre", body: "Texte" })],
        );
      };
      await addNotification("ANNOUNCEMENT");
      // Base : une notification de message exige sa conversation.
      await expectViolation(addNotification("MESSAGE"), SQLSTATE.check);
      await app?.get(PushDispatcher).dispatchPending();
      expect((await notificationsOf(accounts.bob.userId, "ANNOUNCEMENT"))[0]?.push_status).toBe(
        "SENT",
      );
      // Catégorie refusée : push abandonné (NONE), notification conservée.
      await call("bob", "put", "account/preferences", 200, {
        language: "ar",
        push: { messages: true, invitations: true, speedMeetings: false },
      });
      const meeting = await sql().query<{ id: string }>(
        `INSERT INTO speed_meetings (company_id, title, city_id, mode, access, starts_at, ends_at, interview_minutes,
           places, status, published_at)
         VALUES ($1, 'Événement', $2, 'IN_PERSON', 'PUBLIC', now() + interval '1 day', now() + interval '1 day 1 hour',
           10, 2, 'PUBLISHED', now()) RETURNING id`,
        [companies["recruiterA"], ref["TEST_CASA"]],
      );
      await sql().query(
        `INSERT INTO notifications (user_id, type, speed_meeting_id, data, push_status)
         VALUES ($1, 'SPEED_MEETING', $2, '{"kind": "ALERT"}', 'PENDING')`,
        [accounts.bob.userId, meeting.rows[0]?.id],
      );
      await app?.get(PushDispatcher).dispatchPending();
      expect((await notificationsOf(accounts.bob.userId, "SPEED_MEETING"))[0]?.push_status).toBe(
        "NONE",
      );
    });
  });

  describe("consentement aux alertes urgentes (Lot 9, SM-7)", () => {
    it("retrait : date conservée, alertes en attente d'envoi push annulées, notifications toujours visibles", async () => {
      await call("alice", "put", "candidate/speed-meeting-alerts", 200, { enabled: true });
      const meeting = await sql().query<{ id: string }>(
        `INSERT INTO speed_meetings (company_id, title, city_id, mode, access, starts_at, ends_at, interview_minutes,
           places, status, published_at, urgent)
         VALUES ($1, 'Urgent', $2, 'IN_PERSON', 'PUBLIC', now() + interval '1 day', now() + interval '1 day 1 hour',
           10, 2, 'PUBLISHED', now(), true) RETURNING id`,
        [companies["recruiterA"], ref["TEST_CASA"]],
      );
      await sql().query(
        `INSERT INTO notifications (user_id, type, speed_meeting_id, data, push_status)
         VALUES ($1, 'SPEED_MEETING', $2, '{"kind": "ALERT"}', 'PENDING')`,
        [accounts.alice.userId, meeting.rows[0]?.id],
      );
      await call("alice", "put", "candidate/speed-meeting-alerts", 200, { enabled: false });
      expect(
        (await notificationsOf(accounts.alice.userId, "SPEED_MEETING")).map(
          (row) => row.push_status,
        ),
      ).toEqual(["NONE"]);
      const { rows } = await sql().query<{ withdrawn: boolean; consent: boolean }>(
        `SELECT urgent_alerts_withdrawn_at IS NOT NULL AS withdrawn, urgent_alerts_consent AS consent
         FROM candidate_profiles WHERE user_id = $1`,
        [accounts.alice.userId],
      );
      expect(rows[0]).toEqual({ withdrawn: true, consent: false });
      expect(await call("alice", "get", "candidate/speed-meeting-alerts", 200)).toEqual({
        enabled: false,
      });
    });
  });

  describe("droits sur les données (§11, §15 « Suppression »)", () => {
    it("copie des données : compte, consentements, profil, CV vidéo ; jamais de clé de stockage ni d'empreinte ; tracée", async () => {
      const response = await as("carol", "get", "account/data-export").expect(200);
      expect(response.headers["content-disposition"]).toContain("attachment");
      const data = response.body as Json;
      expect(data).toMatchObject({
        format: "choofcv-export-v1",
        account: { email: "carol.lot10@example.com", role: "CANDIDATE" },
        profile: { first_name: "carol" },
      });
      expect((data["consents"] as unknown[]).length).toBe(3);
      expect((data["videoCvs"] as { item: Json }[])[0]?.item).toMatchObject({
        title: "Vidéo carol",
      });
      const text = JSON.stringify(data);
      for (const secret of [
        "video_key",
        "thumbnail_key",
        "storage_key",
        "password_hash",
        "scrypt$",
        "token_hash",
      ]) {
        expect(text).not.toContain(secret);
      }
      const recruiter = (await as("recruiterA", "get", "account/data-export").expect(200))
        .body as Json;
      expect(recruiter).toMatchObject({ company: { name: "Entreprise recruiterA" } });
      expect(JSON.stringify(recruiter)).not.toContain("logo_key");
      const requests = (await call("carol", "get", "account/data-requests", 200))[
        "items"
      ] as Json[];
      expect(requests[0]).toMatchObject({ kind: "EXPORT", status: "COMPLETED" });
      await call("admin", "get", "account/data-export", 403);
    });

    it("demande de suppression : mot de passe exigé ; compte aussitôt inactif et invisible ; tracée ; annulable par l'administration", async () => {
      const wrong = await call("carol", "post", "account/deletion-request", 400, {
        password: "faux",
      });
      expect(wrong["errors"]).toEqual([{ path: "password", code: "invalid_password" }]);
      expect(await feedIds("recruiterA")).toContain(video["carol"]);
      const accepted = (
        await call("carol", "post", "account/deletion-request", 202, { password: PASSWORD })
      )["request"] as { id: string; status: string };
      expect(accepted.status).toBe("PENDING");
      await as("carol", "get", "auth/me").expect(401);
      const refused = await login("carol.lot10@example.com", PASSWORD, 403);
      expect(refused["code"]).toBe("ACCOUNT_DELETION_PENDING");
      expect(await feedIds("recruiterA")).not.toContain(video["carol"]);
      const pending = (
        await call("admin", "get", "admin/data-requests?kind=DELETION&status=PENDING", 200)
      )["items"] as Json[];
      expect(pending).toEqual([
        expect.objectContaining({ id: accepted.id, email: "carol.lot10@example.com" }),
      ]);
      await call("moderator", "get", "admin/data-requests", 403);
      await call("recruiterA", "get", "admin/data-requests", 403);
      const stats = (await call("admin", "get", "admin/stats", 200))["moderation"] as Json;
      expect(stats["deletionRequestsPending"]).toBe(1);
      // Annulation (demande de l'utilisateur auprès de Choof CV) : motif exigé, compte réactivé, décision journalisée.
      await call("admin", "post", `admin/data-requests/${accepted.id}/cancel`, 400, {});
      const cancelled = (
        await call("admin", "post", `admin/data-requests/${accepted.id}/cancel`, 200, {
          reason: "Demande retirée par l'utilisatrice.",
        })
      )["request"] as Json;
      expect(cancelled).toMatchObject({
        status: "CANCELLED",
        note: "Demande retirée par l'utilisatrice.",
      });
      await call("admin", "post", `admin/data-requests/${accepted.id}/cancel`, 409, {
        reason: "Encore.",
      });
      await login("carol.lot10@example.com", PASSWORD);
      const { rows } = await sql().query<{ decision: string }>(
        "SELECT decision FROM moderation_decisions WHERE object_type = 'DATA_REQUEST' AND object_id = $1",
        [accepted.id],
      );
      expect(rows.map((row) => row.decision)).toEqual(["REINSTATE"]);
      // Base : une seule demande de suppression en cours ; état du compte cohérent.
      await expectViolation(
        sql().query("UPDATE users SET status = 'DELETION_PENDING' WHERE id = $1", [
          accounts.carol.userId,
        ]),
        SQLSTATE.check,
      );
    });
  });

  describe("administration (§10)", () => {
    it("statistiques : comptes, activation, vidéos, offres, candidatures, modération ; rôles", async () => {
      const stats = await call("moderator", "get", "admin/stats", 200);
      expect(stats).toMatchObject({
        accounts: { byRoleAndStatus: { CANDIDATE: { ACTIVE: 3 }, RECRUITER: { ACTIVE: 2 } } },
        activation: {
          candidatesWithProfile: 3,
          candidatesWithPublishedVideo: 3,
          recruitersWithCompany: 2,
          companiesVerified: 1,
        },
        videos: { PUBLISHED: 3 },
      });
      expect((stats["accounts"] as Json)["verificationRate"]).toBe(1);
      await call("alice", "get", "admin/stats", 403);
      await anonymous("get", "admin/stats").expect(401);
    });

    it("paramètres : durée vidéo, limites, versions minimales ; validation ; journal ; configuration publique", async () => {
      const current = await call("admin", "get", "admin/settings", 200);
      expect(current).toMatchObject({ app: { minVersionIos: null, minVersionAndroid: null } });
      const next = {
        ...current,
        recruiter: { ...(current["recruiter"] as Json), dailyInvitationLimit: 25 },
        app: { minVersionIos: "1.2.0", minVersionAndroid: null },
      };
      const saved = await call("admin", "put", "admin/settings", 200, next);
      expect(saved).toMatchObject({
        recruiter: { dailyInvitationLimit: 25 },
        app: { minVersionIos: "1.2.0" },
      });
      await call("admin", "put", "admin/settings", 400, {
        ...next,
        app: { minVersionIos: "1.2", minVersionAndroid: null },
      });
      await call("admin", "put", "admin/settings", 400, {
        ...next,
        videoCv: { minDurationSeconds: 60, maxDurationSeconds: 30 },
      });
      await call("moderator", "put", "admin/settings", 403, next);
      expect((await anonymous("get", "app/config").expect(200)).body).toEqual({
        minVersion: { ios: "1.2.0", android: null },
      });
      const { rows } = await sql().query<{ object_type: string; action: string }>(
        "SELECT object_type, action FROM admin_audit_log WHERE object_type = 'SETTINGS'",
      );
      expect(rows).toEqual([{ object_type: "SETTINGS", action: "UPDATE" }]);
      await expectViolation(sql().query("DELETE FROM admin_audit_log"), SQLSTATE.check);
      await call("admin", "put", "admin/settings", 200, current);
    });

    it("référentiels : création, code unique et stable, désactivation (retirée des listes publiques) ; ADMIN seulement", async () => {
      const created = (
        await call("admin", "post", "admin/referentials/skills", 201, {
          code: "TEST_TS",
          labelFr: "TypeScript",
          labelAr: "تايب سكريبت",
          synonymsFr: ["TS"],
        })
      )["item"] as { id: string; status: string; isActive: boolean };
      expect([created.status, created.isActive]).toEqual(["APPROVED", true]);
      await call("admin", "post", "admin/referentials/skills", 409, {
        code: "TEST_TS",
        labelFr: "X",
        labelAr: "س",
      });
      await call("admin", "post", "admin/referentials/skills", 400, {
        code: "pas un code",
        labelFr: "X",
        labelAr: "س",
      });
      await call("admin", "post", "admin/referentials/sectors", 400, {
        code: "TEST_X",
        labelFr: "X",
        labelAr: "س",
        synonymsFr: ["Y"],
      });
      await call("admin", "post", "admin/referentials/cities", 400, {
        code: "TEST_RABAT",
        labelFr: "Rabat",
        labelAr: "الرباط",
      });
      const city = (
        await call("admin", "post", "admin/referentials/cities", 201, {
          code: "TEST_RABAT",
          labelFr: "Rabat",
          labelAr: "الرباط",
          regionId: ref["TEST_R1"],
          latitude: 34.02,
          longitude: -6.83,
        })
      )["item"] as { id: string };
      const job = (
        await call("admin", "post", "admin/referentials/occupations", 201, {
          code: "TEST_QA",
          labelFr: "Testeur",
          labelAr: "مختبر",
          parentId: ref["TEST_FAM"],
        })
      )["item"] as { kind: string; parentId: string };
      expect([job.kind, job.parentId]).toEqual(["OCCUPATION", ref["TEST_FAM"]]);
      await call("admin", "put", `admin/referentials/cities/${city.id}`, 200, {
        labelFr: "Rabat",
        labelAr: "الرباط",
        isActive: false,
      });
      const publicCities =
        ((await call("alice", "get", "referentials/cities?q=Rabat", 200))["items"] as Json[]) ?? [];
      expect(publicCities).toEqual([]);
      const all = (await call("admin", "get", "admin/referentials/cities?active=false", 200))[
        "items"
      ] as { code: string }[];
      expect(all.map((item) => item.code)).toEqual(["TEST_RABAT"]);
      await call("admin", "put", `admin/referentials/skills/${UNKNOWN}`, 404, {
        labelFr: "X",
        labelAr: "س",
      });
      await call("admin", "get", "admin/referentials/unknown", 400);
      await call("moderator", "post", "admin/referentials/skills", 403, {
        code: "TEST_Y",
        labelFr: "Y",
        labelAr: "ي",
      });
      const audit = await sql().query<{ n: number }>(
        "SELECT count(*)::int AS n FROM admin_audit_log WHERE object_type = 'REFERENTIAL'",
      );
      expect(audit.rows[0]?.n).toBe(4);
    });

    it("référentiels : import d'un fichier (vérification seule, puis tout ou rien ; familles d'abord ; journalisé)", async () => {
      type Report = {
        applied: boolean;
        created: number;
        updated: number;
        unchanged: number;
        errors: { row: number; path: string; code: string }[];
      };
      const importRows = async (type: string, rows: Json[], dryRun?: boolean, status = 200) =>
        (await call("admin", "post", `admin/referentials/${type}/import`, status, {
          rows,
          ...(dryRun === undefined ? {} : { dryRun }),
        })) as unknown as Report;
      // Le métier est listé AVANT sa famille, créée par le même fichier ; TEST_QA existe déjà (libellé modifié).
      const occupations: Json[] = [
        { code: "TEST_IMP_JOB", labelFr: "Animateur", labelAr: "منشط", parentCode: "TEST_IMP_FAM" },
        { code: "TEST_IMP_FAM", labelFr: "Animation", labelAr: "التنشيط" },
        { code: "TEST_QA", labelFr: "Testeur logiciel", labelAr: "مختبر", parentCode: "TEST_FAM" },
      ];
      const codes = async () =>
        (
          await sql().query<{ code: string; label_fr: string; kind: string }>(
            "SELECT code, label_fr, kind FROM occupations WHERE code LIKE 'TEST_IMP_%' OR code = 'TEST_QA' ORDER BY code",
          )
        ).rows;
      const before = await codes();

      // Vérification seule (par défaut) : bilan, rien d'enregistré.
      expect(await importRows("occupations", occupations)).toEqual({
        applied: false,
        created: 2,
        updated: 1,
        unchanged: 0,
        errors: [],
      });
      expect(await codes()).toEqual(before);

      // Import : enregistré et journalisé ; relancé, rien ne change.
      expect(await importRows("occupations", occupations, false)).toMatchObject({
        applied: true,
        created: 2,
        updated: 1,
      });
      expect(await codes()).toEqual([
        { code: "TEST_IMP_FAM", label_fr: "Animation", kind: "FAMILY" },
        { code: "TEST_IMP_JOB", label_fr: "Animateur", kind: "OCCUPATION" },
        { code: "TEST_QA", label_fr: "Testeur logiciel", kind: "OCCUPATION" },
      ]);
      const parent = await sql().query<{ parent: string }>(
        `SELECT f.code AS parent FROM occupations o JOIN occupations f ON f.id = o.parent_id
         WHERE o.code = 'TEST_IMP_JOB'`,
      );
      expect(parent.rows[0]?.parent).toBe("TEST_IMP_FAM");
      const audit = await sql().query<{ n: number }>(
        `SELECT count(*)::int AS n FROM admin_audit_log
         WHERE object_type = 'REFERENTIAL' AND changes ->> 'source' = 'IMPORT'`,
      );
      expect(audit.rows[0]?.n).toBe(3);
      expect(await importRows("occupations", occupations, false)).toMatchObject({
        applied: true,
        created: 0,
        updated: 0,
        unchanged: 3,
      });

      // Une seule erreur : rien n'est enregistré, même les lignes correctes ; erreurs par ligne.
      const refused = await importRows(
        "occupations",
        [
          { code: "TEST_IMP_NEW", labelFr: "Nouveau", labelAr: "جديد" },
          { code: "TEST_IMP_X", labelFr: "X", labelAr: "س", parentCode: "TEST_INCONNU" },
          { code: "TEST_QA", labelFr: "Testeur", labelAr: "مختبر", parentCode: "TEST_IMP_FAM" },
          { code: "TEST_IMP_NEW", labelFr: "Doublon", labelAr: "مكرر" },
        ],
        false,
      );
      expect(refused).toMatchObject({ applied: false });
      expect(refused.errors).toEqual([
        { row: 1, path: "parentCode", code: "unknown" },
        { row: 2, path: "parentCode", code: "locked" },
        { row: 3, path: "code", code: "duplicate" },
      ]);
      const locked = await importRows(
        "occupations",
        [
          { code: "TEST_IMP_NEW", labelFr: "Nouveau", labelAr: "جديد" },
          { code: "TEST_IMP_X", labelFr: "X", labelAr: "س", parentCode: "TEST_INCONNU" },
          { code: "TEST_QA", labelFr: "Testeur", labelAr: "مختبر", parentCode: "TEST_IMP_FAM" },
          { code: "TEST_IMP_JOB", labelFr: "Animateur", labelAr: "منشط", parentCode: "TEST_QA" },
        ],
        false,
      );
      expect(locked).toMatchObject({ applied: false });
      expect(locked.errors).toEqual([
        { row: 1, path: "parentCode", code: "unknown" },
        { row: 2, path: "parentCode", code: "locked" },
        { row: 3, path: "parentCode", code: "not_a_family" },
      ]);
      expect((await codes()).map((row) => row.code)).not.toContain("TEST_IMP_NEW");

      // Villes : région par son code ; coordonnées exigées à la création ; code au format refusé par la base.
      const cities = await importRows("cities", [
        {
          code: "TEST_SALE",
          labelFr: "Salé",
          labelAr: "سلا",
          regionCode: "TEST_R1",
          latitude: 34.05,
          longitude: -6.8,
        },
        { code: "TEST_TEMARA", labelFr: "Témara", labelAr: "تمارة", regionCode: "TEST_R1" },
        {
          code: "TEST_KENITRA",
          labelFr: "Kénitra",
          labelAr: "القنيطرة",
          regionCode: "TEST_R_INCONNUE",
          latitude: 34.26,
          longitude: -6.58,
        },
        {
          code: "pas un code",
          labelFr: "X",
          labelAr: "س",
          regionCode: "TEST_R1",
          latitude: 34,
          longitude: -6,
        },
        { code: "TEST_FES", labelFr: "Fès", labelAr: "فاس", parentCode: "TEST_FAM" },
      ]);
      expect(cities.errors).toEqual([
        { row: 1, path: "latitude", code: "required" },
        { row: 1, path: "longitude", code: "required" },
        { row: 2, path: "regionCode", code: "unknown" },
        { row: 3, path: expect.any(String) as unknown as string, code: "invalid" },
        { row: 4, path: "parentCode", code: "not_allowed" },
      ]);

      // Bornes et droits : 500 lignes au plus ; ADMIN seulement.
      await importRows(
        "skills",
        Array.from({ length: 501 }, (_, index) => ({
          code: `TEST_S_${String(index)}`,
          labelFr: "X",
          labelAr: "س",
        })),
        true,
        400,
      );
      await call("moderator", "post", "admin/referentials/skills/import", 403, {
        rows: [{ code: "TEST_Y", labelFr: "Y", labelAr: "ي" }],
      });
    });

    it("compétences proposées : validation (création ou rattachement), ajout au profil, refus motivé, notification", async () => {
      const proposal = (
        await call("bob", "post", "candidate/skill-proposals", 201, { label: "Kotlin" })
      )["proposal"] as { id: string };
      const other = (
        await call("bob", "post", "candidate/skill-proposals", 201, { label: "Rust" })
      )["proposal"] as {
        id: string;
      };
      const linked = (await call("bob", "post", "candidate/skill-proposals", 201, { label: "JS" }))[
        "proposal"
      ] as {
        id: string;
      };
      const pending = (await call("moderator", "get", "admin/skill-proposals", 200))["items"] as {
        id: string;
      }[];
      expect(pending.map((item) => item.id)).toEqual(
        expect.arrayContaining([proposal.id, other.id, linked.id]),
      );
      await call("moderator", "post", `admin/skill-proposals/${proposal.id}/approve`, 200, {
        skill: { code: "TEST_KOTLIN", labelFr: "Kotlin", labelAr: "كوتلن" },
      });
      await call("moderator", "post", `admin/skill-proposals/${linked.id}/approve`, 200, {
        skillId: ref["TEST_S1"],
      });
      await call("moderator", "post", `admin/skill-proposals/${other.id}/reject`, 200, {
        reason: "Hors référentiel.",
      });
      await call("moderator", "post", `admin/skill-proposals/${other.id}/approve`, 409, {
        skillId: ref["TEST_S1"],
      });
      await call("moderator", "post", `admin/skill-proposals/${UNKNOWN}/reject`, 404, {
        reason: "x",
      });
      const skills = (await call("bob", "get", "candidate/skills", 200))["items"] as {
        code: string;
      }[];
      expect(skills.map((item) => item.code).sort()).toEqual(["TEST_KOTLIN", "TEST_S1"]);
      const notified = (await notificationsOf(accounts.bob.userId, "SKILL_PROPOSAL")).map(
        (row) => row.data,
      );
      expect(notified).toEqual([
        expect.objectContaining({ label: "Kotlin", status: "APPROVED", addedToProfile: true }),
        expect.objectContaining({ label: "JS", status: "APPROVED" }),
        expect.objectContaining({ label: "Rust", status: "REJECTED", reason: "Hors référentiel." }),
      ]);
      const list = (await call("bob", "get", "notifications", 200))["items"] as Json[];
      expect(list.find((item) => item["type"] === "SKILL_PROPOSAL")).toMatchObject({
        skillProposal: { label: "Rust", status: "REJECTED", reason: "Hors référentiel." },
      });
      await call("alice", "get", "admin/skill-proposals", 403);
    });

    it("gestion des offres : retrait motivé, offre clôturée et jamais republiable, entreprise notifiée, journal", async () => {
      const job = (
        await call("recruiterA", "post", "recruiter/jobs", 201, {
          title: "Offre test",
          description: "Description.",
          occupationId: ref["TEST_DEV"],
          cityId: ref["TEST_CASA"],
          contractTypeId: ref["TEST_CDI"],
        })
      )["job"] as { id: string };
      await call("moderator", "post", `admin/jobs/${job.id}/remove`, 409, { reason: "Brouillon." });
      await call("recruiterA", "post", `recruiter/jobs/${job.id}/publish`, 200);
      const listed = (
        await call("moderator", "get", `admin/jobs?companyId=${companies["recruiterA"]}`, 200)
      )["items"] as { id: string; status: string }[];
      expect(listed).toEqual([expect.objectContaining({ id: job.id, status: "PUBLISHED" })]);
      await call("moderator", "post", `admin/jobs/${job.id}/remove`, 400, {});
      const removed = (
        await call("moderator", "post", `admin/jobs/${job.id}/remove`, 200, {
          reason: "Offre trompeuse.",
        })
      )["job"] as Json;
      expect(removed).toMatchObject({ status: "CLOSED", removal: { reason: "Offre trompeuse." } });
      await call("moderator", "post", `admin/jobs/${job.id}/remove`, 409, { reason: "Encore." });
      // Offre retirée : plus visible des candidats (offre clôturée sans candidature : introuvable).
      await call("alice", "get", `candidate/jobs/${job.id}`, 404);
      const recruiterView = (await call("recruiterA", "get", `recruiter/jobs/${job.id}`, 200))[
        "job"
      ] as Json;
      expect(recruiterView["removal"]).toMatchObject({ reason: "Offre trompeuse." });
      await call("recruiterA", "post", `recruiter/jobs/${job.id}/duplicate`, 404);
      const notified = await notificationsOf(accounts.recruiterA.userId, "JOB_OFFER_REMOVED");
      expect(notified).toEqual([expect.objectContaining({ job_offer_id: job.id })]);
      const view = (
        (await call("recruiterA", "get", "notifications", 200))["items"] as Json[]
      ).find((item) => item["type"] === "JOB_OFFER_REMOVED");
      expect(view).toMatchObject({
        jobTitle: "Offre test",
        removalReason: "Offre trompeuse.",
        target: { jobOfferId: job.id },
      });
      await expectViolation(
        sql().query("UPDATE job_offers SET status = 'PUBLISHED', closed_at = NULL WHERE id = $1", [
          job.id,
        ]),
        SQLSTATE.check,
      );
      await call("recruiterB", "get", "admin/jobs", 403);
    });

    it("contenus : pages versionnées, publiées lisibles sans session ; bannières par public ; communication journalisée", async () => {
      await anonymous("get", "content/pages/TERMS").expect(404);
      const draft = (
        await call("admin", "put", "admin/content/pages/TERMS/fr", 200, {
          title: "Conditions",
          body: "Texte fourni par Choof CV.",
          published: false,
        })
      )["page"] as Json;
      expect(draft).toMatchObject({ version: 1, published: false });
      await anonymous("get", "content/pages/TERMS").expect(404);
      const published = (
        await call("admin", "put", "admin/content/pages/TERMS/fr", 200, {
          title: "Conditions",
          body: "Texte validé.",
          published: true,
        })
      )["page"] as Json;
      expect(published).toMatchObject({ version: 2, published: true });
      expect(
        ((await anonymous("get", "content/pages/TERMS?language=fr").expect(200)).body as Json)[
          "page"
        ],
      ).toMatchObject({
        body: "Texte validé.",
      });
      await anonymous("get", "content/pages/TERMS?language=ar").expect(404);
      await anonymous("get", "content/pages/UNKNOWN").expect(400);
      await call("moderator", "put", "admin/content/pages/FAQ/fr", 403, {
        title: "x",
        body: "y",
        published: true,
      });
      const now = Date.now();
      await call("admin", "post", "admin/content/banners", 201, {
        audience: "RECRUITER",
        language: "fr",
        title: "Maintenance",
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 3_600_000).toISOString(),
      });
      await call("admin", "post", "admin/content/banners", 400, {
        audience: "ALL",
        language: "fr",
        title: "X",
        startsAt: new Date(now).toISOString(),
        endsAt: new Date(now - 1000).toISOString(),
      });
      expect(
        ((await call("recruiterB", "get", "content/banners", 200))["items"] as Json[]).length,
      ).toBe(1);
      expect(((await call("alice", "get", "content/banners", 200))["items"] as Json[]).length).toBe(
        0,
      );
      const sent = await call("admin", "post", "admin/content/announcements", 200, {
        audience: "CANDIDATE",
        title: "Nouveauté",
        body: "Les Speed Meetings arrivent.",
      });
      expect(sent["recipients"]).toBe(3);
      const items = (await call("alice", "get", "notifications", 200))["items"] as Json[];
      expect(items[0]).toMatchObject({
        type: "ANNOUNCEMENT",
        announcement: { title: "Nouveauté", body: "Les Speed Meetings arrivent." },
      });
      expect((await notificationsOf(accounts.recruiterA.userId, "ANNOUNCEMENT")).length).toBe(0);
    });
  });

  describe("fil de découverte (§7.2 « ignorer », anti-répétition)", () => {
    it("ignorer : retiré du fil du recruteur seulement, rétablissable ; liste des profils ignorés", async () => {
      expect(await feedIds("recruiterA")).toContain(video["bob"]);
      await call("recruiterA", "post", `recruiter/candidates/${video["bob"]}/dismiss`, 204);
      await call("recruiterA", "post", `recruiter/candidates/${video["bob"]}/dismiss`, 204);
      expect(await feedIds("recruiterA")).not.toContain(video["bob"]);
      expect(await feedIds("recruiterB")).toContain(video["bob"]);
      const dismissed = (await call("recruiterA", "get", "recruiter/candidate-dismissals", 200))[
        "items"
      ] as {
        candidate: { id: string };
      }[];
      expect(dismissed.map((item) => item.candidate.id)).toEqual([video["bob"]]);
      await call("recruiterA", "get", `recruiter/candidates/${video["bob"]}`, 200);
      await call("recruiterA", "delete", `recruiter/candidates/${video["bob"]}/dismiss`, 204);
      expect(await feedIds("recruiterA")).toContain(video["bob"]);
      await call("recruiterA", "post", `recruiter/candidates/${UNKNOWN}/dismiss`, 404);
      await call("alice", "post", `recruiter/candidates/${video["bob"]}/dismiss`, 403);
    });

    it("anti-répétition : un profil vu 3 fois en 7 jours sort du fil par défaut, reste accessible (includeSeen)", async () => {
      for (let i = 0; i < 2; i += 1) {
        await call("recruiterB", "post", `recruiter/candidates/${video["alice"]}/view`, 204);
      }
      expect(await feedIds("recruiterB")).toContain(video["alice"]);
      await call("recruiterB", "post", `recruiter/candidates/${video["alice"]}/view`, 204);
      expect(await feedIds("recruiterB")).not.toContain(video["alice"]);
      expect(await feedIds("recruiterB", "?includeSeen=true")).toContain(video["alice"]);
      expect(await feedIds("recruiterA")).toContain(video["alice"]);
      await sql().query(
        "UPDATE recruiter_video_views SET last_viewed_at = now() - interval '8 days', first_viewed_at = now() - interval '9 days'",
      );
      expect(await feedIds("recruiterB")).toContain(video["alice"]);
      await call("recruiterB", "post", `recruiter/candidates/${UNKNOWN}/view`, 404);
      const stats = (await call("admin", "get", "admin/stats", 200))["engagement"] as Json;
      expect(stats["videoViewsLast30Days"]).toBe(3);
    });
  });
});
