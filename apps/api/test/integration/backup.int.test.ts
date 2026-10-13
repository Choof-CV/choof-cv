import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import type { DatabaseConfig } from "../../src/config/app-config.js";
import { S3MediaStorage } from "../../src/media/s3-media-storage.js";
import {
  createBackup,
  readManifest,
  restoreBackup,
  verifyBackup,
} from "../../src/operations/backup.js";
import { hashPassword } from "../../src/auth/credentials.js";
import { jpeg } from "../media-fixtures.js";
import { connect, connectionConfig, startPostgres } from "./database.js";
import { type StartedS3, startS3 } from "./seaweedfs.js";

// Sauvegarde ET restauration démontrées (CDC §11, §15 « Sauvegarde ») : PostgreSQL 18.6 et stockage S3 JETABLES,
// vrais pg_dump / pg_restore 18.6 (image épinglée, scripts/pg-client-docker.sh). Données de TEST uniquement.

const WRAPPER = fileURLToPath(new URL("../../scripts/pg-client-docker.sh", import.meta.url));
const tools = { wrapper: WRAPPER };

describe("sauvegarde et restauration de la base et des fichiers", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let s3: StartedS3 | undefined;
  let db: pg.Client | undefined;
  let storage: S3MediaStorage;
  let directory = "";
  let database: DatabaseConfig;
  const logoKey = `candidate-media/${randomUUID()}`;
  const logo = jpeg(64, 64);
  let backupPath = "";

  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const counts = async (client: pg.Client) =>
    (
      await client.query<{ users: number; companies: number; logos: number }>(
        `SELECT (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM companies) AS companies,
                (SELECT count(*)::int FROM companies WHERE logo_key IS NOT NULL) AS logos`,
      )
    ).rows[0];

  beforeAll(async () => {
    [postgres, s3] = await Promise.all([startPostgres(), startS3()]);
    database = connectionConfig(postgres) as DatabaseConfig;
    await migrate({ direction: "up", count: Infinity, database });
    db = await connect(postgres);
    storage = new S3MediaStorage(s3.config);
    directory = mkdtempSync(join(tmpdir(), "choofcv-backup-it-"));
    await sql().query(
      `INSERT INTO users (role, email, password_hash, status, verified_at)
       VALUES ('CANDIDATE', 'sauvegarde@example.com', $1, 'ACTIVE', now())`,
      [await hashPassword("mot-de-passe-test")],
    );
    await storage.put(logoKey, logo, "image/jpeg");
    await sql().query(
      `INSERT INTO companies (name, logo_key, logo_mime, logo_size_bytes, logo_width, logo_height, logo_sha256)
       VALUES ('Entreprise sauvegardée', $1, 'image/jpeg', $2, 64, 64, encode(sha256($3), 'hex'))`,
      [logoKey, logo.length, logo],
    );
  }, 240_000);

  afterAll(async () => {
    await db?.end();
    await postgres?.stop();
    await s3?.container.stop();
    if (directory !== "") rmSync(directory, { recursive: true, force: true });
  });

  it("sauvegarde complète : dump PostgreSQL, fichiers référencés, manifeste avec empreintes", async () => {
    const result = await createBackup({ database, storage, directory, tools });
    backupPath = result.path;
    expect(result.manifest.complete).toBe(true);
    expect(result.manifest.database.serverVersion).toMatch(/^18\.6/);
    expect(result.manifest.database.migrations.length).toBeGreaterThan(20);
    expect(result.manifest.media.items).toEqual([
      expect.objectContaining({ key: logoKey, bytes: logo.length }),
    ]);
    expect(await verifyBackup(backupPath)).toEqual([]);
    // Aucun secret dans le manifeste.
    expect(readFileSync(join(backupPath, "manifest.json"), "utf8")).not.toContain(
      database.password,
    );
  });

  it("fichier altéré : détecté par la vérification, restauration refusée", async () => {
    const file = join(backupPath, readManifest(backupPath).media.items[0]?.file ?? "");
    const original = readFileSync(file);
    writeFileSync(file, Buffer.concat([original, Buffer.from("x")]));
    expect((await verifyBackup(backupPath)).join()).toMatch(/empreinte différente/);
    await expect(
      restoreBackup({
        path: backupPath,
        database,
        targetDatabase: "choofcv_refused",
        storage,
        tools,
      }),
    ).rejects.toThrow(/non intègre/);
    writeFileSync(file, original);
    expect(await verifyBackup(backupPath)).toEqual([]);
  });

  it("perte de la base et du fichier : restauration dans une nouvelle base, fichier réécrit à l'identique", async () => {
    await storage.delete(logoKey);
    const result = await restoreBackup({
      path: backupPath,
      database,
      targetDatabase: "choofcv_restored",
      storage,
      tools,
    });
    expect(result).toEqual({
      database: "choofcv_restored",
      tables: expect.any(Number) as number,
      mediaWritten: 1,
      mediaAlreadyPresent: 0,
    });
    expect((await storage.get(logoKey))?.equals(logo)).toBe(true);
    const restored = new pg.Client({ ...database, database: "choofcv_restored" });
    await restored.connect();
    try {
      expect(await counts(restored)).toEqual(await counts(sql()));
      const { rows } = await restored.query<{ name: string }>(
        "SELECT name FROM companies WHERE logo_key = $1",
        [logoKey],
      );
      expect(rows[0]?.name).toBe("Entreprise sauvegardée");
    } finally {
      await restored.end();
    }
  });

  it("base cible existante (dont la source) : restauration refusée, rien n'est modifié", async () => {
    for (const targetDatabase of ["choofcv_restored", database.database]) {
      await expect(
        restoreBackup({ path: backupPath, database, targetDatabase, storage, tools }),
      ).rejects.toThrow(/existe déjà/);
    }
    await expect(
      restoreBackup({ path: backupPath, database, targetDatabase: 'x"; DROP', storage, tools }),
    ).rejects.toThrow(/invalide/);
  });

  it("lignes restaurées différentes du manifeste : restauration en échec", async () => {
    const path = join(backupPath, "manifest.json");
    const original = readFileSync(path, "utf8");
    const manifest = JSON.parse(original) as { database: { tables: Record<string, number> } };
    manifest.database.tables["users"] = (manifest.database.tables["users"] ?? 0) + 1;
    writeFileSync(path, JSON.stringify(manifest));
    try {
      await expect(
        restoreBackup({
          path: backupPath,
          database,
          targetDatabase: "choofcv_counts",
          storage: null,
          tools,
        }),
      ).rejects.toThrow(/lignes restaurées différentes : users/);
    } finally {
      writeFileSync(path, original);
    }
  });

  it("fichier référencé absent du stockage : sauvegarde marquée incomplète", async () => {
    const lost = `candidate-media/${randomUUID()}`;
    await sql().query(
      `INSERT INTO companies (name, logo_key, logo_mime, logo_size_bytes, logo_width, logo_height, logo_sha256)
       VALUES ('Logo perdu', $1, 'image/jpeg', 10, 64, 64, repeat('0', 64))`,
      [lost],
    );
    const result = await createBackup({
      database,
      storage,
      directory,
      tools,
      now: () => new Date("2030-01-01T00:00:00Z"),
    });
    expect(result.manifest.complete).toBe(false);
    expect(result.manifest.media.missing).toEqual([lost]);
    expect((await verifyBackup(result.path)).join()).toMatch(/absent/);
    await sql().query("DELETE FROM companies WHERE logo_key = $1", [lost]);
  });

  it("conservation : seules les N sauvegardes complètes les plus récentes sont gardées", async () => {
    for (const day of ["2030-02-01", "2030-02-02", "2030-02-03"]) {
      await createBackup({
        database,
        storage,
        directory,
        tools,
        keep: 2,
        now: () => new Date(`${day}T00:00:00Z`),
      });
    }
    const kept = readdirSync(directory).filter((entry) => {
      try {
        return readManifest(join(directory, entry)).complete;
      } catch {
        return false;
      }
    });
    expect(kept.sort()).toEqual(["choofcv-20300202T000000Z", "choofcv-20300203T000000Z"]);
    // La sauvegarde incomplète n'est jamais comptée ni supprimée automatiquement.
    expect(readdirSync(directory)).toContain("choofcv-20300101T000000Z");
  });
});
