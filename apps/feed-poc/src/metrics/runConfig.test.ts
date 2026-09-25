// Tests de l'identification d'un run (node:test, TypeScript exécuté par Node 24 sans outil supplémentaire).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PROFILES } from "../../tools/hls-server.mjs";
import { validateHeader } from "../../tools/lib/analysis.mjs";
import {
  BUILD_VERSIONS,
  buildRunHeader,
  itemCountFor,
  parseRunUrl,
  PROFILE_TARGETS,
  resolveLaunch,
  RUN_URL_HOST,
  RUN_URL_SCHEME,
  type BuildInfo,
} from "./runConfig.ts";

const PARAMS: Record<string, string> = {
  run_id: "a12-wifi-01",
  git_sha: "17a9098",
  build: "release",
  warmup: "0",
  swipes: "100",
  interval_ms: "3000",
  continuous_s: "600",
  profile: "wifi",
  measured_down_kbps: "",
  measured_rtt_ms: "",
  model: "Galaxy A12",
  os_version: "12",
  ram_gb: "3",
  refresh_hz: "60",
  external: "process_liveness,memory,gfxinfo,server_bytes",
};

function url(overrides: Record<string, string | null> = {}): string {
  const merged: Record<string, string | null> = { ...PARAMS, ...overrides };
  const query = Object.entries(merged)
    .filter((e): e is [string, string] => e[1] !== null)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  return `${RUN_URL_SCHEME}://${RUN_URL_HOST}?${query}`;
}

const BUILD: BuildInfo = {
  platform: "android",
  gitSha: "17a90980003131adb37a280b42895180b32a3b6e",
  jsDev: false,
  versions: BUILD_VERSIONS,
};

test("URL de run valide : configuration complète, espaces décodés", () => {
  const r = parseRunUrl(url());
  assert.ok(r.ok);
  assert.equal(r.config.runId, "a12-wifi-01");
  assert.equal(r.config.device.model, "Galaxy A12");
  assert.deepEqual(r.config.scenario, { swipes: 100, interval_ms: 3000, continuous_s: 600 });
  assert.equal(r.config.network.measured_down_kbps, null);
  assert.deepEqual(r.config.external, ["process_liveness", "memory", "gfxinfo", "server_bytes"]);
});

test("URL de run : toute anomalie est refusée, jamais complétée par défaut", () => {
  const cases: [Record<string, string | null>, RegExp][] = [
    [{ run_id: null }, /absent : run_id/],
    [{ run_id: "NUL" }, /run_id invalide/],
    [{ git_sha: "pas-un-sha" }, /git_sha invalide/],
    [{ build: "beta" }, /build invalide/],
    [{ warmup: "oui" }, /warmup/],
    [{ swipes: "0" }, /swipes : entier ≥ 1/],
    [{ profile: "5g" }, /profile/],
    [{ ram_gb: "-1" }, /ram_gb/],
    [{ measured_rtt_ms: null }, /absent : measured_rtt_ms/],
    [{ external: "process_liveness,gps" }, /capacité inconnue gps/],
    [{ external: null }, /absent : external/],
    [{ inconnu: "1" }, /paramètre inconnu : inconnu/],
  ];
  for (const [override, expected] of cases) {
    const r = parseRunUrl(url(override));
    assert.ok(!r.ok, JSON.stringify(override));
    assert.match(r.errors.join("\n"), expected);
  }
  const repeated = parseRunUrl(`${url()}&run_id=autre`);
  assert.ok(!repeated.ok);
  assert.match(repeated.errors.join("\n"), /répété : run_id/);
  assert.ok(!parseRunUrl("https://exemple.test/run?run_id=x").ok);
});

test("en-tête V1 : conforme au validateur de l'analyseur, capacités déclarées, SHA du build", () => {
  const r = parseRunUrl(url({ external: "memory,gfxinfo" }));
  assert.ok(r.ok);
  const header = buildRunHeader(r.config, BUILD);
  assert.deepEqual(validateHeader(header), []);
  assert.equal(header.git_sha, BUILD.gitSha);
  assert.deepEqual(header.instrumentation, {
    first_frame: "enabled",
    playback_state: "enabled",
    stall: "enabled",
    js_fps: "enabled",
    process_liveness: "missing",
    memory: "enabled",
    gfxinfo: "enabled",
    server_bytes: "missing",
  });
  assert.deepEqual(header.network_profile, {
    name: "wifi",
    down_kbps: null,
    rtt_ms: null,
    measured_down_kbps: null,
    measured_rtt_ms: null,
  });
});

test("SHA du run différent du build, ou build sans SHA : run refusé", () => {
  const r = parseRunUrl(url({ git_sha: "aaaaaaa" }));
  assert.ok(r.ok);
  assert.throws(() => buildRunHeader(r.config, BUILD), /différent du SHA du build/);
  const ok = parseRunUrl(url());
  assert.ok(ok.ok);
  assert.throws(() => buildRunHeader(ok.config, { ...BUILD, gitSha: null }), /SHA Git absent/);
});

test("mode de lancement : libre sans URL, run si valide, erreur sinon", () => {
  assert.deepEqual(resolveLaunch(null, BUILD), { kind: "free" });
  assert.equal(resolveLaunch(url(), BUILD).kind, "run");
  const bad = resolveLaunch(url({ swipes: "x" }), BUILD);
  assert.equal(bad.kind, "error");
});

test("versions intégrées = versions exactes de package.json ; cibles réseau = serveur HLS", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.deepEqual(BUILD_VERSIONS, {
    expo_sdk: pkg.dependencies.expo,
    react_native: pkg.dependencies["react-native"],
    expo_video: pkg.dependencies["expo-video"],
  });
  for (const name of ["wifi", "mobile-avg"] as const) {
    assert.deepEqual(PROFILE_TARGETS[name], {
      down_kbps: PROFILES[name]?.down_kbps,
      rtt_ms: PROFILES[name]?.rtt_ms,
    });
  }
});

test("taille du feed : lancement + swipes + avances automatiques + marge", () => {
  assert.equal(itemCountFor({ swipes: 100, continuous_s: 600 }, 15), 151);
});
