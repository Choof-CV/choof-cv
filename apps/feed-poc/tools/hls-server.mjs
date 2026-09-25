// @ts-check
// Serveur HLS de test du POC feed (LOT 05, branche poc/feed-perf uniquement). Volontairement minimal,
// sans dépendance, destiné au seul POC : jamais une brique produit.
//
// - GET/HEAD : fichiers HLS locaux du dossier apps/feed-poc/media/hls (.m3u8, .ts, .m4s, .mp4) ;
//   tout autre chemin, extension, fichier caché ou chemin sortant du dossier renvoie 404.
// - GET/HEAD /r/<run_id>/<chemin HLS> : même fichier, et chaque requête est enregistrée dans
//   apps/feed-poc/runs/<run_id>.server.jsonl (octets de corps HLS, octets d'en-têtes HTTP, rendition, statut).
//   Les URI relatives des playlists conservent ce préfixe : toutes les requêtes du lecteur sont attribuées au run.
// - POST /metrics?run_id=<id> : métriques JSON (un enregistrement ou un tableau) ajoutées à
//   apps/feed-poc/runs/<run_id>.jsonl ; la première écriture d'un run doit être son en-tête.
// - Profils : « wifi » (aucune limitation artificielle) et « mobile-avg » (débit cible ≈ 1500 kbit/s partagé
//   entre toutes les réponses HLS, latence ≈ 150 ms ajoutée avant chaque réponse HLS). /metrics n'est jamais
//   ralenti (instrumentation).
//
// SIMULATION CONTRÔLÉE, PAS UN RÉSEAU MOBILE RÉEL : ni perte de paquets, ni gigue, ni variation de débit,
// ni état radio, ni comportement TCP d'un lien cellulaire. Le débit et la latence sont appliqués au niveau
// applicatif ; les valeurs réellement obtenues doivent être mesurées avant chaque série (protocole).
//
// Écoute sur 127.0.0.1 par défaut ; seules les adresses de bouclage sont acceptées (Android : adb reverse).
// Toute exposition au réseau local (iPhone) attend la validation du chemin de test iPhone.
//
// Usage : node apps/feed-poc/tools/hls-server.mjs [--profile wifi|mobile-avg] [--port 8787] [--host 127.0.0.1] [--quiet]
// Variables équivalentes : FEED_POC_PROFILE, FEED_POC_PORT, FEED_POC_HOST.
import { createReadStream, existsSync } from "node:fs";
import { appendFile, mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isValidRunId, SERVER_SCHEMA_ID, validateEvent, validateHeader } from "./lib/analysis.mjs";
import { isMainModule } from "./lib/cli.mjs";

const POC_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const DEFAULT_HLS_ROOT = join(POC_ROOT, "media", "hls");
export const DEFAULT_RUNS_DIR = join(POC_ROOT, "runs");
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 8787;
export const LOOPBACK_HOSTS = Object.freeze(["127.0.0.1", "::1", "localhost"]);
export const MAX_METRICS_BODY_BYTES = 1024 * 1024;
/** Préfixe d'URL qui attribue les requêtes HLS à un run : /r/<run_id>/... */
export const RUN_PREFIX = "/r/";
export const SERVER_LOG_SUFFIX = ".server.jsonl";
/** Taille des blocs envoyés : granularité de la limitation de débit. */
export const CHUNK_BYTES = 8 * 1024;

/** @typedef {{ name: "wifi" | "mobile-avg", down_kbps: number | null, rtt_ms: number | null }} NetworkProfile */

/** @type {Readonly<Record<string, NetworkProfile>>} */
export const PROFILES = Object.freeze({
  wifi: Object.freeze({ name: "wifi", down_kbps: null, rtt_ms: null }),
  "mobile-avg": Object.freeze({ name: "mobile-avg", down_kbps: 1500, rtt_ms: 150 }),
});

/** @type {Readonly<Record<string, string>>} */
export const CONTENT_TYPES = Object.freeze({
  ".m3u8": "application/vnd.apple.mpegurl",
  ".ts": "video/mp2t",
  ".m4s": "video/iso.segment",
  ".mp4": "video/mp4",
});

/**
 * Résout un chemin d'URL dans le dossier HLS, ou null s'il est refusé (validation lexicale ; les liens
 * symboliques sont contrôlés ensuite par realpath). Refusés : encodage invalide, octet nul, antislash,
 * « : », segments « . » / « .. », fichiers ou dossiers cachés, extension hors CONTENT_TYPES.
 * @param {string} root - dossier HLS absolu
 * @param {string} pathname - chemin d'URL (encodé)
 * @returns {string | null}
 */
export function resolveHlsPath(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\") || decoded.includes(":")) return null;
  const segments = decoded.split("/").filter((s) => s !== "");
  const last = segments.at(-1);
  if (last === undefined) return null;
  if (segments.some((s) => s === "." || s === ".." || s.startsWith("."))) return null;
  if (!Object.hasOwn(CONTENT_TYPES, extname(last).toLowerCase())) return null;
  const base = resolve(root);
  const full = resolve(base, ...segments);
  return full.startsWith(base + sep) ? full : null;
}

/**
 * Sépare le préfixe /r/<run_id>/ d'un chemin d'URL. Sans préfixe : runId null. Préfixe invalide : null (404).
 * Le run_id est lu tel quel, sans décodage : son motif n'admet ni « % » ni « / ».
 * @param {string} pathname
 * @returns {{ runId: string | null, path: string } | null}
 */
export function splitRunPrefix(pathname) {
  if (!pathname.startsWith(RUN_PREFIX)) return { runId: null, path: pathname };
  const rest = pathname.slice(RUN_PREFIX.length);
  const slash = rest.indexOf("/");
  const runId = slash > 0 ? rest.slice(0, slash) : "";
  return isValidRunId(runId) ? { runId, path: rest.slice(slash) } : null;
}

/**
 * Rendition d'un chemin HLS (segment « 240p », « 360p »…), null pour une playlist maître.
 * @param {string} path
 * @returns {string | null}
 */
export function renditionOf(path) {
  return path.split("/").find((s) => /^\d{3,4}p$/.test(s)) ?? null;
}

/**
 * Limiteur de débit partagé : chaque bloc réserve un créneau de transmission à la suite des précédents
 * (toutes réponses confondues). Renvoie le délai d'attente avant de considérer le bloc livré.
 * @param {number} kbps - débit cible en kilobits par seconde (1 kbit = 1000 bits)
 * @param {() => number} [now] - horloge en millisecondes
 */
export function createRateLimiter(kbps, now = () => performance.now()) {
  if (!(kbps > 0)) throw new Error(`débit invalide : ${kbps}`);
  const bytesPerMs = (kbps * 1000) / 8 / 1000;
  let nextFree = -Infinity;
  return {
    /** @param {number} bytes @returns {number} */
    reserve(bytes) {
      const t = now();
      const start = Math.max(t, nextFree);
      nextFree = start + bytes / bytesPerMs;
      return nextFree - t;
    },
  };
}

/**
 * Plage d'octets unique « bytes=a-b » / « bytes=a- » / « bytes=-n ». null : en-tête absent ; "invalid" : 416.
 * @param {string | undefined} header
 * @param {number} size
 * @returns {{ start: number, end: number } | null | "invalid"}
 */
export function parseRange(header, size) {
  if (header === undefined) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "invalid";
  let start;
  let end;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    if (suffix === 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start <= end && start < size ? { start, end } : "invalid";
}

/**
 * Lit les options de la ligne de commande et de l'environnement. Lève une erreur si une valeur est refusée.
 * @param {readonly string[]} argv
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {{ host: string, port: number, profile: NetworkProfile, quiet: boolean }}
 */
export function parseOptions(argv, env) {
  /** @type {Record<string, string | undefined>} */
  const opts = {
    host: env["FEED_POC_HOST"],
    port: env["FEED_POC_PORT"],
    profile: env["FEED_POC_PROFILE"],
  };
  let quiet = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = /** @type {string} */ (argv[i]);
    if (arg === "--quiet") {
      quiet = true;
      continue;
    }
    const key = arg.startsWith("--") ? arg.slice(2) : "";
    if (!["host", "port", "profile"].includes(key) || argv[i + 1] === undefined) {
      throw new Error(`option inconnue ou sans valeur : ${arg}`);
    }
    opts[key] = argv[i + 1];
    i += 1;
  }
  const host = opts["host"] ?? DEFAULT_HOST;
  if (!LOOPBACK_HOSTS.includes(host)) {
    throw new Error(`hôte refusé : ${host} (bouclage uniquement : ${LOOPBACK_HOSTS.join(", ")})`);
  }
  const portText = opts["port"] ?? String(DEFAULT_PORT);
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`port invalide : ${portText}`);
  }
  const profileName = opts["profile"] ?? "wifi";
  const profile = Object.hasOwn(PROFILES, profileName) ? PROFILES[profileName] : undefined;
  if (!profile) {
    throw new Error(
      `profil inconnu : ${profileName} (attendu : ${Object.keys(PROFILES).join(", ")})`,
    );
  }
  return { host, port, profile, quiet };
}

/**
 * @param {import("node:http").ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(text);
}

/**
 * Attend que la réponse accepte à nouveau des données, ou qu'elle soit fermée.
 * @param {import("node:http").ServerResponse} res
 */
function waitDrain(res) {
  return new Promise((done) => {
    const finish = () => {
      res.off("drain", finish);
      res.off("close", finish);
      done(undefined);
    };
    res.on("drain", finish);
    res.on("close", finish);
  });
}

/**
 * Crée le serveur (sans l'ouvrir). Les dossiers sont paramétrables pour les tests ; la ligne de commande
 * utilise toujours media/hls et runs/ du POC.
 * @param {{ hlsRoot?: string, runsDir?: string, profile?: NetworkProfile,
 *   log?: (entry: Record<string, unknown>) => void }} [options]
 */
export function createPocServer(options = {}) {
  const hlsRoot = resolve(options.hlsRoot ?? DEFAULT_HLS_ROOT);
  const runsDir = resolve(options.runsDir ?? DEFAULT_RUNS_DIR);
  const profile = options.profile ?? /** @type {NetworkProfile} */ (PROFILES["wifi"]);
  const log = options.log ?? (() => {});
  const limiter = profile.down_kbps === null ? null : createRateLimiter(profile.down_kbps);
  /** @type {Map<string, Promise<unknown>>} */
  const writeQueues = new Map();

  /**
   * Écritures d'un même fichier sérialisées : pas d'entrelacement, décisions « fichier existant » fiables.
   * @template T
   * @param {string} file
   * @param {() => Promise<T>} write
   * @returns {Promise<T>}
   */
  function enqueue(file, write) {
    const task = (writeQueues.get(file) ?? Promise.resolve()).then(write);
    writeQueues.set(
      file,
      task.catch(() => undefined),
    );
    return task;
  }

  /**
   * Ajoute une requête HLS au journal d'octets du run (en-tête du fichier écrit à la première requête).
   * @param {string} runId
   * @param {import("../src/metrics/types.ts").ServerRequestRecord} entry
   */
  function recordRequest(runId, entry) {
    const file = join(runsDir, `${runId}${SERVER_LOG_SUFFIX}`);
    enqueue(file, async () => {
      await mkdir(runsDir, { recursive: true });
      const lines = existsSync(file)
        ? []
        : [JSON.stringify({ schema: SERVER_SCHEMA_ID, run_id: runId, profile })];
      lines.push(JSON.stringify(entry));
      await appendFile(file, `${lines.join("\n")}\n`);
    }).catch((error) =>
      log({ error: "journal d'octets du run non écrit", message: String(error) }),
    );
  }

  /**
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   * @param {string} pathname
   * @param {{ bytes: number }} sent - octets de corps HLS envoyés
   */
  async function serveHls(req, res, pathname, sent) {
    const notFound = () => sendJson(res, 404, { error: "introuvable" });
    const lexical = resolveHlsPath(hlsRoot, pathname);
    if (lexical === null) return notFound();
    let file;
    let size;
    try {
      const realRoot = await realpath(hlsRoot);
      file = await realpath(lexical);
      if (!file.startsWith(realRoot + sep)) return notFound();
      const info = await stat(file);
      if (!info.isFile()) return notFound();
      size = info.size;
    } catch {
      return notFound();
    }
    const range = parseRange(req.headers.range, size);
    if (range === "invalid") {
      res.writeHead(416, { "Content-Range": `bytes */${size}`, "Cache-Control": "no-store" });
      return res.end();
    }
    if (profile.rtt_ms !== null) await sleep(profile.rtt_ms);
    if (res.destroyed) return undefined;
    const start = range?.start ?? 0;
    const end = range?.end ?? size - 1;
    const length = size === 0 ? 0 : end - start + 1;
    /** @type {Record<string, string | number>} */
    const headers = {
      "Content-Type": /** @type {string} */ (CONTENT_TYPES[extname(file).toLowerCase()]),
      "Content-Length": length,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Poc-Network-Profile": profile.name,
    };
    if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === "HEAD" || length === 0) return res.end();
    const stream = createReadStream(file, { start, end, highWaterMark: CHUNK_BYTES });
    try {
      for await (const chunk of stream) {
        if (res.destroyed) break;
        if (limiter) {
          const wait = limiter.reserve(chunk.length);
          if (wait > 0) await sleep(wait);
        }
        if (res.destroyed) break;
        sent.bytes += chunk.length;
        if (!res.write(chunk)) await waitDrain(res);
      }
    } finally {
      stream.destroy();
    }
    return res.end();
  }

  /**
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   * @param {URLSearchParams} query
   */
  async function receiveMetrics(req, res, query) {
    const runId = query.get("run_id") ?? "";
    if (!isValidRunId(runId)) {
      req.resume();
      return sendJson(res, 400, { error: "run_id invalide" });
    }
    const type = (req.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
    if (type !== "application/json") {
      req.resume();
      return sendJson(res, 415, { error: "Content-Type application/json attendu" });
    }
    /** @type {Buffer[]} */
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total <= MAX_METRICS_BODY_BYTES) chunks.push(chunk);
    }
    if (total > MAX_METRICS_BODY_BYTES) {
      return sendJson(res, 413, { error: `corps limité à ${MAX_METRICS_BODY_BYTES} octets` });
    }
    /** @type {unknown} */
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return sendJson(res, 400, { error: "JSON invalide" });
    }
    const records = Array.isArray(body) ? body : [body];
    if (records.length === 0) return sendJson(res, 400, { error: "aucun enregistrement" });
    /** @type {string[]} */
    const errors = [];
    const kinds = records.map((r, i) => {
      const isHeader = typeof r === "object" && r !== null && "schema" in r;
      const problems = isHeader ? validateHeader(r) : [validateEvent(r)].filter((x) => x !== null);
      if (isHeader && problems.length === 0 && r.run_id !== runId) {
        problems.push("en-tête : run_id différent de celui de l'URL");
      }
      if (isHeader && i > 0) problems.push("en-tête : doit être le premier enregistrement");
      errors.push(...problems.map((p) => `#${i} ${p}`));
      return isHeader ? "header" : "event";
    });
    if (errors.length > 0)
      return sendJson(res, 400, { error: "enregistrements refusés", details: errors });

    const file = join(runsDir, `${runId}.jsonl`);
    if (!file.startsWith(runsDir + sep)) return sendJson(res, 400, { error: "run_id invalide" });
    const text = records.map((r) => JSON.stringify(r)).join("\n") + "\n";
    const task = enqueue(file, async () => {
      await mkdir(runsDir, { recursive: true });
      const exists = existsSync(file);
      if (!exists && kinds[0] !== "header") return 409;
      if (exists && kinds[0] === "header") return 409;
      if (exists) await appendFile(file, text);
      else await writeFile(file, text, { flag: "wx" });
      return 200;
    });
    let status;
    try {
      status = await task;
    } catch {
      return sendJson(res, 500, { error: "écriture impossible" });
    }
    if (status === 409) {
      return sendJson(res, 409, {
        error: "l'en-tête doit être le premier enregistrement du run, et une seule fois",
      });
    }
    return sendJson(res, 200, { accepted: records.length });
  }

  const server = createServer((req, res) => {
    const started = performance.now();
    const startedWall = Date.now();
    const socket = req.socket;
    const socketStart = socket.bytesWritten;
    const sent = { bytes: 0 };
    /** @type {{ runId: string, path: string } | null} */
    let attributed = null;
    res.on("close", () => {
      // En-têtes HTTP : octets écrits sur la socket pour cette réponse, moins le corps HLS (approximation ;
      // inclut le petit corps JSON des réponses d'erreur).
      const headerBytes = Math.max(0, socket.bytesWritten - socketStart - sent.bytes);
      // Journal d'accès (sortie standard), toutes requêtes confondues.
      log({
        ts: new Date(startedWall).toISOString(),
        method: req.method,
        path: (req.url ?? "").split("?")[0],
        status: res.statusCode,
        body_bytes: sent.bytes,
        header_bytes: headerBytes,
        completed: res.writableFinished,
        ms: Math.round(performance.now() - started),
        profile: profile.name,
      });
      if (attributed !== null) {
        recordRequest(attributed.runId, {
          t_start_wall_ms: startedWall,
          t_end_wall_ms: Date.now(),
          method: req.method === "HEAD" ? "HEAD" : "GET",
          path: attributed.path,
          rendition: renditionOf(attributed.path),
          status: res.statusCode,
          body_bytes: sent.bytes,
          header_bytes: headerBytes,
          completed: res.writableFinished,
          profile: profile.name,
        });
      }
    });
    let url;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      return sendJson(res, 400, { error: "URL invalide" });
    }
    /** @type {Promise<unknown>} */
    let work;
    if (url.pathname === "/metrics") {
      if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendJson(res, 405, { error: "méthode non autorisée" });
      }
      work = receiveMetrics(req, res, url.searchParams);
    } else {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.setHeader("Allow", "GET, HEAD");
        return sendJson(res, 405, { error: "méthode non autorisée" });
      }
      const split = splitRunPrefix(url.pathname);
      if (split === null) return sendJson(res, 404, { error: "introuvable" });
      if (split.runId !== null) attributed = { runId: split.runId, path: split.path };
      work = serveHls(req, res, split.path, sent);
    }
    work.catch(() => {
      if (!res.headersSent) sendJson(res, 500, { error: "erreur interne" });
      else res.destroy();
    });
    return undefined;
  });
  // Attente de toutes les écritures en cours (tests, arrêt propre).
  return Object.assign(server, {
    flushWrites: () => Promise.all([...writeQueues.values()]).then(() => undefined),
  });
}

async function main() {
  let options;
  try {
    options = parseOptions(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  if (!existsSync(DEFAULT_HLS_ROOT)) {
    console.error(
      `Attention : ${DEFAULT_HLS_ROOT} n'existe pas encore (tools/generate-hls.sh, après validation de ffmpeg).`,
    );
  }
  const server = createPocServer({
    profile: options.profile,
    log: options.quiet ? undefined : (entry) => console.log(JSON.stringify(entry)),
  });
  server.listen(options.port, options.host, () => {
    const p = options.profile;
    console.error(
      `Serveur HLS du POC : http://${options.host.includes(":") ? `[${options.host}]` : options.host}:${options.port}/ ` +
        `(profil ${p.name}${p.down_kbps === null ? ", sans limitation" : `, ${p.down_kbps} kbit/s, +${p.rtt_ms} ms`} ; ` +
        "simulation contrôlée, pas un réseau mobile réel)",
    );
  });
  const stop = () => server.close(() => void server.flushWrites().then(() => process.exit(0)));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

if (isMainModule(import.meta.url)) await main();
