import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../db/migrator.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Cycle de vie des migrations (D-007) sur une base PostgreSQL 18.6 isolée : jamais sur la base de développement.
const API_DIR = fileURLToPath(new URL("../..", import.meta.url));
const LOT08 = "20260927120000000_lot08_referentials";
const LOT09 = "20260927200000000_lot09_auth";
const LOT3B = "20260928090000000_lot3b_candidate_profiles";
const LOT3C = "20260928150000000_lot3c_candidate_profile_sections";
const LOT3C_PROPOSALS = "20260928180000000_lot3c_candidate_skill_proposals";
const LOT3D = "20260929090000000_lot3d_candidate_media";
const LOT3E = "20260930090000000_lot3e_video_cvs";
const LOT3F = "20261001090000000_lot3f_jobs_applications";
const LOT4 = "20261002090000000_lot4_recruiter_company";
const LOT3H = "20261003090000000_lot3h_recruiter_discovery";
const LOT3I = "20261004090000000_lot3i_invitations";
/** Toutes les migrations, dans l'ordre d'application. */
const ALL = [LOT08, LOT09, LOT3B, LOT3C, LOT3C_PROPOSALS, LOT3D, LOT3E, LOT3F, LOT4, LOT3H, LOT3I];
const AUTH_TABLES = ["sessions", "user_consents", "users", "verification_codes"];
const PROFILE_TABLES = [
  "candidate_educations",
  "candidate_experiences",
  "candidate_languages",
  "candidate_media",
  "candidate_mobility_regions",
  "candidate_profiles",
  "candidate_skill_proposals",
  "candidate_skills",
  "media_storage_deletions",
  "media_storage_references",
  "video_cv_settings",
  "video_cv_skills",
  "video_cvs",
];
const JOB_TABLES = [
  "application_notes",
  "application_status_history",
  "applications",
  "candidate_job_favorites",
  "companies",
  "company_members",
  "invitations",
  "job_offer_languages",
  "job_offer_skills",
  "job_offers",
  "recruiter_candidate_favorites",
  "recruiter_settings",
];
const REFERENTIAL_TABLES = [
  "cities",
  "contract_types",
  "education_levels",
  "languages",
  "occupations",
  "regions",
  "sectors",
  "skills",
];
// Identifiant du verrou consultatif de node-pg-migrate (PG_MIGRATE_LOCK_ID).
const MIGRATION_LOCK_ID = "7241865325823964";

describe("migrations SQL versionnées (Testcontainers)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let client: pg.Client | undefined;

  const db = () => {
    if (!client) {
      throw new Error("base non démarrée");
    }
    return client;
  };
  const run = (direction: "up" | "down", count = Number.POSITIVE_INFINITY) => {
    if (!container) {
      throw new Error("base non démarrée");
    }
    return migrate({ direction, count, database: connectionConfig(container) });
  };
  const tables = async () =>
    (
      await db().query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
      )
    ).rows.map((row) => row.table_name);
  const appliedMigrations = async () =>
    (await db().query<{ name: string }>("SELECT name FROM schema_migrations ORDER BY id")).rows.map(
      (row) => row.name,
    );

  /** Empreinte complète du schéma public : colonnes, contraintes, index, déclencheurs, fonctions. */
  const schemaSnapshot = async () => {
    const queries = {
      columns: `SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
                FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`,
      constraints: `SELECT conrelid::regclass::text AS relation, conname, pg_get_constraintdef(oid) AS definition
                    FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2`,
      indexes: `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1`,
      triggers: `SELECT tgrelid::regclass::text AS relation, tgname, pg_get_triggerdef(oid) AS definition
                 FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2`,
      functions: `SELECT proname, pg_get_functiondef(oid) AS definition
                  FROM pg_proc WHERE pronamespace = 'public'::regnamespace ORDER BY 1`,
    };
    const snapshot: Record<string, unknown[]> = {};
    for (const [name, sql] of Object.entries(queries)) {
      snapshot[name] = (await db().query(sql)).rows;
    }
    return snapshot;
  };

  let snapshotAfterFirstUp: Record<string, unknown[]> | undefined;

  beforeAll(async () => {
    container = await startPostgres();
    client = await connect(container);
  });

  afterAll(async () => {
    await client?.end();
    await container?.stop();
  });

  it("le répertoire contient la migration LOT 08", () => {
    expect(readdirSync(MIGRATIONS_DIR)).toContain(`${LOT08}.sql`);
  });

  it("base vide : aucune table avant la première migration", async () => {
    expect(await tables()).toEqual([]);
  });

  it("up sur base vide : applique la migration LOT 08 et crée les 8 référentiels", async () => {
    expect(await run("up")).toEqual(ALL);
    expect(await tables()).toEqual(
      [
        ...REFERENTIAL_TABLES,
        ...AUTH_TABLES,
        ...PROFILE_TABLES,
        ...JOB_TABLES,
        "schema_migrations",
      ].sort(),
    );
    expect(await appliedMigrations()).toEqual(ALL);
    snapshotAfterFirstUp = await schemaSnapshot();
  });

  it("deuxième up : aucune migration exécutée, schéma et suivi inchangés (idempotence)", async () => {
    expect(await run("up")).toEqual([]);
    expect(await appliedMigrations()).toEqual(ALL);
    expect(await schemaSnapshot()).toEqual(snapshotAfterFirstUp);
  });

  it("exécution simultanée refusée : verrou consultatif détenu par un autre processus", async () => {
    if (!container) {
      throw new Error("base non démarrée");
    }
    const other = await connect(container);
    try {
      await other.query(`SELECT pg_advisory_lock(${MIGRATION_LOCK_ID})`);
      await expect(run("down")).rejects.toThrow(/Another migration is already running/);
      expect(await appliedMigrations()).toEqual(ALL);
    } finally {
      await other.query(`SELECT pg_advisory_unlock(${MIGRATION_LOCK_ID})`);
      await other.end();
    }
  });

  it("rollback complet : down supprime tables, déclencheurs, index et fonctions du LOT 08", async () => {
    expect(await run("down")).toEqual([
      LOT3I,
      LOT3H,
      LOT4,
      LOT3F,
      LOT3E,
      LOT3D,
      LOT3C_PROPOSALS,
      LOT3C,
      LOT3B,
      LOT09,
      LOT08,
    ]);
    expect(await tables()).toEqual(["schema_migrations"]);
    expect(await appliedMigrations()).toEqual([]);
    const leftovers = await schemaSnapshot();
    expect(leftovers["functions"]).toEqual([]);
    expect(leftovers["triggers"]).toEqual([]);
    expect(leftovers["indexes"]).toEqual([
      {
        indexname: "schema_migrations_pkey",
        indexdef:
          "CREATE UNIQUE INDEX schema_migrations_pkey ON public.schema_migrations USING btree (id)",
      },
    ]);
  });

  it("down sur une base déjà annulée : aucune migration exécutée", async () => {
    expect(await run("down")).toEqual([]);
    expect(await tables()).toEqual(["schema_migrations"]);
  });

  it("échec en cours de migration : transaction annulée, aucun objet partiel ni suivi", async () => {
    // Objet en conflit avec la migration : `CREATE TABLE cities` échoue après la création de `regions`.
    await db().query("CREATE TABLE cities (conflict integer)");
    await expect(run("up")).rejects.toThrow(/relation "cities" already exists/);
    expect(await tables()).toEqual(["cities", "schema_migrations"]);
    expect(await appliedMigrations()).toEqual([]);
    await db().query("DROP TABLE cities");
  });

  it("nouvelle migration après rollback : schéma identique à la première application", async () => {
    expect(await run("up")).toEqual(ALL);
    expect(await schemaSnapshot()).toEqual(snapshotAfterFirstUp);
  });

  describe("commande db/cli.ts (processus séparé, mot de passe lu depuis un fichier)", () => {
    let secretsDir: string | undefined;

    const cli = (command: string) => {
      if (!container || !secretsDir) {
        throw new Error("base non démarrée");
      }
      const passwordFile = join(secretsDir, "password");
      return spawnSync(process.execPath, ["db/cli.ts", command], {
        cwd: API_DIR,
        encoding: "utf8",
        env: {
          PATH: process.env["PATH"] ?? "",
          DATABASE_HOST: container.getHost(),
          DATABASE_PORT: String(container.getPort()),
          DATABASE_NAME: container.getDatabase(),
          DATABASE_USER: container.getUsername(),
          DATABASE_PASSWORD_FILE: passwordFile,
        },
      });
    };

    beforeAll(() => {
      secretsDir = mkdtempSync(join(tmpdir(), "choofcv-migrate-"));
      writeFileSync(join(secretsDir, "password"), `${container?.getPassword() ?? ""}\n`, {
        mode: 0o600,
      });
    });

    afterAll(() => {
      if (secretsDir) {
        rmSync(secretsDir, { recursive: true, force: true });
      }
    });

    it("down annule la dernière migration, up la réapplique, un second up ne fait rien", async () => {
      const down = cli("down");
      expect(down.status, down.stderr).toBe(0);
      expect(down.stdout).toContain(`Annulées : ${LOT3I}`);
      expect(await appliedMigrations()).toEqual([
        LOT08,
        LOT09,
        LOT3B,
        LOT3C,
        LOT3C_PROPOSALS,
        LOT3D,
        LOT3E,
        LOT3F,
        LOT4,
        LOT3H,
      ]);

      const up = cli("up");
      expect(up.status, up.stderr).toBe(0);
      expect(up.stdout).toContain(`Appliquées : ${LOT3I}`);
      expect(await appliedMigrations()).toEqual(ALL);

      const again = cli("up");
      expect(again.status, again.stderr).toBe(0);
      expect(again.stdout).toContain("Aucune migration à exécuter (up).");
      expect(await schemaSnapshot()).toEqual(snapshotAfterFirstUp);

      for (const result of [down, up, again]) {
        expect(result.stdout + result.stderr).not.toContain(container?.getPassword());
      }
    });
  });
});
