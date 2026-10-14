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
} from "../../src/auth/verification-sender.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { createTestApp, testConfig } from "../helpers.js";
import { jpeg, mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Sous-titres saisis par le candidat (CDC §6.3) : enregistrement contrôlé, lecture par les recruteurs autorisés,
// copie figée dans la candidature, modération. PostgreSQL et S3 JETABLES ; comptes et textes de TEST.

const cues = [
  { startMs: 0, endMs: 3000, text: "Bonjour, je suis développeuse web." },
  { startMs: 3000, endMs: 7000, text: "Cinq ans d'expérience\nen React et Node." },
];

describe("sous-titres des CV vidéo", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sent: VerificationMessage[] = [];
  const users: Record<string, { token: string; id: string }> = {};
  let videoId = "";
  let jobId = "";

  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const as = (who: string, method: "get" | "post" | "put", path: string) => {
    const agent = request(server());
    return agent[method](`/v1/${path}`).set("Authorization", `Bearer ${users[who]?.token ?? ""}`);
  };
  const subtitles = (body: object) =>
    as("candidat", "put", `candidate/video-cvs/${videoId}/subtitles`).send(body);
  const signup = async (name: string, role: "CANDIDATE" | "RECRUITER") => {
    const identifier = `${name}.subtitles@example.com`;
    await request(server())
      .post("/v1/auth/register")
      .send({
        role,
        identifier,
        password: "mot-de-passe-test",
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    const result = await request(server())
      .post("/v1/auth/verify")
      .send({ identifier, code: sent.findLast((item) => item.to === identifier)?.code })
      .expect(200);
    users[name] = { token: result.body.session.token as string, id: result.body.user.id as string };
  };

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    await migrate({ direction: "up", count: Infinity, database: connectionConfig(postgres) });
    db = await connect(postgres);
    app = await createTestApp({
      config: testConfig({
        database: connectionConfig(postgres) as ReturnType<typeof testConfig>["database"],
        media: s3.config,
      }),
      overrides: [
        {
          token: VERIFICATION_SENDER,
          value: {
            ensureAvailable() {},
            send(message: VerificationMessage) {
              sent.push(message);
              return Promise.resolve();
            },
          },
        },
      ],
    });
    await signup("candidat", "CANDIDATE");
    await signup("recruteur", "RECRUITER");
    await signup("autre", "RECRUITER");
    await sql().query(
      "INSERT INTO users(role,email,password_hash,status,verified_at) VALUES('ADMIN','admin.subtitles@example.com',$1,'ACTIVE',now())",
      [await hashPassword("mot-de-passe-test")],
    );
    users["admin"] = {
      id: "",
      token: (
        await request(server())
          .post("/v1/auth/login")
          .send({ identifier: "admin.subtitles@example.com", password: "mot-de-passe-test" })
          .expect(200)
      ).body.session.token as string,
    };
    await as("candidat", "put", "candidate/profile")
      .send({ firstName: "Candidate", lastName: "Soustitres", visibility: "VISIBLE" })
      .expect(200);
    const company = await sql().query<{ id: string }>(
      "INSERT INTO companies(name) VALUES('Entreprise sous-titres') RETURNING id",
    );
    await sql().query("INSERT INTO company_members(company_id,user_id) VALUES($1,$2)", [
      company.rows[0]?.id,
      users["recruteur"]?.id,
    ]);
    jobId =
      (
        await sql().query<{ id: string }>(
          `INSERT INTO job_offers(company_id,title,description,status,published_at)
           VALUES($1,'Offre sous-titres','Description test','PUBLISHED',now()) RETURNING id`,
          [company.rows[0]?.id],
        )
      ).rows[0]?.id ?? "";
    const family = await sql().query<{ id: string }>(
      "INSERT INTO occupations(code,label_fr,label_ar,kind) VALUES('TEST_SUB_FAMILY','Famille','test','FAMILY') RETURNING id",
    );
    const occupation = await sql().query<{ id: string }>(
      "INSERT INTO occupations(code,label_fr,label_ar,kind,parent_id,parent_kind) VALUES('TEST_SUB_JOB','Métier','test','OCCUPATION',$1,'FAMILY') RETURNING id",
      [family.rows[0]?.id],
    );
    const skill = await sql().query<{ id: string }>(
      "INSERT INTO skills(code,label_fr,label_ar,status) VALUES('TEST_SUB_SKILL','Compétence','test','APPROVED') RETURNING id",
    );
    videoId = (
      await as("candidat", "post", "candidate/video-cvs")
        .attach("video", mp4({ durationMs: 45_000 }), {
          filename: "cv.mp4",
          contentType: "video/mp4",
        })
        .attach("thumbnail", jpeg(1080, 1920), {
          filename: "thumbnail.jpg",
          contentType: "image/jpeg",
        })
        .expect(201)
    ).body.videoCv.id as string;
    // En traitement : durée pas encore confirmée, sous-titres refusés. État forcé une fois le traitement lancé par
    // l'envoi terminé : sinon, avec un vrai FFmpeg, il peut finir entre le forçage et la requête.
    await app.get(CandidateVideoService).processPending(0);
    await sql().query("UPDATE video_cvs SET status = 'PROCESSING' WHERE id = $1", [videoId]);
    await subtitles({ language: "fr", cues }).expect(409);
    await app.get(CandidateVideoService).processPending(0);
    await as("candidat", "put", `candidate/video-cvs/${videoId}/metadata`)
      .send({
        title: "CV sous-titré",
        occupationId: occupation.rows[0]?.id,
        skillIds: [skill.rows[0]?.id],
      })
      .expect(200);
  }, 240_000);

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("enregistrés puis relus par le candidat, retours à la ligne compris", async () => {
    const saved = await subtitles({ language: "fr", cues }).expect(200);
    expect(saved.body.videoCv.subtitles).toEqual({ language: "fr", cues });
    const own = await as("candidat", "get", `candidate/video-cvs/${videoId}`).expect(200);
    expect(own.body.videoCv.subtitles.cues[1].text).toBe(
      "Cinq ans d'expérience\nen React et Node.",
    );
  });

  it("refus : chevauchement, durée hors bornes, fin après la vidéo, texte trop long, trois lignes, langue inconnue", async () => {
    const one = (cue: Record<string, unknown>) => ({
      language: "fr",
      cues: [{ startMs: 0, endMs: 2000, text: "Bonjour", ...cue }],
    });
    for (const body of [
      { language: "fr", cues: [cues[0], { ...cues[1], startMs: 2500 }] },
      one({ endMs: 100 }),
      one({ endMs: 12_000 }),
      one({ startMs: 40_000, endMs: 46_000 }),
      one({ text: "x".repeat(121) }),
      one({ text: "un\ndeux\ntrois" }),
      one({ text: "   " }),
      { language: "en", cues: [] },
      { ...one({}), extra: true },
    ]) {
      await subtitles(body).expect(400);
    }
    const after = await as("candidat", "get", `candidate/video-cvs/${videoId}`).expect(200);
    expect(after.body.videoCv.subtitles).toEqual({ language: "fr", cues });
  });

  it("arabe accepté ; liste vide : sous-titres supprimés", async () => {
    await subtitles({ language: "ar", cues: [{ startMs: 0, endMs: 2000, text: "مرحبا" }] }).expect(
      200,
    );
    const cleared = await subtitles({ language: "fr", cues: [] }).expect(200);
    expect(cleared.body.videoCv.subtitles).toBeNull();
    await subtitles({ language: "fr", cues }).expect(200);
  });

  it("recruteur : indicateur dans le fil et lecture ; autre entreprise sans accès au CV non publié", async () => {
    await as("recruteur", "get", `recruiter/candidates/${videoId}/subtitles`).expect(404);
    await as("candidat", "post", `candidate/video-cvs/${videoId}/publish`).expect(200);
    const feed = await as("recruteur", "get", "recruiter/candidates").expect(200);
    const item = (feed.body.items as { id: string; video: { hasSubtitles: boolean } }[]).find(
      (candidate) => candidate.id === videoId,
    );
    expect(item?.video.hasSubtitles).toBe(true);
    const read = await as("recruteur", "get", `recruiter/candidates/${videoId}/subtitles`).expect(
      200,
    );
    expect(read.body.subtitles).toEqual({ language: "fr", cues });
    await request(server()).get(`/v1/recruiter/candidates/${videoId}/subtitles`).expect(401);
    await as("candidat", "get", `recruiter/candidates/${videoId}/subtitles`).expect(403);
  });

  it("candidature : sous-titres figés avec la vidéo, même si le candidat les modifie ensuite", async () => {
    const applicationId = (
      await as("candidat", "post", "candidate/applications")
        .send({ jobOfferId: jobId, videoCvId: videoId })
        .expect(201)
    ).body.application.id as string;
    await subtitles({
      language: "fr",
      cues: [{ startMs: 0, endMs: 2000, text: "Texte modifié après la candidature." }],
    }).expect(200);
    const detail = await as("recruteur", "get", `recruiter/applications/${applicationId}`).expect(
      200,
    );
    expect(detail.body.application.video.subtitles).toEqual({ language: "fr", cues });
  });

  it("modération : texte visible dans le détail de la vidéo ; export des données du candidat", async () => {
    const moderation = await as("admin", "get", `admin/video-cvs/${videoId}`).expect(200);
    expect(moderation.body.videoCv.subtitles.cues[0].text).toBe(
      "Texte modifié après la candidature.",
    );
    const exported = await as("candidat", "get", "account/data-export").expect(200);
    expect(JSON.stringify(exported.body)).toContain("Texte modifié après la candidature.");
  });

  it("nouvelle vidéo envoyée : anciens sous-titres supprimés (horodatage propre à la vidéo)", async () => {
    await as("candidat", "put", `candidate/video-cvs/${videoId}/media`)
      .attach("video", mp4({ durationMs: 40_000 }), {
        filename: "cv2.mp4",
        contentType: "video/mp4",
      })
      .attach("thumbnail", jpeg(1080, 1920), { filename: "t.jpg", contentType: "image/jpeg" })
      .expect(200);
    const own = await as("candidat", "get", `candidate/video-cvs/${videoId}`).expect(200);
    expect(own.body.videoCv.subtitles).toBeNull();
  });
});
