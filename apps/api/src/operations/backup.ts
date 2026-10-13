import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import type { DatabaseConfig } from "../config/app-config.js";
import { type MediaStorage, STORAGE_KEY_PATTERN } from "../media/media-storage.js";

/**
 * Sauvegarde et restauration (CDC §11 « sauvegardes automatiques testées », §12.1 « sauvegarde et restauration »,
 * §15 « Sauvegarde : une restauration de test est démontrée ») : base PostgreSQL ET fichiers privés, cohérents.
 *
 * Cohérence : un instantané PostgreSQL exporté (`pg_export_snapshot`) sert à la fois au `pg_dump` et à la liste
 * des fichiers référencés (`media_storage_references`) : les fichiers sauvegardés sont exactement ceux de la base
 * sauvegardée. Chaque fichier est contrôlé par SHA-256 (manifeste), vérifié avant toute restauration.
 *
 * Sécurité : le mot de passe passe aux outils PostgreSQL par la variable PGPASSWORD (jamais dans les arguments ni
 * dans la sortie). La restauration ne touche jamais la base source : elle crée une NOUVELLE base, refusée si elle
 * existe déjà ; les fichiers absents du stockage sont réécrits, ceux qui existent sont conservés.
 */

export const BACKUP_FORMAT = 1;
const DIRECTORY_PATTERN = /^choofcv-\d{8}T\d{6}Z$/;
const DATABASE_NAME_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  createdAt: string;
  complete: boolean;
  database: {
    name: string;
    serverVersion: string;
    migrations: string[];
    /** Nombre de lignes de chaque table du schéma public, dans l'instantané sauvegardé. */
    tables: Record<string, number>;
    file: "database.dump";
    bytes: number;
    sha256: string;
  };
  media: {
    count: number;
    bytes: number;
    /** Fichiers référencés par la base mais absents du stockage au moment de la sauvegarde. */
    missing: string[];
    items: { key: string; file: string; bytes: number; sha256: string }[];
  };
}

export interface PgTools {
  /**
   * Programme qui lance les outils clients PostgreSQL ; reçoit le nom de l'outil en premier argument
   * (ex. `scripts/pg-client-docker.sh`). Absent : `pg_dump` et `pg_restore` du PATH.
   */
  wrapper?: string;
}

export class BackupError extends Error {
  override readonly name = "BackupError";
}

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

async function fileSha256(path: string): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk as Buffer);
    bytes += (chunk as Buffer).length;
  }
  return { sha256: hash.digest("hex"), bytes };
}

/** Nombre de lignes de chaque table du schéma public (contrôle de restauration). */
async function tableCounts(client: pg.Client): Promise<Record<string, number>> {
  const tables = (
    await client.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`,
    )
  ).rows.map((row) => row.name);
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const { rows } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.${pg.escapeIdentifier(table)}`,
    );
    counts[table] = rows[0]?.n ?? 0;
  }
  return counts;
}

const stampOf = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

/** Lance `pg_dump` ou `pg_restore` ; stdout vers un fichier, ou stdin depuis un fichier. */
async function runPgTool(
  tool: "pg_dump" | "pg_restore",
  args: string[],
  database: DatabaseConfig,
  io: { stdoutTo?: string; stdinFrom?: string },
  tools: PgTools,
): Promise<void> {
  const child = spawn(tools.wrapper ?? tool, tools.wrapper === undefined ? args : [tool, ...args], {
    env: {
      ...process.env,
      PGHOST: database.host,
      PGPORT: String(database.port),
      PGUSER: database.user,
      PGPASSWORD: database.password,
      PGDATABASE: database.database,
    },
    stdio: [
      io.stdinFrom === undefined ? "ignore" : "pipe",
      io.stdoutTo === undefined ? "ignore" : "pipe",
      "pipe",
    ],
  });
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    if (stderr.length < 4000) stderr += chunk.toString("utf8");
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  const transfers: Promise<void>[] = [];
  if (io.stdoutTo !== undefined && child.stdout !== null) {
    transfers.push(pipeline(child.stdout, createWriteStream(io.stdoutTo, { mode: 0o600 })));
  }
  if (io.stdinFrom !== undefined && child.stdin !== null) {
    transfers.push(pipeline(createReadStream(io.stdinFrom), child.stdin));
  }
  let code: number | null;
  try {
    [code] = await Promise.all([exited, ...transfers]);
  } catch (error) {
    throw new BackupError(
      `${tool} impossible : ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (code !== 0) {
    throw new BackupError(
      `${tool} a échoué (code ${String(code)}) : ${stderr.trim().slice(0, 800)}`,
    );
  }
}

export interface BackupOptions {
  database: DatabaseConfig;
  /** Stockage des fichiers ; `null` seulement si la base ne référence aucun fichier. */
  storage: MediaStorage | null;
  directory: string;
  tools?: PgTools;
  /** Nombre de sauvegardes complètes conservées ; absent : aucune suppression (politique O-013). */
  keep?: number;
  now?: () => Date;
}

export interface BackupResult {
  path: string;
  manifest: BackupManifest;
  removed: string[];
}

/** Sauvegarde cohérente base + fichiers dans `<directory>/choofcv-<date UTC>/`. */
export async function createBackup(options: BackupOptions): Promise<BackupResult> {
  const now = (options.now ?? (() => new Date()))();
  const name = `choofcv-${stampOf(now)}`;
  const target = join(options.directory, name);
  const partial = `${target}.partial`;
  if (existsSync(target)) throw new BackupError(`sauvegarde déjà présente : ${name}`);
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(join(partial, "media"), { recursive: true, mode: 0o700 });

  const client = new pg.Client({ ...options.database, application_name: "choofcv-backup" });
  await client.connect();
  let keys: string[];
  let migrations: string[];
  let tables: Record<string, number>;
  let serverVersion: string;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const snapshot = (await client.query<{ id: string }>("SELECT pg_export_snapshot() AS id"))
      .rows[0]?.id;
    if (snapshot === undefined) throw new BackupError("instantané PostgreSQL indisponible");
    serverVersion =
      (await client.query<{ server_version: string }>("SHOW server_version")).rows[0]
        ?.server_version ?? "";
    migrations = (
      await client.query<{ name: string }>("SELECT name FROM schema_migrations ORDER BY run_on, id")
    ).rows.map((row) => row.name);
    keys = (
      await client.query<{ key: string }>(
        `SELECT DISTINCT storage_key AS key FROM media_storage_references
         WHERE storage_key IS NOT NULL ORDER BY 1`,
      )
    ).rows.map((row) => row.key);
    tables = await tableCounts(client);
    // Même instantané que la liste des fichiers ; la transaction reste ouverte pendant le dump.
    await runPgTool(
      "pg_dump",
      ["--format=custom", "--no-owner", "--no-acl", `--snapshot=${snapshot}`],
      options.database,
      { stdoutTo: join(partial, "database.dump") },
      options.tools ?? {},
    );
    await client.query("COMMIT");
  } finally {
    await client.end();
  }

  if (keys.length > 0 && options.storage === null) {
    rmSync(partial, { recursive: true, force: true });
    throw new BackupError("la base référence des fichiers mais aucun stockage n'est configuré");
  }
  const items: BackupManifest["media"]["items"] = [];
  const missing: string[] = [];
  for (const key of keys) {
    if (!STORAGE_KEY_PATTERN.test(key)) throw new BackupError("clé de stockage inattendue");
    const body = await options.storage?.get(key);
    if (body === null || body === undefined) {
      missing.push(key);
      continue;
    }
    const file = `media/${key.slice(key.indexOf("/") + 1)}`;
    writeFileSync(join(partial, file), body, { mode: 0o600 });
    items.push({ key, file, bytes: body.length, sha256: sha256(body) });
  }

  const dump = await fileSha256(join(partial, "database.dump"));
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    createdAt: now.toISOString(),
    complete: missing.length === 0,
    database: {
      name: options.database.database,
      serverVersion,
      migrations,
      tables,
      file: "database.dump",
      ...dump,
    },
    media: {
      count: items.length,
      bytes: items.reduce((sum, item) => sum + item.bytes, 0),
      missing,
      items,
    },
  };
  writeFileSync(join(partial, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, {
    mode: 0o600,
  });
  renameSync(partial, target);
  const removed = options.keep === undefined ? [] : prune(options.directory, options.keep, name);
  return { path: target, manifest, removed };
}

/** Conserve les `keep` sauvegardes complètes les plus récentes ; ne supprime jamais celle qui vient d'être faite. */
function prune(directory: string, keep: number, current: string): string[] {
  if (!Number.isSafeInteger(keep) || keep < 1) throw new BackupError("keep doit être ≥ 1");
  const complete = readdirSync(directory)
    .filter((entry) => DIRECTORY_PATTERN.test(entry))
    .filter((entry) => {
      try {
        return readManifest(join(directory, entry)).complete;
      } catch {
        return false;
      }
    })
    .sort()
    .reverse();
  const removed = complete.slice(keep).filter((entry) => entry !== current);
  for (const entry of removed) rmSync(join(directory, entry), { recursive: true, force: true });
  return removed;
}

export function readManifest(path: string): BackupManifest {
  const manifest = JSON.parse(readFileSync(join(path, "manifest.json"), "utf8")) as BackupManifest;
  if (manifest.format !== BACKUP_FORMAT) throw new BackupError("format de sauvegarde inconnu");
  return manifest;
}

/** Contrôle d'intégrité : empreinte du dump et de chaque fichier. Liste des problèmes (vide : intègre). */
export async function verifyBackup(path: string): Promise<string[]> {
  const manifest = readManifest(path);
  const problems: string[] = [];
  const check = async (file: string, expected: string) => {
    const location = join(path, file);
    if (!existsSync(location)) {
      problems.push(`${file} : absent`);
      return;
    }
    if ((await fileSha256(location)).sha256 !== expected)
      problems.push(`${file} : empreinte différente`);
  };
  await check(manifest.database.file, manifest.database.sha256);
  for (const item of manifest.media.items) await check(item.file, item.sha256);
  if (!manifest.complete) {
    problems.push(`${String(manifest.media.missing.length)} fichier(s) absent(s) à la sauvegarde`);
  }
  return problems;
}

export interface RestoreOptions {
  path: string;
  /** Connexion au serveur cible (la base indiquée sert seulement à créer la nouvelle base). */
  database: DatabaseConfig;
  targetDatabase: string;
  /** Stockage où réécrire les fichiers manquants ; `null` : fichiers non restaurés. */
  storage: MediaStorage | null;
  tools?: PgTools;
}

export interface RestoreResult {
  database: string;
  /** Tables vérifiées (même nombre de lignes que dans la sauvegarde). */
  tables: number;
  mediaWritten: number;
  mediaAlreadyPresent: number;
}

/** Restauration dans une NOUVELLE base, après vérification complète de la sauvegarde. */
export async function restoreBackup(options: RestoreOptions): Promise<RestoreResult> {
  const problems = await verifyBackup(options.path);
  if (problems.length > 0) {
    throw new BackupError(`sauvegarde non intègre : ${problems.slice(0, 5).join(" ; ")}`);
  }
  if (!DATABASE_NAME_PATTERN.test(options.targetDatabase)) {
    throw new BackupError("nom de base cible invalide (minuscules, chiffres, _)");
  }
  const manifest = readManifest(options.path);
  const admin = new pg.Client({ ...options.database, application_name: "choofcv-restore" });
  await admin.connect();
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [
      options.targetDatabase,
    ]);
    if (exists.rowCount !== 0) {
      throw new BackupError(`la base ${options.targetDatabase} existe déjà : restauration refusée`);
    }
    // Nom contrôlé par DATABASE_NAME_PATTERN : aucune injection possible.
    await admin.query(`CREATE DATABASE "${options.targetDatabase}"`);
  } finally {
    await admin.end();
  }
  const target = { ...options.database, database: options.targetDatabase };
  await runPgTool(
    "pg_restore",
    [
      "--exit-on-error",
      "--single-transaction",
      "--no-owner",
      "--no-acl",
      `--dbname=${target.database}`,
    ],
    target,
    { stdinFrom: join(options.path, manifest.database.file) },
    options.tools ?? {},
  );
  const restored = new pg.Client({ ...target, application_name: "choofcv-restore" });
  await restored.connect();
  try {
    const names = (
      await restored.query<{ name: string }>(
        "SELECT name FROM schema_migrations ORDER BY run_on, id",
      )
    ).rows.map((row) => row.name);
    if (JSON.stringify(names) !== JSON.stringify(manifest.database.migrations)) {
      throw new BackupError("historique des migrations restauré différent de la sauvegarde");
    }
    const counts = await tableCounts(restored);
    const different = Object.keys({ ...counts, ...manifest.database.tables }).filter(
      (table) => counts[table] !== manifest.database.tables[table],
    );
    if (different.length > 0) {
      throw new BackupError(`lignes restaurées différentes : ${different.slice(0, 5).join(", ")}`);
    }
  } finally {
    await restored.end();
  }

  let mediaWritten = 0;
  let mediaAlreadyPresent = 0;
  if (options.storage !== null) {
    for (const item of manifest.media.items) {
      if ((await options.storage.getRange(item.key, 0, 0)) !== null) {
        mediaAlreadyPresent += 1;
        continue;
      }
      await options.storage.put(
        item.key,
        readFileSync(join(options.path, item.file)),
        "application/octet-stream",
      );
      mediaWritten += 1;
    }
  }
  return {
    database: options.targetDatabase,
    tables: Object.keys(manifest.database.tables).length,
    mediaWritten,
    mediaAlreadyPresent,
  };
}
