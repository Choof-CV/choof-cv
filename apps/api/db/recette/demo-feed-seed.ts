// Données de DÉMONSTRATION du fil vidéo des talents (CDC §7.2) : candidats fictifs dont les CV vidéo sont de
// VRAIES vidéos fournies par l'utilisateur, filmées avec l'accord des personnes. Base de développement uniquement
// (contrôlé par demo-feed.ts). Comptes identifiés par l'adresse `demo-feed-<n>@choofcv.test` (domaine réservé) ;
// profils marqués « Profil de démonstration ». Les profils et les vidéos passent par les routes réelles de l'API
// (format 9:16, durée, encodage, publication) : une vidéo refusée par l'API est signalée et les autres continuent.
import { readdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import type pg from "pg";
import { hashPassword } from "../../src/auth/credentials.ts";
import { jpeg } from "../../test/media-fixtures.ts";

export const DEMO_EMAIL_PATTERN = "demo-feed-%@choofcv.test";
export const DEMO_HEADLINE = "Profil de démonstration";
const DEMO_CONSENT_VERSION = "DEMO_LOCALE";
const VIDEO_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/x-m4v",
  ".mov": "video/quicktime",
};

/** Une ligne du fichier facultatif `demo.json` du dossier des vidéos. */
export interface DemoEntry {
  /** Nom du fichier vidéo dans le dossier. */
  file: string;
  firstName?: string;
  lastName?: string;
  /** Titre professionnel affiché sur le profil. */
  headline?: string;
  /** Titre du CV vidéo. */
  title?: string;
  /** Code ou libellé français d'un métier, d'une ville, de compétences existants (sinon : valeurs par défaut). */
  occupation?: string;
  city?: string;
  skills?: string[];
}

export interface SeedOptions {
  api: string;
  videosDir: string;
  password: string;
  /** Après chaque envoi (tests : déclenche le traitement, automatique quand l'API tourne normalement). */
  afterUpload?: () => Promise<void>;
  /** Durée maximale du traitement d'une vidéo (encodage réel : jusqu'à quelques minutes). */
  processingTimeoutMs?: number;
  /**
   * Partage aussi chaque vidéo dans le fil public visible sans compte (D-067). Uniquement quand les personnes
   * filmées ont accepté que leur vidéo de démonstration soit montrée publiquement.
   */
  publicListing?: boolean;
  log?: (line: string) => void;
}

export interface SeedReport {
  published: { file: string; email: string; videoCvId: string }[];
  failed: { file: string; reason: string }[];
}

/** Vidéos à publier : `demo.json` s'il existe, sinon chaque fichier .mp4 / .mov / .m4v du dossier. */
export function readDemoEntries(videosDir: string): DemoEntry[] {
  let manifest: string | undefined;
  try {
    manifest = readFileSync(join(videosDir, "demo.json"), "utf8");
  } catch {
    manifest = undefined;
  }
  if (manifest !== undefined) {
    const parsed: unknown = JSON.parse(manifest);
    if (
      !Array.isArray(parsed) ||
      parsed.some((entry) => typeof (entry as DemoEntry).file !== "string")
    ) {
      throw new Error("demo.json : un tableau d'objets avec au moins « file » est attendu");
    }
    return parsed as DemoEntry[];
  }
  return readdirSync(videosDir)
    .filter((file) => extname(file).toLowerCase() in VIDEO_TYPES)
    .sort()
    .map((file) => ({ file }));
}

/**
 * Version du texte d'explication du fil public (src/candidate-profile/candidate-video.schemas.ts,
 * PUBLIC_LISTING_TEXT_VERSION) : recopiée, car ce script est exécuté directement par Node sans les imports `.js` du
 * serveur. Une version périmée est refusée par l'API (409 text_version_outdated), jamais acceptée en silence.
 */
export const PUBLIC_LISTING_TEXT_VERSION = "2026-10-15";

/** Crée un candidat de démonstration par vidéo et publie son CV vidéo ; rapport par fichier. */
export async function seedDemoFeed(db: pg.Client, options: SeedOptions): Promise<SeedReport> {
  const log = options.log ?? console.log;
  const entries = readDemoEntries(options.videosDir);
  if (entries.length === 0)
    throw new Error(`aucune vidéo .mp4, .mov ou .m4v dans ${options.videosDir}`);
  const health = await fetch(`${options.api}/health`).catch(() => null);
  if (health?.ok !== true)
    throw new Error(`API injoignable sur ${options.api} (démarrer l'API d'abord)`);
  const defaults = await defaultReferentials(db);
  const passwordHash = await hashPassword(options.password);
  const start = await nextDemoNumber(db);
  const report: SeedReport = { published: [], failed: [] };

  for (const [index, entry] of entries.entries()) {
    const number = start + index;
    const email = `demo-feed-${String(number)}@choofcv.test`;
    try {
      const type = VIDEO_TYPES[extname(entry.file).toLowerCase()];
      if (type === undefined) throw new Error("format non pris en charge (MP4, MOV ou M4V)");
      const video = readFileSync(join(options.videosDir, entry.file));
      const refs = {
        occupationId:
          entry.occupation === undefined
            ? defaults.occupationId
            : await findReferential(db, "occupations", entry.occupation, "AND kind = 'OCCUPATION'"),
        cityId:
          entry.city === undefined
            ? defaults.cityId
            : await findReferential(db, "cities", entry.city),
        skillIds:
          entry.skills === undefined
            ? defaults.skillIds
            : await Promise.all(entry.skills.map((skill) => findReferential(db, "skills", skill))),
      };
      const token = await createCandidate(db, options.api, email, options.password, passwordHash);
      const call = (method: string, path: string, body?: unknown) =>
        request(options.api, method, path, token, body);
      await call("PUT", "/v1/candidate/profile", {
        firstName: entry.firstName ?? `Candidat ${String(number)}`,
        lastName: entry.lastName ?? "Démo",
        headline: entry.headline ?? DEMO_HEADLINE,
        cityId: refs.cityId,
        availability: "IMMEDIATE",
        visibility: "VISIBLE",
      });
      const media = new FormData();
      media.append("video", new Blob([new Uint8Array(video)], { type }), basename(entry.file));
      // Miniature provisoire : l'encodage de l'API la remplace par une image de la vidéo.
      media.append(
        "thumbnail",
        new Blob([new Uint8Array(jpeg(540, 960))], { type: "image/jpeg" }),
        "miniature.jpg",
      );
      const created = (await call("POST", "/v1/candidate/video-cvs", media)) as {
        videoCv: { id: string };
      };
      const videoCvId = created.videoCv.id;
      await options.afterUpload?.();
      await waitForDraft(call, videoCvId, options.processingTimeoutMs ?? 10 * 60_000);
      await call("PUT", `/v1/candidate/video-cvs/${videoCvId}/metadata`, {
        title: entry.title ?? `CV vidéo de démonstration ${String(number)}`,
        occupationId: refs.occupationId,
        skillIds: refs.skillIds,
      });
      await call("POST", `/v1/candidate/video-cvs/${videoCvId}/publish`);
      if (options.publicListing === true) {
        await call("PUT", `/v1/candidate/video-cvs/${videoCvId}/public-listing`, {
          enabled: true,
          textVersion: PUBLIC_LISTING_TEXT_VERSION,
        });
      }
      report.published.push({ file: entry.file, email, videoCvId });
      log(`publiée : ${entry.file} (${email})`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      report.failed.push({ file: entry.file, reason });
      log(`refusée : ${entry.file} — ${reason}`);
    }
  }
  return report;
}

export interface DemoStatus {
  accounts: number;
  publishedVideos: number;
  otherVideos: number;
}

export async function demoStatus(db: pg.Client): Promise<DemoStatus> {
  const { rows } = await db.query<DemoStatus>(
    `SELECT (SELECT count(*)::int FROM users WHERE email LIKE $1) AS "accounts",
       (SELECT count(*)::int FROM video_cvs v JOIN users u ON u.id = v.user_id
         WHERE u.email LIKE $1 AND v.status = 'PUBLISHED') AS "publishedVideos",
       (SELECT count(*)::int FROM video_cvs v JOIN users u ON u.id = v.user_id
         WHERE u.email LIKE $1 AND v.status <> 'PUBLISHED') AS "otherVideos"`,
    [DEMO_EMAIL_PATTERN],
  );
  const row = rows[0];
  if (row === undefined) throw new Error("état indisponible");
  return row;
}

/**
 * Supprime TOUS les candidats de démonstration, en une transaction. Le profil entraîne ses CV vidéo, compétences,
 * favoris, vues et conversations ; les fichiers libérés passent dans la file `media_storage_deletions` (purgés par
 * l'API). Les consentements fictifs sont supprimés avec les comptes.
 */
export async function cleanupDemoFeed(db: pg.Client): Promise<number> {
  await db.query("BEGIN");
  try {
    const users = (
      await db.query<{ id: string }>(
        "SELECT id FROM users WHERE email LIKE $1 AND role = 'CANDIDATE'",
        [DEMO_EMAIL_PATTERN],
      )
    ).rows.map((row) => row.id);
    await db.query("DELETE FROM candidate_profiles WHERE user_id = ANY($1)", [users]);
    await db.query("DELETE FROM user_consents WHERE user_id = ANY($1)", [users]);
    await db.query("DELETE FROM users WHERE id = ANY($1)", [users]);
    await db.query("COMMIT");
    return users.length;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

// Outils.

/** Référentiels par défaut : les premiers actifs, en évitant les référentiels synthétiques de recette. */
async function defaultReferentials(
  db: pg.Client,
): Promise<{ occupationId: string; cityId: string; skillIds: string[] }> {
  const first = async (table: string, extra = "", limit = 1) =>
    (
      await db.query<{ id: string }>(
        `SELECT id FROM ${table} WHERE is_active ${extra} ORDER BY (code LIKE 'RECETTE_%'), code LIMIT ${String(limit)}`,
      )
    ).rows.map((row) => row.id);
  const [occupationId] = await first("occupations", "AND kind = 'OCCUPATION'");
  const [cityId] = await first("cities");
  const skillIds = await first("skills", "AND status = 'APPROVED'", 3);
  if (occupationId === undefined || cityId === undefined || skillIds.length === 0) {
    throw new Error(
      "référentiels insuffisants : au moins un métier, une ville et une compétence actifs sont nécessaires (console d'administration → Référentiels)",
    );
  }
  return { occupationId, cityId, skillIds };
}

/** Référentiel actif par code ou libellé français (sans casse). */
async function findReferential(
  db: pg.Client,
  table: string,
  value: string,
  extra = "",
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM ${table} WHERE is_active ${extra} AND (code = $1 OR lower(label_fr) = lower($1)) LIMIT 1`,
    [value],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error(`« ${value} » introuvable ou inactif dans ${table}`);
  return id;
}

async function nextDemoNumber(db: pg.Client): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT coalesce(max(substring(email FROM 'demo-feed-(\\d+)@')::int), 0) + 1 AS n FROM users WHERE email LIKE $1`,
    [DEMO_EMAIL_PATTERN],
  );
  return rows[0]?.n ?? 1;
}

/** Compte candidat actif, vérifié (aucun code à recevoir) ; consentements fictifs marqués DEMO_LOCALE. */
async function createCandidate(
  db: pg.Client,
  api: string,
  email: string,
  password: string,
  passwordHash: string,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO users (role, email, password_hash, status, verified_at)
     VALUES ('CANDIDATE', $1, $2, 'ACTIVE', now()) RETURNING id`,
    [email, passwordHash],
  );
  await db.query(
    `INSERT INTO user_consents (user_id, consent_type, document_version)
     SELECT $1, consent_type, $2 FROM unnest(ARRAY['TERMS', 'PRIVACY', 'DATA_PROCESSING']) AS consent_type`,
    [rows[0]?.id, DEMO_CONSENT_VERSION],
  );
  const session = (await request(api, "POST", "/v1/auth/login", undefined, {
    identifier: email,
    password,
  })) as { session: { token: string } };
  return session.session.token;
}

async function waitForDraft(
  call: (method: string, path: string) => Promise<unknown>,
  videoCvId: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { videoCv } = (await call("GET", `/v1/candidate/video-cvs/${videoCvId}`)) as {
      videoCv: { status: string; refusalReason: string | null };
    };
    if (videoCv.status === "DRAFT") return;
    if (videoCv.status !== "PROCESSING") {
      throw new Error(`traitement refusé (${videoCv.refusalReason ?? videoCv.status})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("traitement trop long (encodage non terminé)");
}

async function request(
  api: string,
  method: string,
  path: string,
  token: string | undefined,
  body?: unknown,
): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token !== undefined) headers["Authorization"] = `Bearer ${token}`;
  let payload: string | FormData | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${api}${path}`, { method, headers, body: payload });
  const text = await response.text();
  if (!response.ok) {
    // Code d'erreur stable et motif de validation seulement : jamais le corps complet.
    const problem =
      text === ""
        ? {}
        : (JSON.parse(text) as { code?: string; errors?: { path: string; code: string }[] });
    const detail = problem.errors?.map((issue) => `${issue.path}: ${issue.code}`).join(", ") ?? "";
    throw new Error(
      `${method} ${path} : ${String(response.status)} ${problem.code ?? ""} ${detail}`.trim(),
    );
  }
  return text === "" ? undefined : JSON.parse(text);
}
