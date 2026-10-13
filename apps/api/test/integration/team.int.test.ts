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
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Équipe de l'entreprise et partage de profils (CDC §7.2 « partager dans l'équipe ») avec PostgreSQL 18.6 et un
// stockage S3 JETABLES. Comptes et textes de TEST uniquement.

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
type Who = "alice" | "rep" | "colleague" | "outsider" | "admin";
const PASSWORD = "mot-de-passe-test";
const EMAILS: Record<Exclude<Who, "admin">, string> = {
  alice: "alice.team@example.com",
  rep: "rep.team@example.com",
  colleague: "collegue.team@example.com",
  outsider: "autre.team@example.com",
};

describe("équipe de l'entreprise et partage de profils (§7.2)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let db: pg.Client | undefined;
  let app: NestExpressApplication | undefined;
  const sender = new CapturingSender();
  const accounts = {} as Record<Who, { token: string; userId: string }>;
  let companyId = "";
  let video = "";
  let invitation = "";
  let city = "";
  let sector = "";

  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const as = (who: Who, method: Method, path: string) => {
    const agent = request(server());
    return agent[method](`/v1/${path}`).set("Authorization", `Bearer ${accounts[who].token}`);
  };
  const call = async (who: Who, method: Method, path: string, status: number, body?: Json) => {
    const test = as(who, method, path);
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
  const companyBody = (name: string, email: string) => ({
    name,
    sectorId: sector,
    cityId: city,
    description: "Présentation.",
    representative: {
      firstName: "Rita",
      lastName: "Recrute",
      jobTitle: "RH",
      professionalEmail: email,
      professionalPhone: "0612345678",
    },
  });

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
        database: connectionConfig(postgres) as ReturnType<typeof testConfig>["database"],
        media: s3.config,
      }),
      overrides: [
        { token: VERIFICATION_SENDER, value: sender },
        { token: MEDIA_STORAGE, value: storage },
        { token: VIDEO_PROCESSOR, value: new VerificationVideoProcessor(storage) },
      ],
    });
    accounts.alice = await signUp(EMAILS.alice, "CANDIDATE");
    for (const who of ["rep", "colleague", "outsider"] as const) {
      accounts[who] = await signUp(EMAILS[who], "RECRUITER");
    }
    const admin = await sql().query<{ id: string }>(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ('ADMIN', 'admin.team@example.com', $1, 'ACTIVE', now()) RETURNING id`,
      [await hashPassword(PASSWORD)],
    );
    const login = await request(server())
      .post("/v1/auth/login")
      .send({ identifier: "admin.team@example.com", password: PASSWORD })
      .expect(200);
    accounts.admin = { token: login.body.session.token as string, userId: admin.rows[0]?.id ?? "" };

    const id = async (query: string, values: unknown[] = []) =>
      (await sql().query<{ id: string }>(query, values)).rows[0]?.id ?? "";
    const region = await id(
      "INSERT INTO regions (code, label_fr, label_ar) VALUES ('TEAM_R', 'Région', 'جهة') RETURNING id",
    );
    city = await id(
      `INSERT INTO cities (code, label_fr, label_ar, region_id, latitude, longitude)
       VALUES ('TEAM_CASA', 'Casablanca', 'مدينة', $1, 33.57, -7.59) RETURNING id`,
      [region],
    );
    sector = await id(
      "INSERT INTO sectors (code, label_fr, label_ar) VALUES ('TEAM_SECTOR', 'Secteur', 'قطاع') RETURNING id",
    );
    const family = await id(
      `INSERT INTO occupations (code, label_fr, label_ar, kind)
       VALUES ('TEAM_FAM', 'Famille', 'عائلة', 'FAMILY') RETURNING id`,
    );
    const occupation = await id(
      `INSERT INTO occupations (code, label_fr, label_ar, kind, parent_id, parent_kind)
       VALUES ('TEAM_DEV', 'Développeur', 'مهنة', 'OCCUPATION', $1, 'FAMILY') RETURNING id`,
      [family],
    );
    const skill = await id(
      `INSERT INTO skills (code, label_fr, label_ar, status)
       VALUES ('TEAM_JS', 'JavaScript', 'مهارة', 'APPROVED') RETURNING id`,
    );

    await call("alice", "put", "candidate/profile", 200, {
      firstName: "Alice",
      lastName: "Test",
      cityId: city,
      availability: "IMMEDIATE",
      visibility: "VISIBLE",
    });
    const created = await as("alice", "post", "candidate/video-cvs")
      .attach("video", mp4(), { filename: "video.mp4", contentType: "video/mp4" })
      .attach("thumbnail", jpeg(540, 960), { filename: "miniature.jpg", contentType: "image/jpeg" })
      .expect(201);
    video = created.body.videoCv.id as string;
    await app.get(CandidateVideoService).processPending(0);
    await call("alice", "put", `candidate/video-cvs/${video}/metadata`, 200, {
      title: "Ma vidéo",
      occupationId: occupation,
      skillIds: [skill],
    });
    await call("alice", "post", `candidate/video-cvs/${video}/publish`, 200);

    const company = await call(
      "rep",
      "post",
      "recruiter/company",
      201,
      companyBody("Atlas Test", "rep.pro@example.com"),
    );
    companyId = (company["company"] as { id: string }).id;
    await call("admin", "post", `admin/companies/${companyId}/verify`, 200, {});
  }, 300_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("le représentant invite un collègue par e-mail ; doublon refusé", async () => {
    const team = (
      await call("rep", "post", "recruiter/team/invitations", 201, {
        email: " Collegue.Team@Example.com ",
      })
    )["team"] as { invitations: { id: string; email: string }[]; canManage: boolean };
    expect(team.canManage).toBe(true);
    expect(team.invitations.map((i) => i.email)).toEqual([EMAILS.colleague]);
    invitation = team.invitations[0]?.id ?? "";
    expect(
      errors(
        await call("rep", "post", "recruiter/team/invitations", 409, { email: EMAILS.colleague }),
      ),
    ).toEqual([{ path: "email", code: "already_invited" }]);
  });

  it("seul le compte vérifié portant cette adresse accepte ; il rejoint l'entreprise sans la gérer", async () => {
    expect(
      (await call("outsider", "get", "recruiter/team/invitations/received", 200))["items"],
    ).toEqual([]);
    const person = { firstName: "Karim", lastName: "Collègue", jobTitle: "Chargé de recrutement" };
    await call("outsider", "post", `recruiter/team/invitations/${invitation}/accept`, 404, person);
    const received = (await call("colleague", "get", "recruiter/team/invitations/received", 200))[
      "items"
    ] as Json[];
    expect(received).toMatchObject([
      { id: invitation, company: { id: companyId, name: "Atlas Test" } },
    ]);
    await call("colleague", "post", `recruiter/team/invitations/${invitation}/accept`, 204, person);
    await call("colleague", "post", `recruiter/team/invitations/${invitation}/accept`, 409, person);

    const company = (await call("colleague", "get", "recruiter/company", 200))["company"] as Json;
    expect(company).toMatchObject({
      id: companyId,
      isRepresentative: false,
      representative: { firstName: "Rita", professionalEmail: "rep.pro@example.com" },
    });
    expect(
      errors(
        await call(
          "colleague",
          "put",
          "recruiter/company",
          403,
          companyBody("Autre nom", "x.pro@example.com"),
        ),
      ),
    ).toEqual([{ path: "company", code: "not_representative" }]);
    await call("colleague", "post", "recruiter/team/invitations", 403, { email: "x@example.com" });

    const team = (await call("colleague", "get", "recruiter/team", 200))["team"] as {
      members: Json[];
      invitations: Json[];
      canManage: boolean;
    };
    expect(team.canManage).toBe(false);
    expect(team.invitations).toEqual([]);
    expect(team.members).toMatchObject([
      { userId: accounts.rep.userId, isRepresentative: true, isMe: false },
      {
        userId: accounts.colleague.userId,
        firstName: "Karim",
        isRepresentative: false,
        isMe: true,
      },
    ]);
  });

  it("partage d'un profil visible avec un collègue, avec un mot ; lu ; jamais hors de l'équipe", async () => {
    expect(
      errors(
        await call("rep", "post", "recruiter/team/shares", 400, {
          videoCvId: video,
          toUserId: accounts.outsider.userId,
        }),
      ),
    ).toEqual([{ path: "toUserId", code: "not_member" }]);
    await call("rep", "post", "recruiter/team/shares", 201, {
      videoCvId: video,
      toUserId: accounts.colleague.userId,
      note: "Profil intéressant pour le poste front-end",
    });
    const received = (await call("colleague", "get", "recruiter/team/shares", 200))[
      "items"
    ] as Json[];
    expect(received).toMatchObject([
      {
        videoCvId: video,
        candidate: { firstName: "Alice", lastName: "Test" },
        from: "Rita Recrute",
        to: "Karim Collègue",
        note: "Profil intéressant pour le poste front-end",
        read: false,
      },
    ]);
    await call(
      "colleague",
      "post",
      `recruiter/team/shares/${String(received[0]?.["id"])}/read`,
      204,
    );
    await call("rep", "post", `recruiter/team/shares/${String(received[0]?.["id"])}/read`, 404);
    expect((await call("colleague", "get", "recruiter/team/shares", 200))["items"]).toMatchObject([
      { read: true },
    ]);
    expect((await call("rep", "get", "recruiter/team/shares?box=sent", 200))["items"]).toHaveLength(
      1,
    );

    // Le candidat masque son profil : le partage disparaît.
    await sql().query("UPDATE candidate_profiles SET visibility = 'HIDDEN' WHERE user_id = $1", [
      accounts.alice.userId,
    ]);
    expect((await call("colleague", "get", "recruiter/team/shares", 200))["items"]).toEqual([]);
    await call("rep", "post", "recruiter/team/shares", 404, {
      videoCvId: video,
      toUserId: accounts.colleague.userId,
    });
    await sql().query("UPDATE candidate_profiles SET visibility = 'VISIBLE' WHERE user_id = $1", [
      accounts.alice.userId,
    ]);
  });

  it("le représentant retire un collègue : il quitte l'entreprise et ses partages reçus disparaissent", async () => {
    await call("colleague", "post", `recruiter/team/members/${accounts.rep.userId}/remove`, 403);
    await call("rep", "post", `recruiter/team/members/${accounts.rep.userId}/remove`, 409);
    const team = (
      await call("rep", "post", `recruiter/team/members/${accounts.colleague.userId}/remove`, 200)
    )["team"] as { members: Json[] };
    expect(team.members).toHaveLength(1);
    await call("colleague", "get", "recruiter/team", 409);
    const left = await sql().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM team_shares WHERE to_user_id = $1",
      [accounts.colleague.userId],
    );
    expect(left.rows[0]?.n).toBe(0);
  });
});
