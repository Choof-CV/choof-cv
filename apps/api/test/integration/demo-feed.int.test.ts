import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupDemoFeed, demoStatus, seedDemoFeed } from "../../db/recette/demo-feed-seed.js";
import { migrate } from "../../db/migrator.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { MEDIA_STORAGE } from "../../src/media/media-storage.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import { VerificationVideoProcessor, VIDEO_PROCESSOR } from "../../src/media/video-processor.js";
import { createTestApp, testConfig } from "../helpers.js";
import { mp4 } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Script de démonstration du fil des talents (db/recette/demo-feed-seed.ts) contre l'API, PostgreSQL 18.6 et un
// stockage S3 JETABLES. Vidéos et référentiels de TEST uniquement.

describe("démonstration du fil des talents (script de remplissage)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  let api = "";
  let videosDir = "";

  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const insert = async (table: string, values: Record<string, unknown>) => {
    const columns = Object.keys(values);
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    return rows[0]?.id ?? "";
  };
  const seed = (dir: string) =>
    seedDemoFeed(sql(), {
      api,
      videosDir: dir,
      password: "mot-de-passe-demo-test",
      afterUpload: async () => {
        await app?.get(CandidateVideoService).processPending(0);
      },
      processingTimeoutMs: 30_000,
      log: () => undefined,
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
        { token: MEDIA_STORAGE, value: storage },
        { token: VIDEO_PROCESSOR, value: new VerificationVideoProcessor(storage) },
      ],
    });
    await app.listen(0, "127.0.0.1");
    api = `http://127.0.0.1:${String((app.getHttpServer().address() as AddressInfo).port)}`;

    const region = await insert("regions", {
      code: "TEST_R1",
      label_fr: "Région 1",
      label_ar: "جهة",
    });
    await insert("cities", {
      code: "TEST_CASA",
      label_fr: "Casablanca",
      label_ar: "مدينة",
      region_id: region,
      latitude: 33.57,
      longitude: -7.59,
    });
    const family = await insert("occupations", {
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
      parent_id: family,
      parent_kind: "FAMILY",
    });
    await insert("skills", {
      code: "TEST_JS",
      label_fr: "JavaScript",
      label_ar: "مهارة",
      status: "APPROVED",
    });

    videosDir = mkdtempSync(join(tmpdir(), "choofcv-demo-feed-"));
    writeFileSync(join(videosDir, "sara.mp4"), mp4());
    writeFileSync(join(videosDir, "youssef.mp4"), mp4());
    writeFileSync(join(videosDir, "paysage.mp4"), mp4({ width: 1920, height: 1080 }));
    writeFileSync(
      join(videosDir, "demo.json"),
      JSON.stringify([
        {
          file: "sara.mp4",
          firstName: "Sara",
          title: "Développeuse web",
          occupation: "Développeur",
          city: "TEST_CASA",
          skills: ["JavaScript"],
        },
        { file: "youssef.mp4", firstName: "Youssef" },
        { file: "paysage.mp4", firstName: "Paysage" },
        { file: "absente.mp4", firstName: "Absente" },
      ]),
    );
  }, 180_000);

  afterAll(async () => {
    rmSync(videosDir, { recursive: true, force: true });
    await app?.close();
    await db?.end();
    await Promise.all([postgres?.stop(), s3?.container.stop()]);
  });

  it("publie un CV vidéo par vidéo valide, par les routes réelles ; signale les autres sans s'arrêter", async () => {
    const report = await seed(videosDir);
    expect(report.published.map((item) => item.file)).toEqual(["sara.mp4", "youssef.mp4"]);
    expect(report.published.map((item) => item.email)).toEqual([
      "demo-feed-1@choofcv.test",
      "demo-feed-2@choofcv.test",
    ]);
    expect(report.failed.map((item) => item.file)).toEqual(["paysage.mp4", "absente.mp4"]);
    expect(report.failed[0]?.reason).toContain("orientation");

    const { rows } = await sql().query<{
      first_name: string;
      headline: string;
      visibility: string;
      title: string;
      status: string;
      occupation: string;
      skills: string[];
    }>(
      `SELECT p.first_name, p.headline, p.visibility, v.title, v.status, o.label_fr AS occupation,
         array(SELECT s.label_fr FROM video_cv_skills vs JOIN skills s ON s.id = vs.skill_id WHERE vs.video_cv_id = v.id) AS skills
       FROM video_cvs v JOIN candidate_profiles p ON p.user_id = v.user_id JOIN occupations o ON o.id = v.occupation_id
       ORDER BY p.first_name`,
    );
    expect(rows).toEqual([
      {
        first_name: "Sara",
        headline: "Profil de démonstration",
        visibility: "VISIBLE",
        title: "Développeuse web",
        status: "PUBLISHED",
        occupation: "Développeur",
        skills: ["JavaScript"],
      },
      {
        first_name: "Youssef",
        headline: "Profil de démonstration",
        visibility: "VISIBLE",
        title: "CV vidéo de démonstration 2",
        status: "PUBLISHED",
        occupation: "Développeur",
        skills: ["JavaScript"],
      },
    ]);
    expect(await demoStatus(sql())).toEqual({ accounts: 3, publishedVideos: 2, otherVideos: 0 });
  });

  it("une nouvelle exécution numérote à la suite, sans toucher aux comptes existants", async () => {
    const dir = mkdtempSync(join(tmpdir(), "choofcv-demo-feed-"));
    try {
      writeFileSync(join(dir, "autre.mp4"), mp4());
      const report = await seed(dir);
      expect(report.published.map((item) => item.email)).toEqual(["demo-feed-4@choofcv.test"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("le nettoyage supprime tous les candidats de démonstration et met leurs fichiers en file de suppression", async () => {
    expect(await cleanupDemoFeed(sql())).toBe(4);
    expect(await demoStatus(sql())).toEqual({ accounts: 0, publishedVideos: 0, otherVideos: 0 });
    const { rows } = await sql().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM media_storage_deletions",
    );
    expect(rows[0]?.n).toBeGreaterThan(0);
  });
});
