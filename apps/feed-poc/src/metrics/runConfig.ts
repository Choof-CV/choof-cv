// Identification d'un run (contrat V1). Logique pure, sans React Native : testée par node:test.
//
// Un run reçoit tout par UNE URL de lancement, construite par tools/scenario-android.sh et ouverte avec
// `adb shell am start -a android.intent.action.VIEW -d <url>` :
//   choofcvfeedpoc://run?run_id=…&git_sha=…&build=release&warmup=0&swipes=100&interval_ms=3000
//     &continuous_s=600&profile=wifi&measured_down_kbps=&measured_rtt_ms=&model=…&os_version=…&ram_gb=…
//     &refresh_hz=…&external=process_liveness,memory,gfxinfo,server_bytes
// Le même run_id sert à l'application (en-tête, URL /r/<run_id>/, export), au serveur HLS (journal d'octets)
// et aux collectes adb (runs/<run_id>/). Le SHA Git est intégré au bundle au moment du build ; celui de l'URL
// doit lui être identique, sinon le run est refusé (le code mesuré ne serait pas celui annoncé).
import type { CapabilityName, CapabilityState, NetworkProfileName, RunHeader } from "./types.ts";
import { CAPABILITIES, SCHEMA_ID } from "./types.ts";

export const RUN_URL_SCHEME = "choofcvfeedpoc";
export const RUN_URL_HOST = "run";

/** Capacités mesurées par l'application elle-même : toujours « enabled » en mode mesure. */
export const APP_CAPABILITIES = ["first_frame", "playback_state", "stall", "js_fps"] as const;
/** Capacités mesurées hors application : déclarées par le scénario (paramètre `external`). */
export const EXTERNAL_CAPABILITIES = [
  "process_liveness",
  "memory",
  "gfxinfo",
  "server_bytes",
] as const;
export type ExternalCapability = (typeof EXTERNAL_CAPABILITIES)[number];

/** Cibles des profils de tools/hls-server.mjs (vérifiées par les tests). */
export const PROFILE_TARGETS: Record<
  NetworkProfileName,
  { down_kbps: number | null; rtt_ms: number | null }
> = {
  wifi: { down_kbps: null, rtt_ms: null },
  "mobile-avg": { down_kbps: 1500, rtt_ms: 150 },
};

const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
const BUILD_TYPES = ["release", "expo-go-production", "debug"] as const;
const PARAMS = [
  "run_id",
  "git_sha",
  "build",
  "warmup",
  "swipes",
  "interval_ms",
  "continuous_s",
  "profile",
  "measured_down_kbps",
  "measured_rtt_ms",
  "model",
  "os_version",
  "ram_gb",
  "refresh_hz",
  "external",
] as const;

export interface RunConfig {
  runId: string;
  gitSha: string;
  build: RunHeader["build"]["type"];
  warmup: boolean;
  scenario: { swipes: number; interval_ms: number; continuous_s: number };
  network: {
    name: NetworkProfileName;
    measured_down_kbps: number | null;
    measured_rtt_ms: number | null;
  };
  device: { model: string; os_version: string; ram_gb: number; refresh_hz: number };
  external: readonly ExternalCapability[];
}

export type ParseResult = { ok: true; config: RunConfig } | { ok: false; errors: string[] };

/**
 * Paramètres d'une URL « scheme://host?a=b&… », décodés, et noms répétés ; null si le schéma ou l'hôte ne
 * correspondent pas.
 */
function queryOf(url: string): { params: Map<string, string>; repeated: Set<string> } | null {
  const prefix = `${RUN_URL_SCHEME}://${RUN_URL_HOST}`;
  if (!url.startsWith(prefix)) return null;
  const rest = url.slice(prefix.length).replace(/^\//, "");
  if (rest !== "" && !rest.startsWith("?")) return null;
  const params = new Map<string, string>();
  const repeated = new Set<string>();
  for (const pair of rest.slice(1).split("&")) {
    if (pair === "") continue;
    const eq = pair.indexOf("=");
    const key = decodeURIComponent(eq === -1 ? pair : pair.slice(0, eq));
    const value = decodeURIComponent((eq === -1 ? "" : pair.slice(eq + 1)).replace(/\+/g, " "));
    if (params.has(key)) repeated.add(key);
    params.set(key, value);
  }
  return { params, repeated };
}

/**
 * Lit et valide l'URL de lancement d'un run. Toute anomalie est refusée (paramètre inconnu, répété, absent ou
 * invalide) : aucune valeur par défaut n'est inventée.
 */
export function parseRunUrl(url: string): ParseResult {
  const parsed = queryOf(url);
  if (parsed === null) {
    return { ok: false, errors: [`URL de run attendue : ${RUN_URL_SCHEME}://${RUN_URL_HOST}?…`] };
  }
  const q = parsed.params;
  const errors: string[] = [];
  for (const key of q.keys()) {
    if (!(PARAMS as readonly string[]).includes(key)) errors.push(`paramètre inconnu : ${key}`);
  }
  for (const key of parsed.repeated) errors.push(`paramètre répété : ${key}`);
  const text = (key: (typeof PARAMS)[number]) => {
    const v = q.get(key);
    if (v === undefined || v.trim() === "") errors.push(`paramètre absent : ${key}`);
    return v?.trim() ?? "";
  };
  const int = (key: (typeof PARAMS)[number], min: number) => {
    const v = text(key);
    if (v !== "" && (!/^\d+$/.test(v) || Number(v) < min))
      errors.push(`${key} : entier ≥ ${min} attendu`);
    return Number(v);
  };
  const positive = (key: (typeof PARAMS)[number]) => {
    const v = text(key);
    if (v !== "" && !(Number.isFinite(Number(v)) && Number(v) > 0))
      errors.push(`${key} : nombre > 0 attendu`);
    return Number(v);
  };
  const measured = (key: (typeof PARAMS)[number]) => {
    const v = q.get(key)?.trim();
    if (v === undefined) {
      errors.push(`paramètre absent : ${key} (vide si non mesuré)`);
      return null;
    }
    if (v === "") return null;
    if (!(Number.isFinite(Number(v)) && Number(v) >= 0)) errors.push(`${key} : nombre ≥ 0 attendu`);
    return Number(v);
  };

  const runId = text("run_id");
  if (runId !== "" && (!RUN_ID_PATTERN.test(runId) || WINDOWS_RESERVED.test(runId))) {
    errors.push("run_id invalide");
  }
  const gitSha = text("git_sha");
  if (gitSha !== "" && !/^[0-9a-f]{7,40}$/.test(gitSha)) errors.push("git_sha invalide");
  const build = text("build");
  if (build !== "" && !(BUILD_TYPES as readonly string[]).includes(build))
    errors.push("build invalide");
  const warmup = text("warmup");
  if (warmup !== "" && warmup !== "0" && warmup !== "1") errors.push("warmup : 0 ou 1 attendu");
  const profile = text("profile");
  if (profile !== "" && !(profile in PROFILE_TARGETS))
    errors.push("profile : wifi ou mobile-avg attendu");
  const external = (q.get("external") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  if (!q.has("external"))
    errors.push("paramètre absent : external (vide si aucune capacité externe)");
  for (const e of external) {
    if (!(EXTERNAL_CAPABILITIES as readonly string[]).includes(e))
      errors.push(`external : capacité inconnue ${e}`);
  }
  const config: RunConfig = {
    runId,
    gitSha,
    build: build as RunConfig["build"],
    warmup: warmup === "1",
    scenario: {
      swipes: int("swipes", 1),
      interval_ms: int("interval_ms", 1),
      continuous_s: int("continuous_s", 1),
    },
    network: {
      name: profile as NetworkProfileName,
      measured_down_kbps: measured("measured_down_kbps"),
      measured_rtt_ms: measured("measured_rtt_ms"),
    },
    device: {
      model: text("model"),
      os_version: text("os_version"),
      ram_gb: positive("ram_gb"),
      refresh_hz: positive("refresh_hz"),
    },
    external: [...new Set(external)] as ExternalCapability[],
  };
  return errors.length > 0 ? { ok: false, errors: [...new Set(errors)] } : { ok: true, config };
}

/** Informations figées au build : SHA intégré au bundle et versions exactes installées. */
export interface BuildInfo {
  platform: RunHeader["device"]["platform"];
  gitSha: string | null;
  jsDev: boolean;
  versions: { expo_sdk: string; react_native: string; expo_video: string };
}

/**
 * En-tête V1 du run. Refuse un run dont le SHA annoncé diffère du SHA intégré au build (ou si le build n'en
 * contient pas) : le run ne serait pas attribuable au code réellement mesuré.
 */
export function buildRunHeader(config: RunConfig, build: BuildInfo): RunHeader {
  if (build.gitSha === null || build.gitSha === "") {
    throw new Error("SHA Git absent du build (EXPO_PUBLIC_FEED_POC_GIT_SHA)");
  }
  if (!build.gitSha.startsWith(config.gitSha) && !config.gitSha.startsWith(build.gitSha)) {
    throw new Error(`SHA du run (${config.gitSha}) différent du SHA du build (${build.gitSha})`);
  }
  const target = PROFILE_TARGETS[config.network.name];
  const instrumentation = Object.fromEntries(
    CAPABILITIES.map((c): [CapabilityName, CapabilityState] => [
      c,
      (APP_CAPABILITIES as readonly string[]).includes(c) ||
      (config.external as readonly string[]).includes(c)
        ? "enabled"
        : "missing",
    ]),
  ) as Record<CapabilityName, CapabilityState>;
  return {
    schema: SCHEMA_ID,
    run_id: config.runId,
    git_sha: build.gitSha,
    expo_sdk: build.versions.expo_sdk,
    react_native: build.versions.react_native,
    expo_video: build.versions.expo_video,
    device: { platform: build.platform, ...config.device },
    build: { type: config.build, js_dev: build.jsDev },
    network_profile: {
      name: config.network.name,
      down_kbps: target.down_kbps,
      rtt_ms: target.rtt_ms,
      measured_down_kbps: config.network.measured_down_kbps,
      measured_rtt_ms: config.network.measured_rtt_ms,
    },
    scenario: { ...config.scenario, warmup: config.warmup },
    instrumentation,
  };
}

/** Versions exactes installées (apps/feed-poc/package.json ; égalité vérifiée par les tests). */
export const BUILD_VERSIONS = {
  expo_sdk: "57.0.25",
  react_native: "0.86.3",
  expo_video: "57.0.5",
} as const;

export type Launch =
  { kind: "free" } | { kind: "run"; header: RunHeader } | { kind: "error"; errors: string[] };

/**
 * Mode de l'application selon l'URL de lancement : aucune URL → mode libre (aucune mesure) ; URL de run valide
 * et cohérente avec le build → run mesuré ; sinon erreur affichée (aucune mesure produite).
 */
export function resolveLaunch(url: string | null, build: BuildInfo): Launch {
  if (url === null || url === "") return { kind: "free" };
  const parsed = parseRunUrl(url);
  if (!parsed.ok) return { kind: "error", errors: parsed.errors };
  try {
    return { kind: "run", header: buildRunHeader(parsed.config, build) };
  } catch (error) {
    return { kind: "error", errors: [error instanceof Error ? error.message : String(error)] };
  }
}

/** Nombre d'éléments du feed pour un scénario : lancement + swipes + avances automatiques, avec marge. */
export function itemCountFor(
  scenario: { swipes: number; continuous_s: number },
  clipDurationS: number,
): number {
  return 1 + scenario.swipes + Math.ceil(scenario.continuous_s / clipDurationS) + 10;
}
