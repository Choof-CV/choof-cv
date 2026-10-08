import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, MIGRATIONS_TABLE } from "../db/migrator.js";

const API_DIR = fileURLToPath(new URL("..", import.meta.url));
const migrationFiles = readdirSync(MIGRATIONS_DIR).sort();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/** Lance la commande de migration sans base de données (arguments ou configuration invalides). */
function runCli(args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, ["db/cli.ts", ...args], {
    cwd: API_DIR,
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "", ...env },
  });
}

describe("fichiers de migration (D-007)", () => {
  it("contient uniquement des fichiers SQL horodatés <AAAAMMJJHHMMSSmmm>_<nom>.sql", () => {
    expect(migrationFiles.length).toBeGreaterThan(0);
    for (const file of migrationFiles) {
      expect(file).toMatch(/^\d{17}_[a-z0-9_]+\.sql$/);
    }
  });

  it("chaque migration a exactement une section « Up Migration » suivie d'une section « Down Migration »", () => {
    for (const file of migrationFiles) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
      const ups = [...sql.matchAll(/^\s*--[\s-]*up\s+migration/gim)];
      const downs = [...sql.matchAll(/^\s*--[\s-]*down\s+migration/gim)];
      expect(ups, file).toHaveLength(1);
      expect(downs, file).toHaveLength(1);
      expect(ups[0]?.index ?? -1).toBeLessThan(downs[0]?.index ?? -1);
      const up = sql.slice(ups[0]?.index ?? 0, downs[0]?.index ?? 0);
      const down = sql.slice(downs[0]?.index ?? 0);
      // Toute table créée est supprimée au retour arrière ; une migration sans table (contraintes seulement,
      // ex. Lot 9 consolidation) doit tout de même défaire ses changements.
      if (/CREATE TABLE/i.test(up)) expect(down, file).toMatch(/DROP TABLE/);
      expect(/\S/.test(down.replace(/--.*$/gm, "")), file).toBe(true);
    }
  });

  it("la migration LOT 08 ne contient aucune donnée ni aucune extension hors périmètre", () => {
    const sql = readFileSync(
      join(MIGRATIONS_DIR, "20260927120000000_lot08_referentials.sql"),
      "utf8",
    );
    const statements = sql.replace(/--.*$/gm, "");
    expect(statements).not.toMatch(/\bINSERT\b|\bCOPY\b/i);
    expect(statements).not.toMatch(/CREATE\s+EXTENSION|pg_trgm|unaccent/i);
  });

  it("utilise la table de suivi schema_migrations", () => {
    expect(MIGRATIONS_TABLE).toBe("schema_migrations");
  });
});

describe("séparation migrations / API (D-007)", () => {
  it("aucun fichier de src/ n'importe l'outil de migration (jamais de migration au démarrage)", () => {
    const offenders = sourceFiles(join(API_DIR, "src")).filter((file) =>
      /node-pg-migrate|db\/migrator|db\/cli/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("node-pg-migrate est un outil épinglé (devDependencies), absent des dépendances d'exécution", () => {
    const manifest = JSON.parse(readFileSync(join(API_DIR, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(manifest.devDependencies["node-pg-migrate"]).toBe("9.0.0");
    expect(manifest.dependencies["node-pg-migrate"]).toBeUndefined();
  });
});

// Chaque cas lance un processus Node (chargement de node-pg-migrate et de zod) : délai relevé.
describe("commande de migration (db/cli.ts)", { timeout: 30_000 }, () => {
  it("refuse une commande inconnue ou des arguments en trop (code 2, usage)", () => {
    for (const args of [[], ["status"], ["up", "5"], ["down", "--all"]]) {
      const result = runCli(args, {});
      expect(result.status, args.join(" ")).toBe(2);
      expect(result.stderr).toContain("Usage: node db/cli.ts <up|down>");
    }
  });

  it("échoue proprement sans DATABASE_PASSWORD_FILE, sans tenter de connexion (code 1)", () => {
    const result = runCli(["up"], {});
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Migration échouée : Invalid or missing environment variables");
    expect(result.stderr).toContain("DATABASE_PASSWORD_FILE");
  });

  it("échoue proprement si le fichier de mot de passe est illisible (code 1)", () => {
    const result = runCli(["down"], { DATABASE_PASSWORD_FILE: join(API_DIR, "absent-password") });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DATABASE_PASSWORD_FILE is not readable");
  });
});
