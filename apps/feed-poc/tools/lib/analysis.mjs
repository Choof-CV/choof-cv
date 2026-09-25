// @ts-check
// Logique pure d'analyse des runs du POC feed (LOT 05, contrat de mesure V1) : aucune entrée/sortie, aucune
// dépendance, aucun import React Native. Utilisée par tools/analyze.mjs, tools/hls-server.mjs (validation) et
// par les tests. Pour une même entrée, le résultat est identique octet pour octet (tri explicite, arrondi fixe,
// aucun horodatage d'analyse, aucun chemin absolu).
//
// Règles anti-faux PASS :
// - une capacité déclarée « missing » donne "not-instrumented" ; déclarée « enabled » sans donnée : "missing" ;
// - une donnée partielle (stall non terminé…) donne "incomplete-data" ; trop peu d'échantillons :
//   "insufficient-data" ; aucune de ces valeurs n'est jamais convertie en nombre ;
// - un critère sans valeur numérique n'est jamais PASS et rend le run INCOMPLETE.

/** @typedef {import("../../src/metrics/types.ts").RunHeader} RunHeader */
/** @typedef {import("../../src/metrics/types.ts").FeedEvent} FeedEvent */
/** @typedef {import("../../src/metrics/types.ts").ItemActiveEvent} ItemActiveEvent */
/** @typedef {import("../../src/metrics/types.ts").FirstFrameEvent} FirstFrameEvent */
/** @typedef {import("../../src/metrics/types.ts").PlayingEvent} PlayingEvent */
/** @typedef {import("../../src/metrics/types.ts").AdbRunData} AdbRunData */
/** @typedef {import("../../src/metrics/types.ts").ServerLogHeader} ServerLogHeader */
/** @typedef {import("../../src/metrics/types.ts").ServerRequestRecord} ServerRequestRecord */
/** @typedef {import("../../src/metrics/types.ts").NetworkProfileName} NetworkProfileName */
/** @typedef {import("../../src/metrics/types.ts").PhaseName} PhaseName */
/** @typedef {import("../../src/metrics/types.ts").CapabilityName} CapabilityName */
/** @typedef {number | "missing" | "insufficient-data" | "not-instrumented" | "incomplete-data"} MetricValue */
/** @typedef {"run" | PhaseName} Scope */
/** @typedef {Record<Scope, Record<string, MetricValue>>} ScopedMetrics */
/** @typedef {{ line: number, reason: string }} InputIssue */
/** @typedef {{ start: number, end: number }} PhaseWindow */
/**
 * @typedef {object} Criterion
 * @property {string} id
 * @property {Scope} scope - portée de la métrique : run entier ou phase
 * @property {string} metric - clé dans metrics[scope]
 * @property {"<=" | ">=" | "=="} op
 * @property {Record<NetworkProfileName, number | null>} limit - null : non applicable à ce profil
 * @property {string} description
 */
/**
 * @typedef {"PASS" | "FAIL" | "MISSING" | "INSUFFICIENT-DATA" | "NOT-INSTRUMENTED" | "INCOMPLETE-DATA" |
 *   "NOT-APPLICABLE"} CriterionStatus
 */
/**
 * @typedef {object} CriterionResult
 * @property {string} id
 * @property {Scope} scope
 * @property {string} metric
 * @property {string} op
 * @property {number | null} limit
 * @property {MetricValue} value
 * @property {CriterionStatus} status
 */
/**
 * @typedef {{ file: string, text: string, adb: { file: string, data: unknown } | null,
 *   server: { file: string, text: string } | null }} RunInput
 */

export const SCHEMA_ID = "choofcv.poc.feed-perf/1";
export const ADB_SCHEMA_ID = "choofcv.poc.feed-perf.adb/1";
export const SERVER_SCHEMA_ID = "choofcv.poc.feed-perf.server/1";
export const RESULTS_SCHEMA_ID = "choofcv.poc.feed-perf.results/1";
export const EVENT_TYPES = Object.freeze([
  "session_start",
  "phase_start",
  "phase_end",
  "item_active",
  "first_frame",
  "status",
  "playing",
  "stall_start",
  "stall_end",
  "error",
  "js_fps",
  "run_end",
]);
export const PHASES = Object.freeze(/** @type {const} */ (["swipe", "continuous_playback"]));
export const ACTIVATION_CAUSES = Object.freeze(["initial", "swipe", "auto_advance"]);
export const CAPABILITIES = Object.freeze(
  /** @type {const} */ ([
    "first_frame",
    "playback_state",
    "stall",
    "js_fps",
    "process_liveness",
    "memory",
    "gfxinfo",
    "server_bytes",
  ]),
);
export const CAPABILITY_STATES = Object.freeze(["enabled", "missing"]);
export const NETWORK_PROFILES = Object.freeze(/** @type {const} */ (["wifi", "mobile-avg"]));
export const PLAYER_STATUSES = Object.freeze(["idle", "loading", "readyToPlay", "error"]);
export const BUILD_TYPES = Object.freeze(["release", "expo-go-production", "debug"]);
export const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
/** Noms de périphériques réservés par Windows : jamais utilisables comme nom de fichier de run. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

/** En dessous de ce nombre d'échantillons, un p90 est "insufficient-data". */
export const MIN_SAMPLES_P90 = 10;
/** Durée de phase minimale pour exprimer des stalls ou des Mo par minute. */
export const MIN_WINDOW_MS_PER_MINUTE = 60_000;
/**
 * Durée minimale d'un stall terminé pour qu'il compte dans les métriques de stall (ms). 0 : tous les stalls
 * comptent (valeur du premier run de validation ; aucune valeur n'est décidée). Les stalls plus courts restent dans
 * les données brutes et sont rapportés (short_stalls_ignored) ; un stall non terminé compte toujours.
 */
export const MIN_STALL_DURATION_MS = 0;
/** Points de collecte Android utilisés par les seuils mémoire. */
export const MEMORY_POINT_BASE = "swipe-020";
export const MEMORY_POINT_END = "swipe-100";
export const CONTINUOUS_END_POINT = "continuous-end";
/** Nombre de runs retenus exigés par SHA, par appareil Android et par profil (protocole). */
export const REQUIRED_RUNS_PER_PROFILE = 3;

export const THRESHOLDS_STATUS = "proposed-not-validated";

/**
 * Identifiant de run valide : motif RUN_ID_PATTERN, hors noms réservés Windows (CON, NUL…).
 * @param {unknown} id
 * @returns {id is string}
 */
export function isValidRunId(id) {
  return typeof id === "string" && RUN_ID_PATTERN.test(id) && !WINDOWS_RESERVED.test(id);
}

/**
 * Critères de stall, déclinés pour une phase (le fil JavaScript n'est mesuré qu'en phase swipe).
 * @param {PhaseName} phase
 * @param {string} suffix
 * @returns {Criterion[]}
 */
function perPhaseCriteria(phase, suffix) {
  return [
    {
      id: `stalled_share_${suffix}`,
      scope: phase,
      metric: "stalled_share",
      op: "<=",
      limit: { wifi: 0.005, "mobile-avg": 0.02 },
      description: `part du temps en rebuffering (phase ${phase})`,
    },
    {
      id: `stalls_per_minute_${suffix}`,
      scope: phase,
      metric: "stalls_per_minute",
      op: "<=",
      limit: { wifi: 1, "mobile-avg": 1 },
      description: `au plus 1 stall par minute (phase ${phase})`,
    },
    {
      id: `max_stall_${suffix}`,
      scope: phase,
      metric: "max_stall_ms",
      op: "<=",
      limit: { wifi: 3000, "mobile-avg": 3000 },
      description: `aucun stall > 3 s (phase ${phase})`,
    },
  ];
}

/**
 * Seuils proposés (LOT 05, non validés). Conversions : 55 fps ≈ 18,18 ms par image ; 45 fps ≈ 22,22 ms.
 * @type {readonly Criterion[]}
 */
export const CRITERIA = Object.freeze([
  {
    id: "ui_frame_time_p50",
    scope: "swipe",
    metric: "ui_frame_time_p50_ms",
    op: "<=",
    limit: { wifi: 18.18, "mobile-avg": 18.18 },
    description: "fil UI : médiane ≥ 55 fps (temps d'image p50 gfxinfo ≤ 18,18 ms)",
  },
  {
    id: "ui_frame_time_p90",
    scope: "swipe",
    metric: "ui_frame_time_p90_ms",
    op: "<=",
    limit: { wifi: 22.22, "mobile-avg": 22.22 },
    description: "fil UI : p10 ≥ 45 fps (temps d'image p90 gfxinfo ≤ 22,22 ms)",
  },
  {
    id: "ui_janky_share",
    scope: "swipe",
    metric: "ui_janky_share",
    op: "<=",
    limit: { wifi: 0.1, "mobile-avg": 0.1 },
    description: "images saccadées (gfxinfo « Janky frames ») ≤ 10 %",
  },
  {
    id: "js_fps_median",
    scope: "swipe",
    metric: "js_fps_median",
    op: ">=",
    limit: { wifi: 50, "mobile-avg": 50 },
    description: "fil JavaScript : médiane ≥ 50 fps pendant les swipes",
  },
  {
    id: "js_max_freeze_swipe",
    scope: "swipe",
    metric: "js_max_freeze_ms",
    op: "<=",
    limit: { wifi: 700, "mobile-avg": 700 },
    description: "fil JavaScript : aucun gel > 700 ms pendant les swipes",
  },
  {
    id: "ttff_median",
    scope: "swipe",
    metric: "ttff_median_ms",
    op: "<=",
    limit: { wifi: 500, "mobile-avg": 1000 },
    description: "time-to-first-frame après swipe : médiane",
  },
  {
    id: "ttff_p90",
    scope: "swipe",
    metric: "ttff_p90_ms",
    op: "<=",
    limit: { wifi: 1000, "mobile-avg": 2000 },
    description: "time-to-first-frame après swipe : p90",
  },
  {
    id: "first_launch",
    scope: "run",
    metric: "first_launch_ms",
    op: "<=",
    limit: { wifi: 1500, "mobile-avg": 2500 },
    description: "première vidéo au lancement du feed",
  },
  ...perPhaseCriteria("swipe", "swipe"),
  ...perPhaseCriteria("continuous_playback", "continuous"),
  {
    id: "memory_after_100",
    scope: "swipe",
    metric: "memory_swipe_100_mib",
    op: "<=",
    limit: { wifi: 350, "mobile-avg": 350 },
    description: "mémoire (TOTAL PSS) après 100 swipes ≤ 350 Mio",
  },
  {
    id: "memory_growth",
    scope: "swipe",
    metric: "memory_growth_20_100",
    op: "<=",
    limit: { wifi: 0.15, "mobile-avg": 0.15 },
    description: "croissance mémoire entre les swipes 20 et 100 ≤ 15 %",
  },
  {
    id: "one_video_per_item",
    scope: "run",
    metric: "items_without_first_frame",
    op: "==",
    limit: { wifi: 0, "mobile-avg": 0 },
    description: "chaque élément activé affiche sa vidéo (100 %)",
  },
  {
    id: "no_concurrent_playback",
    scope: "run",
    metric: "max_concurrent_playing",
    op: "<=",
    limit: { wifi: 1, "mobile-avg": 1 },
    description: "jamais deux lecteurs en lecture simultanée (indicateur de chevauchement audio)",
  },
  {
    id: "previous_paused",
    scope: "swipe",
    metric: "previous_pause_max_ms",
    op: "<=",
    limit: { wifi: 150, "mobile-avg": 150 },
    description: "vidéo précédente en pause ≤ 150 ms après le swipe",
  },
  {
    id: "no_crash",
    scope: "run",
    metric: "crashes",
    op: "==",
    limit: { wifi: 0, "mobile-avg": 0 },
    description: "aucun crash (tampon crash de logcat)",
  },
  {
    id: "process_alive",
    scope: "run",
    metric: "process_deaths",
    op: "==",
    limit: { wifi: 0, "mobile-avg": 0 },
    description: "processus jamais disparu ni remplacé (PID relevé à chaque point de collecte)",
  },
  {
    id: "no_anr",
    scope: "run",
    metric: "anrs",
    op: "==",
    limit: { wifi: 0, "mobile-avg": 0 },
    description: "aucun ANR (journal filtré « ANR in <package> »)",
  },
  {
    id: "mobile_start_rendition",
    scope: "run",
    metric: "first_launch_video_height",
    op: "<=",
    limit: { wifi: null, "mobile-avg": 360 },
    description: "profil mobile : démarrage en ≤ 360p",
  },
]);

/** Critères proposés non mesurables automatiquement : vérification manuelle (vidéo d'écran). */
export const MANUAL_CHECKS = Object.freeze([
  { id: "black_screen", description: "écran noir visible ≤ 300 ms lors d'un swipe", limit_ms: 300 },
  {
    id: "no_audio_overlap",
    description: "aucun chevauchement audio audible (complète no_concurrent_playback)",
    limit_ms: 0,
  },
]);

// ---------------------------------------------------------------------------------------------------------
// Statistiques

/**
 * Arrondi fixe à 6 décimales : sortie stable, sans bruit de virgule flottante.
 * @param {number} x
 */
export function round(x) {
  const r = Math.round(x * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Quantile par interpolation linéaire entre rangs (méthode « type 7 », celle de NumPy par défaut).
 * @param {readonly number[]} values
 * @param {number} p - entre 0 et 1
 * @returns {number}
 */
export function quantile(values, p) {
  if (values.length === 0) throw new Error("quantile : aucune valeur");
  if (!(p >= 0 && p <= 1)) throw new Error(`quantile : p hors de [0, 1] : ${p}`);
  const sorted = [...values].sort((a, b) => a - b);
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const a = /** @type {number} */ (sorted[lo]);
  const b = sorted[lo + 1] ?? a;
  return a + (h - lo) * (b - a);
}

/**
 * Médiane d'un échantillon ; "missing" s'il est vide.
 * @param {readonly number[]} values
 * @returns {MetricValue}
 */
export function median(values) {
  return values.length === 0 ? "missing" : round(quantile(values, 0.5));
}

/**
 * p10 d'un échantillon ; "insufficient-data" sous MIN_SAMPLES_P90 valeurs (même exigence que le p90).
 * @param {readonly number[]} values
 * @returns {MetricValue}
 */
export function p10(values) {
  if (values.length === 0) return "missing";
  if (values.length < MIN_SAMPLES_P90) return "insufficient-data";
  return round(quantile(values, 0.1));
}

/**
 * p90 d'un échantillon ; "insufficient-data" sous MIN_SAMPLES_P90 valeurs.
 * @param {readonly number[]} values
 * @returns {MetricValue}
 */
export function p90(values) {
  if (values.length === 0) return "missing";
  if (values.length < MIN_SAMPLES_P90) return "insufficient-data";
  return round(quantile(values, 0.9));
}

// ---------------------------------------------------------------------------------------------------------
// Validation des entrées

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** @param {unknown} v */
function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

/** @param {unknown} v */
function isIndex(v) {
  return Number.isInteger(v) && /** @type {number} */ (v) >= 0;
}

/** @param {unknown} v */
function isIndexOrNull(v) {
  return v === null || isIndex(v);
}

/** @param {unknown} v */
function isVersion(v) {
  return typeof v === "string" && v.trim() !== "" && v.trim().toLowerCase() !== "latest";
}

/** @param {unknown} v */
function isPositiveOrNull(v) {
  return v === null || (isFiniteNumber(v) && /** @type {number} */ (v) >= 0);
}

/**
 * @param {readonly string[]} list
 * @param {unknown} v
 */
function oneOf(list, v) {
  return typeof v === "string" && list.includes(v);
}

/**
 * Valide l'en-tête d'un run ; renvoie la liste des problèmes (vide si valide).
 * @param {unknown} h
 * @returns {string[]}
 */
export function validateHeader(h) {
  if (!isObject(h)) return ["en-tête : objet JSON attendu"];
  const errors = [];
  if (h["schema"] !== SCHEMA_ID) errors.push(`en-tête : schema doit valoir ${SCHEMA_ID}`);
  if (!isValidRunId(h["run_id"])) errors.push("en-tête : run_id invalide");
  if (typeof h["git_sha"] !== "string" || !/^[0-9a-f]{7,40}$/.test(h["git_sha"])) {
    errors.push("en-tête : git_sha invalide (7 à 40 caractères hexadécimaux)");
  }
  for (const key of ["expo_sdk", "react_native", "expo_video"]) {
    if (!isVersion(h[key])) errors.push(`en-tête : ${key} doit être une version exacte`);
  }
  const d = h["device"];
  if (
    !isObject(d) ||
    !oneOf(["android", "ios"], d["platform"]) ||
    typeof d["model"] !== "string" ||
    d["model"].trim() === "" ||
    typeof d["os_version"] !== "string" ||
    d["os_version"].trim() === "" ||
    !(isFiniteNumber(d["ram_gb"]) && /** @type {number} */ (d["ram_gb"]) > 0) ||
    !(isFiniteNumber(d["refresh_hz"]) && /** @type {number} */ (d["refresh_hz"]) > 0)
  ) {
    errors.push("en-tête : device invalide (platform, model, os_version, ram_gb, refresh_hz)");
  }
  const b = h["build"];
  if (!isObject(b) || !oneOf(BUILD_TYPES, b["type"]) || typeof b["js_dev"] !== "boolean") {
    errors.push("en-tête : build invalide (type, js_dev)");
  }
  const n = h["network_profile"];
  if (
    !isObject(n) ||
    !oneOf(NETWORK_PROFILES, n["name"]) ||
    !isPositiveOrNull(n["down_kbps"]) ||
    !isPositiveOrNull(n["rtt_ms"]) ||
    !isPositiveOrNull(n["measured_down_kbps"]) ||
    !isPositiveOrNull(n["measured_rtt_ms"])
  ) {
    errors.push("en-tête : network_profile invalide");
  }
  const s = h["scenario"];
  if (
    !isObject(s) ||
    !isIndex(s["swipes"]) ||
    !isIndex(s["interval_ms"]) ||
    !isIndex(s["continuous_s"]) ||
    typeof s["warmup"] !== "boolean"
  ) {
    errors.push("en-tête : scenario invalide (swipes, interval_ms, continuous_s, warmup)");
  }
  const inst = h["instrumentation"];
  if (
    !isObject(inst) ||
    Object.keys(inst).length !== CAPABILITIES.length ||
    !CAPABILITIES.every((c) => oneOf(CAPABILITY_STATES, inst[c]))
  ) {
    errors.push(
      `en-tête : instrumentation doit déclarer exactement ${CAPABILITIES.join(", ")} (enabled | missing)`,
    );
  }
  return errors;
}

/**
 * Valide un événement ; renvoie la raison du rejet ou null.
 * @param {unknown} e
 * @returns {string | null}
 */
export function validateEvent(e) {
  if (!isObject(e)) return "événement : objet JSON attendu";
  if (!isFiniteNumber(e["t_ms"])) return "événement : t_ms numérique attendu";
  const type = e["type"];
  if (!oneOf(EVENT_TYPES, type)) return `événement : type inconnu (${String(type)})`;
  const needsIndex = [
    "item_active",
    "first_frame",
    "status",
    "playing",
    "stall_start",
    "stall_end",
  ];
  if (needsIndex.includes(String(type)) && !isIndex(e["index"])) {
    return `${String(type)} : index entier ≥ 0 attendu`;
  }
  switch (type) {
    case "phase_start":
    case "phase_end":
      return oneOf(PHASES, e["phase"]) && isFiniteNumber(e["wall_ms"])
        ? null
        : `${type} : phase (${PHASES.join(" | ")}) et wall_ms attendus`;
    case "item_active":
      return oneOf(ACTIVATION_CAUSES, e["cause"])
        ? null
        : `item_active : cause attendue (${ACTIVATION_CAUSES.join(" | ")})`;
    case "first_frame":
      return e["video_height"] === undefined || isIndex(e["video_height"])
        ? null
        : "first_frame : video_height entier attendu";
    case "status":
      return oneOf(PLAYER_STATUSES, e["status"]) ? null : "status : valeur inconnue";
    case "playing":
      return typeof e["playing"] === "boolean" ? null : "playing : booléen attendu";
    case "error":
      if (e["index"] !== undefined && !isIndex(e["index"])) return "error : index invalide";
      return typeof e["message"] === "string" && typeof e["fatal"] === "boolean"
        ? null
        : "error : message (chaîne) et fatal (booléen) attendus";
    case "run_end":
      return isFiniteNumber(e["wall_ms"]) ? null : "run_end : wall_ms attendu";
    case "js_fps":
      return isFiniteNumber(e["fps"]) &&
        /** @type {number} */ (e["fps"]) >= 0 &&
        isFiniteNumber(e["max_frame_gap_ms"]) &&
        /** @type {number} */ (e["max_frame_gap_ms"]) >= 0 &&
        isFiniteNumber(e["window_ms"]) &&
        /** @type {number} */ (e["window_ms"]) > 0
        ? null
        : "js_fps : fps, max_frame_gap_ms et window_ms numériques attendus";
    default:
      return null;
  }
}

/**
 * Valide les données Android d'un run (tools/parse-adb.mjs) ; renvoie la liste des problèmes.
 * @param {unknown} a
 * @returns {string[]}
 */
export function validateAdb(a) {
  if (!isObject(a)) return ["adb : objet JSON attendu"];
  const errors = [];
  if (a["schema"] !== ADB_SCHEMA_ID) errors.push(`adb : schema doit valoir ${ADB_SCHEMA_ID}`);
  if (typeof a["package"] !== "string") errors.push("adb : package attendu");
  const g = a["gfxinfo"];
  if (g !== null && (!isObject(g) || !Object.values(g).every((v) => isPositiveOrNull(v)))) {
    errors.push("adb : gfxinfo invalide");
  }
  const mem = a["meminfo"];
  if (
    !Array.isArray(mem) ||
    !mem.every(
      (m) =>
        isObject(m) &&
        typeof m["point"] === "string" &&
        oneOf(PHASES, m["phase"]) &&
        isIndexOrNull(m["swipe"]) &&
        isPositiveOrNull(m["total_pss_kb"]),
    )
  ) {
    errors.push("adb : meminfo invalide");
  }
  const p = a["process"];
  const crashes = isObject(p) ? p["crashes"] : undefined;
  if (
    !isObject(p) ||
    !Array.isArray(p["pid_samples"]) ||
    !p["pid_samples"].every(
      (s) => isObject(s) && typeof s["point"] === "string" && isIndexOrNull(s["pid"]),
    ) ||
    !(
      crashes === null ||
      (isObject(crashes) && isIndex(crashes["java"]) && isIndex(crashes["native"]))
    ) ||
    !isIndexOrNull(p["anrs"]) ||
    !isIndexOrNull(p["lmk_kills"]) ||
    !isIndexOrNull(p["died_log"])
  ) {
    errors.push("adb : process invalide");
  }
  return errors;
}

/**
 * Valide un enregistrement de requête du serveur HLS ; renvoie la raison du rejet ou null.
 * @param {unknown} r
 * @returns {string | null}
 */
export function validateServerRecord(r) {
  if (!isObject(r)) return "requête : objet JSON attendu";
  return isFiniteNumber(r["t_start_wall_ms"]) &&
    isFiniteNumber(r["t_end_wall_ms"]) &&
    oneOf(["GET", "HEAD"], r["method"]) &&
    typeof r["path"] === "string" &&
    (r["rendition"] === null || typeof r["rendition"] === "string") &&
    isIndex(r["status"]) &&
    isIndex(r["body_bytes"]) &&
    isIndex(r["header_bytes"]) &&
    typeof r["completed"] === "boolean" &&
    oneOf(NETWORK_PROFILES, r["profile"])
    ? null
    : "requête : champs invalides";
}

/**
 * Lit le texte JSON Lines d'un run : en-tête (ligne 1) puis événements. Les lignes invalides sont écartées
 * et signalées (numéro de ligne), jamais corrigées.
 * @param {string} text
 * @returns {{ header: RunHeader | null, events: FeedEvent[], issues: InputIssue[] }}
 */
export function parseRunText(text) {
  /** @type {InputIssue[]} */
  const issues = [];
  /** @type {FeedEvent[]} */
  const events = [];
  /** @type {RunHeader | null} */
  let header = null;
  let headerSeen = false;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === "") return;
    /** @type {unknown} */
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      issues.push({ line: i + 1, reason: "JSON invalide" });
      headerSeen = true;
      return;
    }
    if (!headerSeen) {
      headerSeen = true;
      const errors = validateHeader(value);
      if (errors.length === 0) header = /** @type {RunHeader} */ (value);
      else issues.push(...errors.map((reason) => ({ line: i + 1, reason })));
      return;
    }
    const reason = validateEvent(value);
    if (reason === null) events.push(/** @type {FeedEvent} */ (value));
    else issues.push({ line: i + 1, reason });
  });
  if (!headerSeen) issues.push({ line: 0, reason: "fichier vide : en-tête absent" });
  return { header, events, issues };
}

/**
 * Lit le journal d'octets du serveur (runs/<run_id>.server.jsonl).
 * @param {string} text
 * @param {string} runId - run_id attendu
 * @returns {{ header: ServerLogHeader | null, records: ServerRequestRecord[], issues: string[] }}
 */
export function parseServerText(text, runId) {
  /** @type {string[]} */
  const issues = [];
  /** @type {ServerRequestRecord[]} */
  const records = [];
  /** @type {ServerLogHeader | null} */
  let header = null;
  let headerSeen = false;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === "") return;
    /** @type {unknown} */
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      issues.push(`serveur ligne ${i + 1} : JSON invalide`);
      headerSeen = true;
      return;
    }
    if (!headerSeen) {
      headerSeen = true;
      const p = isObject(value) ? value["profile"] : undefined;
      if (
        isObject(value) &&
        value["schema"] === SERVER_SCHEMA_ID &&
        value["run_id"] === runId &&
        isObject(p) &&
        oneOf(NETWORK_PROFILES, p["name"])
      ) {
        header = /** @type {ServerLogHeader} */ (/** @type {unknown} */ (value));
      } else {
        issues.push(`serveur ligne ${i + 1} : en-tête invalide ou run_id différent`);
      }
      return;
    }
    const reason = validateServerRecord(value);
    if (reason === null) records.push(/** @type {ServerRequestRecord} */ (value));
    else issues.push(`serveur ligne ${i + 1} : ${reason}`);
  });
  if (!headerSeen) issues.push("serveur : fichier vide");
  return { header, records, issues };
}

// ---------------------------------------------------------------------------------------------------------
// Métriques d'un run

/**
 * Fenêtres des phases à partir des événements phase_start / phase_end. Toute anomalie est signalée ;
 * une phase non terminée est bornée par la fin du run et signalée (run INCOMPLETE).
 * @param {readonly FeedEvent[]} ordered
 * @param {number | null} lastT
 * @param {string[]} issues
 * @returns {Record<PhaseName, PhaseWindow | null>}
 */
function phaseWindows(ordered, lastT, issues) {
  /** @type {Record<PhaseName, PhaseWindow | null>} */
  const windows = { swipe: null, continuous_playback: null };
  /** @type {Map<string, number>} */
  const starts = new Map();
  /** @type {Map<string, number>} */
  const ends = new Map();
  for (const e of ordered) {
    if (e.type !== "phase_start" && e.type !== "phase_end") continue;
    const map = e.type === "phase_start" ? starts : ends;
    if (map.has(e.phase)) issues.push(`phase ${e.phase} : ${e.type} répété`);
    else map.set(e.phase, e.t_ms);
  }
  for (const phase of PHASES) {
    const start = starts.get(phase);
    const end = ends.get(phase);
    if (start === undefined) {
      issues.push(`phase ${phase} : absente`);
      continue;
    }
    if (end === undefined) {
      issues.push(`phase ${phase} : non terminée`);
      windows[phase] = { start, end: Math.max(start, lastT ?? start) };
    } else if (end < start) {
      issues.push(`phase ${phase} : fin avant le début`);
    } else {
      windows[phase] = { start, end };
    }
  }
  const sw = windows.swipe;
  const cp = windows.continuous_playback;
  if (sw && cp && cp.start < sw.end) {
    issues.push("phases : continuous_playback commence avant la fin de swipe");
  }
  return windows;
}

/**
 * @param {PhaseWindow | null} w
 * @param {number} t
 */
function inWindow(w, t) {
  return w !== null && t >= w.start && t < w.end;
}

/**
 * Calcule les métriques d'un run, par portée (run, swipe, continuous_playback), en respectant les capacités
 * déclarées. Définitions exactes : docs/poc/feed-perf.md §4.
 * @param {RunHeader} header
 * @param {readonly FeedEvent[]} events
 * @param {AdbRunData | null} adb
 * @param {ServerRequestRecord[] | null} server
 * @param {{ minStallMs?: number }} [options] - minStallMs : MIN_STALL_DURATION_MS par défaut
 */
export function computeMetrics(header, events, adb, server, options = {}) {
  const minStallMs = options.minStallMs ?? MIN_STALL_DURATION_MS;
  /** @param {CapabilityName} name */
  const cap = (name) => header.instrumentation[name] === "enabled";
  /**
   * @param {CapabilityName} name
   * @param {() => MetricValue} compute
   * @returns {MetricValue}
   */
  const gated = (name, compute) => (cap(name) ? compute() : "not-instrumented");
  /** @type {string[]} */
  const validity = [];

  // Tri stable par horodatage (l'ordre des lignes départage les égalités).
  const ordered = events
    .map((e, i) => ({ e, i }))
    .sort((x, y) => x.e.t_ms - y.e.t_ms || x.i - y.i)
    .map((x) => x.e);
  const lastT = ordered.at(-1)?.t_ms ?? null;

  /** @type {number | null} */
  let sessionStart = null;
  /** @type {ItemActiveEvent[]} */
  const actives = [];
  /** @type {FirstFrameEvent[]} */
  const firstFrames = [];
  /** @type {PlayingEvent[]} */
  const playingEvents = [];
  /** @type {{ index: number, start: number, end: number | null }[]} */
  const stalls = [];
  /** @type {Map<number, number>} */
  const openStalls = new Map();
  /** @type {{ t: number, fps: number, gap: number }[]} */
  const fpsSamples = [];
  const counts = { status: 0, stall: 0, error: 0, fatal: 0 };

  for (const e of ordered) {
    switch (e.type) {
      case "session_start":
        if (sessionStart === null) sessionStart = e.t_ms;
        break;
      case "item_active":
        actives.push(e);
        break;
      case "first_frame":
        firstFrames.push(e);
        break;
      case "status":
        counts.status += 1;
        break;
      case "playing":
        playingEvents.push(e);
        break;
      case "stall_start":
        counts.stall += 1;
        // Un second début sans fin pour le même élément est ignoré (le premier fait foi).
        if (!openStalls.has(e.index)) openStalls.set(e.index, e.t_ms);
        break;
      case "stall_end": {
        counts.stall += 1;
        const start = openStalls.get(e.index);
        if (start !== undefined) {
          stalls.push({ index: e.index, start, end: e.t_ms });
          openStalls.delete(e.index);
        }
        break;
      }
      case "error":
        counts.error += 1;
        if (e.fatal) counts.fatal += 1;
        break;
      case "js_fps":
        fpsSamples.push({ t: e.t_ms, fps: e.fps, gap: e.max_frame_gap_ms });
        break;
      default:
        break;
    }
  }
  // Stall commencé et jamais terminé avant la fin du run : durée inconnue (incomplete-data).
  for (const [index, start] of [...openStalls.entries()].sort((a, b) => a[0] - b[0])) {
    stalls.push({ index, start, end: null });
  }

  // --- Capacités déclarées « missing » alors que des données existent : incohérence signalée.
  /** @type {[CapabilityName, boolean][]} */
  const present = [
    ["first_frame", firstFrames.length > 0],
    ["playback_state", counts.status + playingEvents.length > 0],
    ["stall", counts.stall > 0],
    ["js_fps", fpsSamples.length > 0],
    ["memory", (adb?.meminfo.length ?? 0) > 0],
    ["gfxinfo", (adb?.gfxinfo ?? null) !== null],
    [
      "process_liveness",
      adb !== null &&
        (adb.process.pid_samples.length > 0 ||
          adb.process.crashes !== null ||
          adb.process.anrs !== null ||
          adb.process.lmk_kills !== null ||
          adb.process.died_log !== null),
    ],
    ["server_bytes", server !== null],
  ];
  for (const [name, has] of present) {
    if (has && !cap(name))
      validity.push(`capacité ${name} déclarée missing mais des données existent`);
    // Capacité déclarée sans aucune donnée : run incomplet (sauf stall, où zéro événement = zéro stall mesuré).
    if (!has && cap(name) && name !== "stall") {
      validity.push(`capacité ${name} déclarée enabled mais aucune donnée reçue`);
    }
  }

  // --- Fin du run : run_end unique et dernier événement ; sinon run tronqué ou incohérent.
  const runEnds = ordered.filter((e) => e.type === "run_end");
  if (runEnds.length === 0)
    validity.push("run_end absent : run tronqué (crash ou export incomplet)");
  if (runEnds.length > 1) validity.push(`run_end répété (${runEnds.length})`);
  if (runEnds.length > 0 && ordered.at(-1)?.type !== "run_end") {
    validity.push("événements après run_end");
  }

  // --- Phases et causes d'activation.
  const windows = phaseWindows(ordered, lastT, validity);
  const fpsOutside = fpsSamples.filter((s) => !inWindow(windows.swipe, s.t)).length;
  if (fpsOutside > 0) validity.push(`${fpsOutside} échantillon(s) js_fps hors de la phase swipe`);
  const initial = actives.filter((a) => a.cause === "initial");
  if (initial.length !== 1 || actives[0]?.cause !== "initial") {
    validity.push("activation : exactement une activation « initial », en premier, attendue");
  }
  const swipeOutside = actives.filter(
    (a) => a.cause === "swipe" && !inWindow(windows.swipe, a.t_ms),
  );
  if (swipeOutside.length > 0)
    validity.push(`${swipeOutside.length} swipe(s) hors de la phase swipe`);
  const autoOutside = actives.filter(
    (a) => a.cause === "auto_advance" && !inWindow(windows.continuous_playback, a.t_ms),
  );
  if (autoOutside.length > 0) {
    validity.push(`${autoOutside.length} auto_advance hors de la phase continuous_playback`);
  }

  // --- Première image : premier lancement, time-to-first-frame par cause, éléments sans image.
  /**
   * @param {number} index
   * @param {number} from - inclus
   * @param {number} to - exclu
   */
  const frameBetween = (index, from, to) =>
    firstFrames.find((f) => f.index === index && f.t_ms >= from && f.t_ms < to);
  /** @type {Record<string, number[]>} */
  const ttffByCause = { swipe: [], auto_advance: [] };
  /** @type {Record<string, number>} */
  const preloadedByCause = { swipe: 0, auto_advance: 0 };
  let withoutFrame = 0;
  /** @type {FirstFrameEvent | undefined} */
  let launchFrame;
  actives.forEach((a, k) => {
    const end = actives[k + 1]?.t_ms ?? Infinity;
    if (k === 0) {
      launchFrame = frameBetween(a.index, sessionStart ?? -Infinity, end);
      if (!launchFrame) withoutFrame += 1;
      return;
    }
    const samples = ttffByCause[a.cause];
    const previousStart = /** @type {ItemActiveEvent} */ (actives[k - 1]).t_ms;
    if (frameBetween(a.index, previousStart, a.t_ms)) {
      // Première image déjà rendue pendant le préchargement : visible dès l'activation.
      if (samples) {
        samples.push(0);
        preloadedByCause[a.cause] = (preloadedByCause[a.cause] ?? 0) + 1;
      }
      return;
    }
    const frame = frameBetween(a.index, a.t_ms, end);
    if (!frame) withoutFrame += 1;
    else if (samples) samples.push(frame.t_ms - a.t_ms);
  });
  const lf = launchFrame;

  // --- Lecture simultanée (tout le run) et pause de la vidéo précédente (swipes).
  /** @type {MetricValue} */
  let maxConcurrent = "missing";
  /** @type {MetricValue} */
  let overlapMs = "missing";
  /** @type {MetricValue} */
  let previousPauseMax = "missing";
  if (playingEvents.length > 0) {
    /** @type {Set<number>} */
    const playingNow = new Set();
    let max = 0;
    let overlap = 0;
    let prevT = /** @type {PlayingEvent} */ (playingEvents[0]).t_ms;
    for (const p of playingEvents) {
      if (playingNow.size >= 2) overlap += p.t_ms - prevT;
      if (p.playing) playingNow.add(p.index);
      else playingNow.delete(p.index);
      max = Math.max(max, playingNow.size);
      prevT = p.t_ms;
    }
    if (playingNow.size >= 2 && lastT !== null) overlap += lastT - prevT;
    maxConcurrent = max;
    overlapMs = round(overlap);

    /** @type {number[]} */
    const delays = [];
    let unknown = false;
    actives.forEach((current, k) => {
      const previous = actives[k - 1];
      if (
        current.cause !== "swipe" ||
        !inWindow(windows.swipe, current.t_ms) ||
        !previous ||
        previous.index === current.index
      ) {
        return;
      }
      const before = playingEvents.filter(
        (p) => p.index === previous.index && p.t_ms <= current.t_ms,
      );
      // Précédente jamais lancée : aucun délai mesurable (et non 0 par défaut).
      if (before.length === 0) return;
      if (!before.at(-1)?.playing) {
        delays.push(0);
        return;
      }
      const pause = playingEvents.find(
        (p) => p.index === previous.index && !p.playing && p.t_ms >= current.t_ms,
      );
      if (pause) delays.push(pause.t_ms - current.t_ms);
      // Jamais mise en pause : la borne inférieure (fin du run) n'est retenue que si elle suffit à conclure.
      else if (lastT !== null && lastT - current.t_ms > 150) delays.push(lastT - current.t_ms);
      else unknown = true;
    });
    previousPauseMax = unknown
      ? "incomplete-data"
      : delays.length > 0
        ? round(Math.max(...delays))
        : "missing";
  }

  // --- Stalls et fil JavaScript par phase.
  /**
   * @param {PhaseName} phase
   * @returns {Record<string, MetricValue>}
   */
  const phaseMetrics = (phase) => {
    const w = windows[phase];
    if (w === null) {
      return Object.fromEntries(
        [
          "duration_ms",
          ...(phase === "swipe"
            ? ["js_fps_samples", "js_fps_median", "js_fps_p10", "js_max_freeze_ms"]
            : []),
          "stall_count",
          "short_stalls_ignored",
          "unterminated_stalls",
          "stall_total_ms",
          "stalled_share",
          "stalls_per_minute",
          "max_stall_ms",
        ].map((k) => [k, /** @type {MetricValue} */ ("missing")]),
      );
    }
    const duration = w.end - w.start;
    const inPhaseAll = stalls.filter((s) => inWindow(w, s.start));
    // Durée minimale (0 par défaut : aucun stall exclu) ; un stall non terminé compte toujours.
    const inPhase = inPhaseAll.filter((s) => s.end === null || s.end - s.start >= minStallMs);
    const open = inPhase.filter((s) => s.end === null).length;
    const closed = inPhase.map((s) => (s.end === null ? 0 : s.end - s.start));
    const total = closed.reduce((sum, d) => sum + d, 0);
    const fps = fpsSamples.filter((s) => inWindow(w, s.t));
    // Fil JavaScript : phase swipe uniquement (échantillons hors phase signalés plus haut).
    /** @type {Record<string, MetricValue>} */
    const js =
      phase === "swipe"
        ? {
            js_fps_samples: gated("js_fps", () => fps.length),
            js_fps_median: gated("js_fps", () => median(fps.map((s) => s.fps))),
            js_fps_p10: gated("js_fps", () => p10(fps.map((s) => s.fps))),
            js_max_freeze_ms: gated("js_fps", () =>
              fps.length > 0 ? round(Math.max(...fps.map((s) => s.gap))) : "missing",
            ),
          }
        : {};
    return {
      duration_ms: round(duration),
      ...js,
      stall_count: gated("stall", () => inPhase.length),
      short_stalls_ignored: gated("stall", () => inPhaseAll.length - inPhase.length),
      unterminated_stalls: gated("stall", () => open),
      stall_total_ms: gated("stall", () => (open > 0 ? "incomplete-data" : round(total))),
      stalled_share: gated("stall", () =>
        open > 0 ? "incomplete-data" : duration > 0 ? round(total / duration) : "insufficient-data",
      ),
      stalls_per_minute: gated("stall", () =>
        duration >= MIN_WINDOW_MS_PER_MINUTE
          ? round(inPhase.length / (duration / 60_000))
          : "insufficient-data",
      ),
      max_stall_ms: gated("stall", () =>
        open > 0 ? "incomplete-data" : round(Math.max(0, ...closed)),
      ),
    };
  };

  // --- Données Android.
  /** @param {string} point */
  const memoryAt = (point) =>
    adb?.meminfo.find((m) => m.point === point && m.total_pss_kb !== null)?.total_pss_kb ?? null;
  /** @param {number | null} kb @returns {MetricValue} */
  const mib = (kb) => (kb === null ? "missing" : round(kb / 1024));
  const memBase = memoryAt(MEMORY_POINT_BASE);
  const memEnd = memoryAt(MEMORY_POINT_END);
  const gfx = adb?.gfxinfo ?? null;
  /** @param {number | null | undefined} v @returns {MetricValue} */
  const fromAdb = (v) => (v === null || v === undefined ? "missing" : round(v));
  /** @param {number | null | undefined} janky @returns {MetricValue} */
  const jankyShare = (janky) => {
    if (!gfx || gfx.total_frames === null || janky === null || janky === undefined)
      return "missing";
    return gfx.total_frames === 0 ? "insufficient-data" : round(janky / gfx.total_frames);
  };
  const process = adb?.process ?? null;
  const pidSamples = [...(process?.pid_samples ?? [])].sort(
    (a, b) => pointRank(a.point) - pointRank(b.point) || compareText(a.point, b.point),
  );
  /** @returns {MetricValue} */
  const processDeaths = () => {
    if (pidSamples.length === 0) return "missing";
    if (pidSamples[0]?.pid === null) {
      validity.push("processus absent au premier point de collecte");
      return "incomplete-data";
    }
    let deaths = 0;
    for (let i = 1; i < pidSamples.length; i += 1) {
      const before = pidSamples[i - 1]?.pid ?? null;
      if (before !== null && pidSamples[i]?.pid !== before) deaths += 1;
    }
    return deaths;
  };
  /** @param {number | null | undefined} v @returns {MetricValue} */
  const orMissing = (v) => (v === null || v === undefined ? "missing" : v);

  // --- Octets servis (horloge du serveur uniquement).
  /** @type {Record<string, number>} */
  const byRendition = {};
  /** @returns {Record<string, MetricValue>} */
  const serverMetrics = () => {
    const keys = [
      "http_requests",
      "hls_body_bytes",
      "http_header_bytes",
      "incomplete_responses",
      "server_span_ms",
      "data_mb_per_min",
    ];
    if (!cap("server_bytes")) {
      return Object.fromEntries(
        keys.map((k) => [k, /** @type {MetricValue} */ ("not-instrumented")]),
      );
    }
    if (server === null || server.length === 0) {
      return Object.fromEntries(keys.map((k) => [k, /** @type {MetricValue} */ ("missing")]));
    }
    let body = 0;
    let headers = 0;
    for (const r of server) {
      body += r.body_bytes;
      headers += r.header_bytes;
      const key = r.rendition ?? "master";
      byRendition[key] = (byRendition[key] ?? 0) + r.body_bytes;
    }
    const profiles = [...new Set(server.map((r) => r.profile))].sort(compareText);
    if (profiles.some((p) => p !== header.network_profile.name)) {
      validity.push(
        `serveur : profil(s) ${profiles.join(", ")} ≠ profil déclaré ${header.network_profile.name}`,
      );
    }
    const span =
      Math.max(...server.map((r) => r.t_end_wall_ms)) -
      Math.min(...server.map((r) => r.t_start_wall_ms));
    return {
      http_requests: server.length,
      hls_body_bytes: body,
      http_header_bytes: headers,
      incomplete_responses: server.filter((r) => !r.completed).length,
      server_span_ms: round(span),
      data_mb_per_min:
        span >= MIN_WINDOW_MS_PER_MINUTE
          ? round(body / 1e6 / (span / 60_000))
          : "insufficient-data",
    };
  };

  const swipes = actives.filter(
    (a) => a.cause === "swipe" && inWindow(windows.swipe, a.t_ms),
  ).length;
  if (windows.swipe && swipes !== header.scenario.swipes) {
    validity.push(
      `swipes mesurés en phase swipe (${swipes}) ≠ scénario (${header.scenario.swipes})`,
    );
  }
  const cp = windows.continuous_playback;
  if (cp && cp.end - cp.start < header.scenario.continuous_s * 1000) {
    validity.push(
      `phase continuous_playback plus courte que le scénario (${round(cp.end - cp.start)} ms)`,
    );
  }

  /** @type {ScopedMetrics} */
  const metrics = {
    run: {
      first_launch_ms: gated("first_frame", () =>
        lf && sessionStart !== null ? round(lf.t_ms - sessionStart) : "missing",
      ),
      first_launch_video_height: gated("first_frame", () => lf?.video_height ?? "missing"),
      activations: actives.length,
      items_without_first_frame: gated("first_frame", () =>
        actives.length > 0 ? withoutFrame : "missing",
      ),
      max_concurrent_playing: gated("playback_state", () => maxConcurrent),
      playing_overlap_ms: gated("playback_state", () => overlapMs),
      stalls_outside_phases: gated(
        "stall",
        () =>
          stalls.filter(
            (s) =>
              !inWindow(windows.swipe, s.start) && !inWindow(windows.continuous_playback, s.start),
          ).length,
      ),
      errors: counts.error,
      fatal_errors: counts.fatal,
      process_deaths: gated("process_liveness", () => (process ? processDeaths() : "missing")),
      crashes: gated("process_liveness", () =>
        process?.crashes ? process.crashes.java + process.crashes.native : "missing",
      ),
      anrs: gated("process_liveness", () => orMissing(process?.anrs)),
      lmk_kills: gated("process_liveness", () => orMissing(process?.lmk_kills)),
      process_died_log: gated("process_liveness", () => orMissing(process?.died_log)),
      ...serverMetrics(),
    },
    swipe: {
      ...phaseMetrics("swipe"),
      swipes: windows.swipe ? swipes : "missing",
      ttff_samples: gated("first_frame", () => (ttffByCause["swipe"] ?? []).length),
      ttff_preloaded: gated("first_frame", () => preloadedByCause["swipe"] ?? 0),
      ttff_median_ms: gated("first_frame", () => median(ttffByCause["swipe"] ?? [])),
      ttff_p90_ms: gated("first_frame", () => p90(ttffByCause["swipe"] ?? [])),
      ttff_max_ms: gated("first_frame", () => {
        const v = ttffByCause["swipe"] ?? [];
        return v.length > 0 ? round(Math.max(...v)) : "missing";
      }),
      previous_pause_max_ms: gated("playback_state", () => previousPauseMax),
      ui_total_frames: gated("gfxinfo", () => fromAdb(gfx?.total_frames)),
      ui_janky_share: gated("gfxinfo", () => jankyShare(gfx?.janky_frames)),
      ui_janky_share_legacy: gated("gfxinfo", () => jankyShare(gfx?.janky_frames_legacy)),
      ui_frame_time_p50_ms: gated("gfxinfo", () => fromAdb(gfx?.frame_time_p50_ms)),
      ui_frame_time_p90_ms: gated("gfxinfo", () => fromAdb(gfx?.frame_time_p90_ms)),
      memory_swipe_20_mib: gated("memory", () => mib(memBase)),
      memory_swipe_100_mib: gated("memory", () => mib(memEnd)),
      memory_growth_20_100: gated("memory", () =>
        memBase === null || memEnd === null
          ? "missing"
          : memBase === 0
            ? "insufficient-data"
            : round((memEnd - memBase) / memBase),
      ),
    },
    continuous_playback: {
      ...phaseMetrics("continuous_playback"),
      auto_advances: cp
        ? actives.filter((a) => a.cause === "auto_advance" && inWindow(cp, a.t_ms)).length
        : "missing",
      ttff_samples: gated("first_frame", () => (ttffByCause["auto_advance"] ?? []).length),
      ttff_median_ms: gated("first_frame", () => median(ttffByCause["auto_advance"] ?? [])),
      ttff_p90_ms: gated("first_frame", () => p90(ttffByCause["auto_advance"] ?? [])),
      memory_end_mib: gated("memory", () => mib(memoryAt(CONTINUOUS_END_POINT))),
    },
  };

  return {
    metrics,
    validity,
    phases: Object.fromEntries(
      PHASES.map((p) => {
        const w = windows[p];
        return [
          p,
          w ? { start_ms: w.start, end_ms: w.end, duration_ms: round(w.end - w.start) } : "missing",
        ];
      }),
    ),
    memory_snapshots:
      cap("memory") && adb
        ? [...adb.meminfo]
            .sort(
              (a, b) => pointRank(a.point) - pointRank(b.point) || compareText(a.point, b.point),
            )
            .map((m) => ({ point: m.point, phase: m.phase, total_pss_mib: mib(m.total_pss_kb) }))
        : cap("memory")
          ? "missing"
          : "not-instrumented",
    pid_samples: cap("process_liveness") ? (process ? pidSamples : "missing") : "not-instrumented",
    server_bytes_by_rendition: cap("server_bytes")
      ? server
        ? Object.fromEntries(Object.entries(byRendition).sort((a, b) => compareText(a[0], b[0])))
        : "missing"
      : "not-instrumented",
  };
}

/**
 * Rang d'un point de collecte : swipe-NNN → NNN ; continuous-end → après tous les swipes.
 * @param {string} point
 */
export function pointRank(point) {
  const m = /^swipe-(\d+)$/.exec(point);
  return m ? Number(m[1]) : point === CONTINUOUS_END_POINT ? Number.MAX_SAFE_INTEGER : Infinity;
}

// ---------------------------------------------------------------------------------------------------------
// Seuils et verdicts

/** @type {Record<string, CriterionStatus>} */
const STATUS_OF_VALUE = {
  missing: "MISSING",
  "insufficient-data": "INSUFFICIENT-DATA",
  "not-instrumented": "NOT-INSTRUMENTED",
  "incomplete-data": "INCOMPLETE-DATA",
};

/**
 * @param {Criterion} criterion
 * @param {NetworkProfileName} profile
 * @param {ScopedMetrics} metrics
 * @returns {CriterionResult}
 */
export function evaluateCriterion(criterion, profile, metrics) {
  const limit = criterion.limit[profile];
  const value = metrics[criterion.scope][criterion.metric] ?? "missing";
  const base = {
    id: criterion.id,
    scope: criterion.scope,
    metric: criterion.metric,
    op: criterion.op,
    limit,
    value,
  };
  if (limit === null) return { ...base, status: "NOT-APPLICABLE" };
  if (typeof value !== "number") return { ...base, status: STATUS_OF_VALUE[value] ?? "MISSING" };
  const ok =
    criterion.op === "<="
      ? value <= limit
      : criterion.op === ">="
        ? value >= limit
        : value === limit;
  return { ...base, status: ok ? "PASS" : "FAIL" };
}

/**
 * Problèmes d'en-tête qui empêchent un run de servir de référence (sans invalider ses mesures).
 * @param {RunHeader} header
 * @returns {string[]}
 */
export function headerValidityIssues(header) {
  const issues = [];
  if (header.build.js_dev) issues.push("mode développement JavaScript actif (js_dev = true)");
  if (header.build.type === "debug") issues.push("build debug");
  if (header.device.platform === "android" && header.build.type !== "release") {
    issues.push(`Android : build release exigé (build ${header.build.type})`);
  }
  const n = header.network_profile;
  if (n.name === "mobile-avg" && (n.measured_down_kbps === null || n.measured_rtt_ms === null)) {
    issues.push("profil mobile-avg : débit et latence réels non mesurés avant le run");
  }
  return issues;
}

/**
 * Analyse d'un run à partir de son texte JSONL et de ses données adb et serveur (facultatives).
 * @param {RunInput} input
 */
export function analyzeRun(input) {
  const { header, events, issues } = parseRunText(input.text);
  const adbIssues = input.adb ? validateAdb(input.adb.data) : [];
  const adb =
    input.adb && adbIssues.length === 0 ? /** @type {AdbRunData} */ (input.adb.data) : null;
  const inputIssues = [
    ...issues,
    ...adbIssues.map((reason) => ({ line: 0, reason: `${input.adb?.file ?? "adb"} : ${reason}` })),
  ];
  const files = {
    events: input.file,
    adb: input.adb?.file ?? null,
    server: input.server?.file ?? null,
  };
  if (header === null) {
    return {
      run_id: null,
      git_sha: null,
      files,
      warmup: false,
      verdict: /** @type {const} */ ("INVALID"),
      input_issues: inputIssues,
    };
  }
  /** @type {ServerRequestRecord[] | null} */
  let server = null;
  if (input.server) {
    const parsed = parseServerText(input.server.text, header.run_id);
    inputIssues.push(
      ...parsed.issues.map((reason) => ({ line: 0, reason: `${input.server?.file} : ${reason}` })),
    );
    if (parsed.header) server = parsed.records;
  }
  const computed = computeMetrics(header, events, adb, server);
  const profile = header.network_profile.name;
  const criteria = CRITERIA.map((c) => evaluateCriterion(c, profile, computed.metrics));
  const validity = [...headerValidityIssues(header), ...computed.validity];
  const statuses = criteria.map((c) => c.status);
  const verdict = statuses.includes("FAIL")
    ? "FAIL"
    : statuses.some((s) => s !== "PASS" && s !== "NOT-APPLICABLE") ||
        inputIssues.length > 0 ||
        validity.length > 0
      ? "INCOMPLETE"
      : "PASS";
  return {
    run_id: header.run_id,
    git_sha: header.git_sha,
    files,
    warmup: header.scenario.warmup,
    versions: {
      expo_sdk: header.expo_sdk,
      react_native: header.react_native,
      expo_video: header.expo_video,
    },
    device: header.device,
    network_profile: header.network_profile,
    build: header.build,
    scenario: header.scenario,
    instrumentation: header.instrumentation,
    phases: computed.phases,
    input_issues: inputIssues,
    validity_issues: validity,
    metrics: computed.metrics,
    memory_snapshots: computed.memory_snapshots,
    pid_samples: computed.pid_samples,
    server_bytes_by_rendition: computed.server_bytes_by_rendition,
    criteria,
    manual_checks: MANUAL_CHECKS.map((m) => ({ ...m, status: "NOT-AUTOMATED" })),
    verdict: /** @type {"PASS" | "FAIL" | "INCOMPLETE"} */ (verdict),
  };
}

/**
 * Comparaison par unités de code (indépendante de la locale et de la version d'ICU).
 * @param {string} a
 * @param {string} b
 */
function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Analyse un ensemble de runs et produit l'objet results.json (déterministe).
 * - run_id en double : erreur explicite (aucune analyse partielle) ;
 * - regroupement par SHA Git : les runs de SHA différents ne sont jamais agrégés ;
 * - par SHA, verdict sur Android uniquement (iPhone indicatif) : FAIL si un run échoue ; PASS si, pour chaque
 *   appareil et chaque profil, au moins REQUIRED_RUNS_PER_PROFILE runs retenus passent avec des versions
 *   identiques ; sinon INCOMPLETE.
 * @param {readonly RunInput[]} inputs
 */
export function analyzeRuns(inputs) {
  const analyzed = inputs.map(analyzeRun);
  /** @type {Map<string, string[]>} */
  const byRunId = new Map();
  for (const r of analyzed) {
    if (r.run_id === null) continue;
    byRunId.set(r.run_id, [...(byRunId.get(r.run_id) ?? []), r.files.events]);
  }
  const duplicates = [...byRunId.entries()]
    .filter(([, files]) => files.length > 1)
    .sort((a, b) => compareText(a[0], b[0]));
  if (duplicates.length > 0) {
    throw new Error(
      `run_id dupliqué : ${duplicates.map(([id, files]) => `${id} (${[...files].sort().join(", ")})`).join(" ; ")}`,
    );
  }
  analyzed.sort(
    (a, b) =>
      compareText(a.run_id ?? "", b.run_id ?? "") || compareText(a.files.events, b.files.events),
  );
  const runs = analyzed.filter((r) => !r.warmup);
  const valid = runs.flatMap((r) => (r.verdict === "INVALID" ? [] : [r]));

  const groups = [...new Set(valid.map((r) => r.git_sha))].sort(compareText).map((sha) => {
    const members = valid.filter((r) => r.git_sha === sha);
    const reasons = [];
    const versionKeys = [...new Set(members.map((r) => JSON.stringify(r.versions)))];
    if (versionKeys.length > 1)
      reasons.push("versions Expo / React Native / expo-video différentes");
    /** @type {Map<string, Map<string, typeof members>>} */
    const byDevice = new Map();
    for (const r of members) {
      if (r.device.platform !== "android") continue;
      const profiles = byDevice.get(r.device.model) ?? new Map();
      profiles.set(r.network_profile.name, [...(profiles.get(r.network_profile.name) ?? []), r]);
      byDevice.set(r.device.model, profiles);
    }
    let anyFail = false;
    let complete = versionKeys.length === 1 && byDevice.size > 0;
    if (byDevice.size === 0) reasons.push("aucun run Android retenu");
    for (const model of [...byDevice.keys()].sort(compareText)) {
      const profiles = /** @type {Map<string, typeof members>} */ (byDevice.get(model));
      for (const profile of NETWORK_PROFILES) {
        const list = profiles.get(profile) ?? [];
        for (const run of list) {
          if (run.verdict === "FAIL") {
            anyFail = true;
            const failed = run.criteria.filter((c) => c.status === "FAIL").map((c) => c.id);
            reasons.push(`${model} / ${profile} / ${run.run_id} : échec ${failed.join(", ")}`);
          } else if (run.verdict !== "PASS") {
            complete = false;
            reasons.push(`${model} / ${profile} / ${run.run_id} : run incomplet`);
          }
        }
        if (list.length < REQUIRED_RUNS_PER_PROFILE) {
          complete = false;
          reasons.push(
            `${model} / ${profile} : ${list.length} run(s) retenu(s), ${REQUIRED_RUNS_PER_PROFILE} exigés`,
          );
        }
      }
    }
    return {
      git_sha: sha,
      basis: "android",
      verdict: anyFail ? "FAIL" : complete ? "PASS" : "INCOMPLETE",
      reasons,
      runs: members.map((r) => ({
        run_id: r.run_id,
        platform: r.device.platform,
        model: r.device.model,
        network_profile: r.network_profile.name,
        verdict: r.verdict,
      })),
    };
  });

  return {
    schema: RESULTS_SCHEMA_ID,
    thresholds: {
      status: THRESHOLDS_STATUS,
      min_stall_duration_ms: MIN_STALL_DURATION_MS,
      criteria: CRITERIA,
      manual_checks: MANUAL_CHECKS,
    },
    runs,
    excluded_warmup: analyzed
      .filter((r) => r.warmup)
      .map((r) => r.run_id ?? r.files.events)
      .sort(compareText),
    invalid_runs: runs.filter((r) => r.verdict === "INVALID").map((r) => r.files.events),
    groups,
    note:
      "Verdicts automatiques sur les critères mesurables, par SHA Git (jamais d'agrégation entre SHA). " +
      "La décision GO/NO-GO (docs/poc/feed-perf.md §7) intègre les vérifications manuelles et l'itération " +
      "d'optimisation.",
  };
}
