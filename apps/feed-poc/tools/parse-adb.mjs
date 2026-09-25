// @ts-check
// Parseur des sorties Android du POC feed (LOT 05, branche poc/feed-perf uniquement).
// N'APPELLE JAMAIS adb : il lit des fichiers texte déjà collectés (tools/scenario-android.sh).
//
// LIMITE : les formats de `dumpsys gfxinfo`, `dumpsys meminfo`, de `pidof`, du tampon « crash » de logcat et
// des lignes ANR / lowmemorykiller / « has died » du journal système ont été
// reconstitués à partir de la documentation Android et du code AOSP, SANS appareil réel. Ils varient selon la
// version d'Android et le constructeur. Tant qu'une sortie réelle de l'appareil de test n'a pas été confrontée
// à ce parseur, chaque valeur doit être considérée « à confirmer ». Une ligne non reconnue donne null
// (jamais une valeur inventée).
//
// Usage :
//   node apps/feed-poc/tools/parse-adb.mjs gfxinfo <fichier>
//   node apps/feed-poc/tools/parse-adb.mjs meminfo <fichier>
//   node apps/feed-poc/tools/parse-adb.mjs crash <fichier> --package <package>
//   node apps/feed-poc/tools/parse-adb.mjs process-log <fichier> --package <package>
//   node apps/feed-poc/tools/parse-adb.mjs bundle <dossier> --package <package> --out <run_id>.adb.json
//   node apps/feed-poc/tools/parse-adb.mjs logcat-jsonl <journal> --run-id <run_id> --out <run_id>.jsonl
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ADB_SCHEMA_ID, CONTINUOUS_END_POINT, isValidRunId, pointRank } from "./lib/analysis.mjs";
import { isMainModule } from "./lib/cli.mjs";

/** @typedef {import("../src/metrics/types.ts").GfxInfo} GfxInfo */
/** @typedef {import("../src/metrics/types.ts").AdbRunData} AdbRunData */
/** @typedef {{ pid: number, package: string } | null} ProcessInfo */

export const PACKAGE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
/** Fichiers par point de collecte écrits par scenario-android.sh : meminfo-<point>.txt, pid-<point>.txt. */
export const POINT_PATTERN = /^(swipe-\d{3}|continuous-end)$/;
const POINT_FILE_PATTERN = /^(meminfo|pid)-(swipe-\d{3}|continuous-end)\.txt$/;

/**
 * Premier entier capturé par `pattern` (multiligne), ou null.
 * @param {string} text
 * @param {RegExp} pattern
 * @param {number} [group]
 * @returns {number | null}
 */
function firstNumber(text, pattern, group = 1) {
  const m = pattern.exec(text);
  const v = m?.[group];
  return v === undefined ? null : Number(v);
}

/**
 * Découpe une sortie dumpsys en blocs « ** <titre> in pid N [package] ** » et renvoie celui du package demandé
 * (ou le premier si aucun package n'est donné). Sans marqueur, tout le texte forme un seul bloc.
 * @param {string} text
 * @param {RegExp} marker - doit capturer (pid, package) et avoir l'option g et m
 * @param {string | undefined} pkg
 * @returns {{ process: ProcessInfo, body: string } | null}
 */
function selectBlock(text, marker, pkg) {
  const matches = [...text.matchAll(marker)];
  if (matches.length === 0) return { process: null, body: text };
  const blocks = matches.map((m, i) => ({
    process: { pid: Number(m[1]), package: String(m[2]) },
    body: text.slice(/** @type {number} */ (m.index), matches[i + 1]?.index ?? text.length),
  }));
  return pkg === undefined
    ? (blocks[0] ?? null)
    : (blocks.find((b) => b.process.package === pkg) ?? null);
}

/**
 * Statistiques de `dumpsys gfxinfo <package>` (après `reset`). « Janky frames » (définition Android 12+,
 * échéance d'image manquée) est distinct de « Janky frames (legacy) ». Les percentiles GPU (« 50th gpu
 * percentile ») ne sont pas confondus avec les percentiles d'image.
 * @param {string} text
 * @param {string} [pkg]
 * @returns {{ process: ProcessInfo, stats: GfxInfo }}
 */
export function parseGfxinfo(text, pkg) {
  const block = selectBlock(text, /^\*\* Graphics info for pid (\d+) \[([^\]]+)\] \*\*/gm, pkg);
  const body = block?.body ?? "";
  const janky = /^\s*Janky frames:\s*(\d+)\s*\(([\d.]+)%\)/m.exec(body);
  const legacy = /^\s*Janky frames \(legacy\):\s*(\d+)\s*\(([\d.]+)%\)/m.exec(body);
  /** @param {string} rank */
  const percentile = (rank) =>
    firstNumber(body, new RegExp(`^\\s*${rank} percentile:\\s*(\\d+)\\s*ms`, "m"));
  return {
    process: block?.process ?? null,
    stats: {
      total_frames: firstNumber(body, /^\s*Total frames rendered:\s*(\d+)/m),
      janky_frames: janky ? Number(janky[1]) : null,
      janky_percent: janky ? Number(janky[2]) : null,
      janky_frames_legacy: legacy ? Number(legacy[1]) : null,
      janky_percent_legacy: legacy ? Number(legacy[2]) : null,
      frame_time_p50_ms: percentile("50th"),
      frame_time_p90_ms: percentile("90th"),
      frame_time_p95_ms: percentile("95th"),
      frame_time_p99_ms: percentile("99th"),
    },
  };
}

const SUMMARY_LABELS = Object.freeze({
  java_heap: "Java Heap",
  native_heap: "Native Heap",
  code: "Code",
  stack: "Stack",
  graphics: "Graphics",
  private_other: "Private Other",
  system: "System",
});

/**
 * Mémoire de `dumpsys meminfo <package>` en Kio. Source du total, par ordre de préférence :
 * « TOTAL PSS: » (App Summary récent), « TOTAL: » (App Summary ancien), ligne « TOTAL » du tableau.
 * @param {string} text
 * @param {string} [pkg]
 */
export function parseMeminfo(text, pkg) {
  const block = selectBlock(text, /^\*\* MEMINFO in pid (\d+) \[([^\]]+)\] \*\*/gm, pkg);
  const body = block?.body ?? "";
  /** @type {[string, RegExp][]} */
  const sources = [
    ["app-summary-total-pss", /^\s*TOTAL PSS:\s+(\d+)/m],
    ["app-summary-total", /^\s*TOTAL:\s+(\d+)/m],
    ["table-total", /^\s*TOTAL\s+(\d+)\s/m],
  ];
  /** @type {number | null} */
  let total = null;
  /** @type {string | null} */
  let source = null;
  for (const [name, pattern] of sources) {
    total = firstNumber(body, pattern);
    if (total !== null) {
      source = name;
      break;
    }
  }
  /** @type {Record<string, number | null>} */
  const summary = {};
  for (const [key, label] of Object.entries(SUMMARY_LABELS)) {
    summary[key] = firstNumber(body, new RegExp(`^\\s*${label}:\\s+(\\d+)`, "m"));
  }
  return {
    process: block?.process ?? null,
    total_pss_kb: total,
    total_source: source,
    summary_kb: summary,
  };
}

/**
 * Nombre de crashs du package dans `adb logcat -b crash -d` : crashs Java (« AndroidRuntime: Process: <pkg>, PID »)
 * et natifs (ligne de tombstone « >>> <pkg> <<< »).
 * @param {string} text
 * @param {string} pkg
 */
export function parseCrashBuffer(text, pkg) {
  if (!PACKAGE_PATTERN.test(pkg)) throw new Error(`package invalide : ${pkg}`);
  const escaped = pkg.replace(/\./g, "\\.");
  const java =
    text.match(new RegExp(`AndroidRuntime:\\s+Process:\\s+${escaped},\\s+PID`, "g"))?.length ?? 0;
  const native = text.match(new RegExp(`>>> ${escaped} <<<`, "g"))?.length ?? 0;
  return { java, native, total: java + native };
}

/**
 * Journal système filtré sur le package (logcat -b main,system,events, lignes contenant le package) :
 * ANR (« ANR in <pkg> »), tués par lowmemorykiller (« lowmemorykiller: Kill '<pkg>' ») et morts signalées
 * par ActivityManager (« Process <pkg> (pid N) has died »). Formats à confirmer sur appareil ; un kill
 * mémoire n'est jamais déduit, seulement compté s'il est journalisé.
 * @param {string} text
 * @param {string} pkg
 */
export function parseProcessLog(text, pkg) {
  if (!PACKAGE_PATTERN.test(pkg)) throw new Error(`package invalide : ${pkg}`);
  const escaped = pkg.replace(/\./g, "\\.");
  /** @param {string} pattern */
  const count = (pattern) => text.match(new RegExp(pattern, "gm"))?.length ?? 0;
  return {
    anrs: count(`ANR in ${escaped}(?=[\\s(:]|$)`),
    lmk_kills: count(`lowmemorykiller: Kill '${escaped}'`),
    died_log: count(`Process ${escaped} \\(pid \\d+\\) has died`),
  };
}

/**
 * PID du processus principal dans la sortie de `pidof <package>` ; null si vide (processus absent) ou illisible.
 * @param {string} text
 * @returns {number | null}
 */
export function parsePid(text) {
  const m = /^\s*(\d+)(\s|$)/.exec(text);
  return m ? Number(m[1]) : null;
}

/**
 * Phase et nombre de swipes d'un point de collecte.
 * @param {string} point
 * @returns {{ phase: "swipe" | "continuous_playback", swipe: number | null }}
 */
export function describePoint(point) {
  if (!POINT_PATTERN.test(point)) throw new Error(`point de collecte invalide : ${point}`);
  return point === CONTINUOUS_END_POINT
    ? { phase: "continuous_playback", swipe: null }
    : { phase: "swipe", swipe: Number(point.slice("swipe-".length)) };
}

/**
 * Assemble les données Android d'un run (AdbRunData) à partir des textes collectés. Un texte absent (null)
 * donne une donnée null ou vide, jamais 0.
 * @param {{ pkg: string, gfxinfo: string | null, meminfo: { point: string, text: string }[],
 *   pids: { point: string, text: string }[], crash: string | null, processLog: string | null }} input
 * @returns {AdbRunData}
 */
export function buildAdbRunData(input) {
  if (!PACKAGE_PATTERN.test(input.pkg)) throw new Error(`package invalide : ${input.pkg}`);
  /** @param {{ point: string }} a @param {{ point: string }} b */
  const byPoint = (a, b) => pointRank(a.point) - pointRank(b.point);
  const crash = input.crash === null ? null : parseCrashBuffer(input.crash, input.pkg);
  const log = input.processLog === null ? null : parseProcessLog(input.processLog, input.pkg);
  return {
    schema: ADB_SCHEMA_ID,
    package: input.pkg,
    gfxinfo: input.gfxinfo === null ? null : parseGfxinfo(input.gfxinfo, input.pkg).stats,
    meminfo: [...input.meminfo].sort(byPoint).map((m) => ({
      point: m.point,
      ...describePoint(m.point),
      total_pss_kb: parseMeminfo(m.text, input.pkg).total_pss_kb,
    })),
    process: {
      pid_samples: [...input.pids].sort(byPoint).map((p) => {
        describePoint(p.point); // valide le nom du point
        return { point: p.point, pid: parsePid(p.text) };
      }),
      crashes: crash === null ? null : { java: crash.java, native: crash.native },
      anrs: log?.anrs ?? null,
      lmk_kills: log?.lmk_kills ?? null,
      died_log: log?.died_log ?? null,
    },
  };
}

/**
 * Lit le dossier brut d'un run : gfxinfo.txt, meminfo-<point>.txt, pid-<point>.txt, crash.txt,
 * process-log.txt. Les autres fichiers sont ignorés.
 * @param {string} dir
 * @param {string} pkg
 */
export function bundleDirectory(dir, pkg) {
  /** @param {string} name */
  const read = (name) =>
    existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null;
  /** @type {{ meminfo: { point: string, text: string }[], pid: { point: string, text: string }[] }} */
  const byKind = { meminfo: [], pid: [] };
  for (const name of readdirSync(dir).sort()) {
    const m = POINT_FILE_PATTERN.exec(name);
    if (!m) continue;
    const kind = /** @type {"meminfo" | "pid"} */ (m[1]);
    byKind[kind].push({ point: String(m[2]), text: readFileSync(join(dir, name), "utf8") });
  }
  return buildAdbRunData({
    pkg,
    gfxinfo: read("gfxinfo.txt"),
    meminfo: byKind.meminfo,
    pids: byKind.pid,
    crash: read("crash.txt"),
    processLog: read("process-log.txt"),
  });
}

/**
 * Reconstitue le JSONL d'un run exporté par l'application dans son journal (src/metrics/exporter.ts) : lignes
 * « FEEDPOC|<run_id>|<n>/<total>|<json> », quel que soit le préfixe ajouté par logcat. Les doublons sont
 * ignorés ; une ligne manquante, un total incohérent ou un JSON illisible (ligne tronquée) est une erreur :
 * jamais de reconstitution partielle.
 * @param {string} text
 * @param {string} runId
 * @returns {string}
 */
export function jsonlFromLogcat(text, runId) {
  if (!isValidRunId(runId)) throw new Error(`run_id invalide : ${runId}`);
  const prefix = `FEEDPOC|${runId}|`;
  /** @type {Map<number, string>} */
  const parts = new Map();
  /** @type {number | null} */
  let total = null;
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf(prefix);
    if (at === -1) continue;
    const m = /^(\d+)\/(\d+)\|(.*)$/.exec(line.slice(at + prefix.length));
    if (!m) continue;
    const n = Number(m[1]);
    const t = Number(m[2]);
    if (total !== null && t !== total) throw new Error(`totaux incohérents (${total} et ${t})`);
    total = t;
    const json = String(m[3]);
    try {
      JSON.parse(json);
    } catch {
      throw new Error(`ligne ${n} illisible (tronquée ?)`);
    }
    if (!parts.has(n)) parts.set(n, json);
  }
  if (total === null) throw new Error(`aucune ligne exportée pour le run ${runId}`);
  const missing = [];
  for (let n = 1; n <= total; n += 1) if (!parts.has(n)) missing.push(n);
  if (missing.length > 0) {
    throw new Error(
      `${missing.length} ligne(s) manquante(s) sur ${total} : ${missing.slice(0, 10).join(", ")}`,
    );
  }
  return `${Array.from({ length: total }, (_, i) => parts.get(i + 1)).join("\n")}\n`;
}

function main() {
  const [command, target, ...rest] = process.argv.slice(2);
  /** @param {string} name */
  const option = (name) => {
    const i = rest.indexOf(name);
    return i === -1 ? undefined : rest[i + 1];
  };
  const pkg = option("--package");
  const print = (/** @type {unknown} */ value) =>
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
  try {
    if (!target) throw new Error("fichier ou dossier attendu");
    if (command === "gfxinfo") print(parseGfxinfo(readFileSync(target, "utf8"), pkg));
    else if (command === "meminfo") print(parseMeminfo(readFileSync(target, "utf8"), pkg));
    else if (command === "crash") {
      if (!pkg) throw new Error("--package attendu");
      print(parseCrashBuffer(readFileSync(target, "utf8"), pkg));
    } else if (command === "process-log") {
      if (!pkg) throw new Error("--package attendu");
      print(parseProcessLog(readFileSync(target, "utf8"), pkg));
    } else if (command === "bundle") {
      const out = option("--out");
      if (!pkg || !out) throw new Error("--package et --out attendus");
      writeFileSync(out, `${JSON.stringify(bundleDirectory(target, pkg), null, 2)}\n`);
    } else if (command === "logcat-jsonl") {
      const runId = option("--run-id");
      const out = option("--out");
      if (!runId || !out) throw new Error("--run-id et --out attendus");
      writeFileSync(out, jsonlFromLogcat(readFileSync(target, "utf8"), runId), { flag: "wx" });
    } else {
      throw new Error(
        "commande attendue : gfxinfo, meminfo, crash, process-log, bundle ou logcat-jsonl",
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
}

if (isMainModule(import.meta.url)) main();
