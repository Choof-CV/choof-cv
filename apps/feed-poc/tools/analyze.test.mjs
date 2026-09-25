// @ts-check
// Tests de l'analyseur, contrat de mesure V1 (données 100 % synthétiques, générées ci-dessous).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { analyzeFiles, collectRunFiles, formatResults } from "./analyze.mjs";
import {
  analyzeRun,
  analyzeRuns,
  CAPABILITIES,
  computeMetrics,
  isValidRunId,
  MIN_STALL_DURATION_MS,
  median,
  p90,
  parseRunText,
  quantile,
  round,
} from "./lib/analysis.mjs";

/** @typedef {import("../src/metrics/types.ts").FeedEvent} FeedEvent */
/** @typedef {import("../src/metrics/types.ts").AdbRunData} AdbRunData */
/** @typedef {import("../src/metrics/types.ts").CapabilityName} CapabilityName */

const SWIPE_START = 1000;
const INTERVAL = 3000;
const CONTINUOUS_MS = 60_000;

/**
 * @param {{ run_id?: string, git_sha?: string, profile?: "wifi" | "mobile-avg", swipes?: number,
 *   js_dev?: boolean, warmup?: boolean, platform?: "android" | "ios", model?: string,
 *   build?: "release" | "expo-go-production" | "debug", missing?: CapabilityName[] }} [o]
 */
function header(o = {}) {
  const mobile = o.profile === "mobile-avg";
  return {
    schema: "choofcv.poc.feed-perf/1",
    run_id: o.run_id ?? "run-a",
    git_sha: o.git_sha ?? "17a9098",
    expo_sdk: "57.0.25",
    react_native: "0.86.3",
    expo_video: "57.0.5",
    device: {
      platform: o.platform ?? "android",
      model: o.model ?? "Appareil synthétique",
      os_version: "12",
      ram_gb: 3,
      refresh_hz: 60,
    },
    build: { type: o.build ?? "release", js_dev: o.js_dev ?? false },
    network_profile: {
      name: o.profile ?? "wifi",
      down_kbps: mobile ? 1500 : null,
      rtt_ms: mobile ? 150 : null,
      measured_down_kbps: mobile ? 1480 : null,
      measured_rtt_ms: mobile ? 152 : null,
    },
    scenario: {
      swipes: o.swipes ?? 100,
      interval_ms: INTERVAL,
      continuous_s: CONTINUOUS_MS / 1000,
      warmup: o.warmup ?? false,
    },
    instrumentation: Object.fromEntries(
      CAPABILITIES.map((c) => [c, (o.missing ?? []).includes(c) ? "missing" : "enabled"]),
    ),
  };
}

/**
 * Run synthétique conforme au contrat V1 :
 * - lancement : session_start (0), élément initial (100), première image (900) ;
 * - phase swipe [1000, 1000 + (swipes + 1) × 3000) : un swipe toutes les 3 s ;
 * - phase continuous_playback (60 s) : auto_advance toutes les 15 s ;
 * - un échantillon js_fps par seconde.
 * @param {{ swipes?: number, ttff?: (k: number) => number | null, pauseDelay?: number,
 *   fps?: (t: number) => number, stalls?: { index: number, start: number, end: number | null }[],
 *   playing?: boolean, phases?: boolean, extra?: FeedEvent[], runEnd?: boolean }} [o]
 * @returns {FeedEvent[]}
 */
function events(o = {}) {
  const swipes = o.swipes ?? 100;
  const ttff = o.ttff ?? (() => 200);
  const pauseDelay = o.pauseDelay ?? 20;
  const withPlaying = o.playing ?? true;
  const withPhases = o.phases ?? true;
  /** @type {FeedEvent[]} */
  const list = [{ type: "session_start", t_ms: 0 }];
  /**
   * @param {number} index
   * @param {number} t
   * @param {"initial" | "swipe" | "auto_advance"} cause
   * @param {number | null} d
   */
  const activate = (index, t, cause, d) => {
    list.push({ type: "item_active", index, cause, t_ms: t });
    if (index > 0 && withPlaying) {
      list.push({ type: "playing", index: index - 1, playing: false, t_ms: t + pauseDelay });
    }
    if (d === null) return;
    list.push({ type: "first_frame", index, t_ms: t + d, video_height: 360 });
    if (withPlaying) {
      list.push({ type: "status", index, status: "readyToPlay", t_ms: t + d - 5 });
      list.push({ type: "playing", index, playing: true, t_ms: t + d + 1 });
    }
  };
  activate(0, 100, "initial", 800);
  const swipeEnd = SWIPE_START + (swipes + 1) * INTERVAL;
  const cpEnd = swipeEnd + CONTINUOUS_MS;
  if (withPhases) {
    list.push({ type: "phase_start", phase: "swipe", t_ms: SWIPE_START, wall_ms: 1 });
    list.push({ type: "phase_end", phase: "swipe", t_ms: swipeEnd, wall_ms: 2 });
    list.push({ type: "phase_start", phase: "continuous_playback", t_ms: swipeEnd, wall_ms: 2 });
    list.push({ type: "phase_end", phase: "continuous_playback", t_ms: cpEnd, wall_ms: 3 });
  }
  for (let k = 1; k <= swipes; k += 1) activate(k, SWIPE_START + k * INTERVAL, "swipe", ttff(k));
  let index = swipes;
  for (let t = swipeEnd + 15_000; t < cpEnd; t += 15_000) {
    index += 1;
    activate(index, t, "auto_advance", 100);
  }
  for (const s of o.stalls ?? []) {
    list.push({ type: "stall_start", index: s.index, t_ms: s.start });
    if (s.end !== null) list.push({ type: "stall_end", index: s.index, t_ms: s.end });
  }
  // js_fps : une fenêtre par seconde, pendant la phase swipe seulement (contrat V1).
  for (let t = SWIPE_START + 1000; t < swipeEnd; t += 1000) {
    list.push({
      type: "js_fps",
      fps: o.fps?.(t) ?? 58,
      max_frame_gap_ms: 40,
      window_ms: 1000,
      t_ms: t,
    });
  }
  list.push(...(o.extra ?? []));
  if (o.runEnd ?? true) list.push({ type: "run_end", t_ms: cpEnd, wall_ms: 4 });
  return list;
}

/** @param {Partial<AdbRunData>} [o] @returns {AdbRunData} */
function adb(o = {}) {
  /** @param {string} point @param {number} mib */
  const mem = (point, mib) => ({
    point,
    phase: /** @type {"swipe" | "continuous_playback"} */ (
      point === "continuous-end" ? "continuous_playback" : "swipe"
    ),
    swipe: point === "continuous-end" ? null : Number(point.slice(6)),
    total_pss_kb: mib * 1024,
  });
  return {
    schema: "choofcv.poc.feed-perf.adb/1",
    package: "cv.choof.feedpoc",
    gfxinfo: {
      total_frames: 10000,
      janky_frames: 400,
      janky_percent: 4,
      janky_frames_legacy: 600,
      janky_percent_legacy: 6,
      frame_time_p50_ms: 9,
      frame_time_p90_ms: 16,
      frame_time_p95_ms: 21,
      frame_time_p99_ms: 40,
    },
    meminfo: [
      mem("swipe-000", 180),
      mem("swipe-020", 200),
      mem("swipe-050", 210),
      mem("swipe-100", 220),
      mem("continuous-end", 230),
    ],
    process: {
      pid_samples: ["swipe-000", "swipe-020", "swipe-050", "swipe-100", "continuous-end"].map(
        (point) => ({ point, pid: 4321 }),
      ),
      crashes: { java: 0, native: 0 },
      anrs: 0,
      lmk_kills: 0,
      died_log: 0,
    },
    ...o,
  };
}

/**
 * Journal d'octets du serveur : 13 requêtes sur 120,5 s (1 playlist, 11 segments 360p, 1 segment 240p
 * interrompu).
 * @param {string} runId
 * @param {"wifi" | "mobile-avg"} [profile]
 */
function serverLog(runId, profile = "wifi") {
  const base = 1_700_000_000_000;
  const lines = [
    {
      schema: "choofcv.poc.feed-perf.server/1",
      run_id: runId,
      profile: { name: profile, down_kbps: null, rtt_ms: null },
    },
    ...Array.from({ length: 13 }, (_, i) => ({
      t_start_wall_ms: base + i * 10_000,
      t_end_wall_ms: base + i * 10_000 + 500,
      method: "GET",
      path:
        i === 0 ? "/clip-01/master.m3u8" : `/clip-01/${i === 12 ? "240p" : "360p"}/seg-0${i}.ts`,
      rendition: i === 0 ? null : i === 12 ? "240p" : "360p",
      status: 200,
      body_bytes: i === 0 ? 300 : i === 12 ? 500_000 : 1_000_000,
      header_bytes: 200,
      completed: i !== 12,
      profile,
    })),
  ];
  return lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
}

/**
 * @param {object} h
 * @param {readonly unknown[]} evts
 */
function jsonl(h, evts) {
  return [h, ...evts].map((x) => JSON.stringify(x)).join("\n") + "\n";
}

/**
 * @param {ReturnType<typeof header>} h
 * @param {FeedEvent[]} evts
 * @param {AdbRunData | null} [adbData]
 * @param {string | null} [server]
 */
function input(h, evts, adbData = adb(), server = serverLog(h.run_id, h.network_profile.name)) {
  return {
    file: `${h.run_id}.jsonl`,
    text: jsonl(h, evts),
    adb: adbData === null ? null : { file: `${h.run_id}.adb.json`, data: adbData },
    server: server === null ? null : { file: `${h.run_id}.server.jsonl`, text: server },
  };
}

/** @param {ReturnType<typeof input>} i */
function run(i) {
  const r = analyzeRun(i);
  assert.ok(r.verdict !== "INVALID", JSON.stringify(r.input_issues));
  return r;
}

/**
 * @param {ReturnType<typeof run>} r
 * @param {string} id
 */
const statusOf = (r, id) => r.criteria.find((c) => c.id === id)?.status;

// --- Statistiques

test("quantile type 7, médiane et p90 sur des valeurs connues", () => {
  const values = [10, 1, 9, 2, 8, 3, 7, 4, 6, 5];
  assert.equal(quantile(values, 0.5), 5.5);
  assert.equal(round(quantile(values, 0.9)), 9.1);
  assert.equal(median(values), 5.5);
  assert.equal(p90(values), 9.1);
  assert.equal(median([3, 1, 2]), 2);
});

test("médiane et p90 : jamais de valeur fabriquée sur échantillon vide ou trop petit", () => {
  assert.equal(median([]), "missing");
  assert.equal(p90([]), "missing");
  assert.equal(p90([1, 2, 3, 4, 5, 6, 7, 8, 9]), "insufficient-data");
  assert.throws(() => quantile([], 0.5));
  assert.ok(Object.is(round(-0.0000001), 0));
});

// --- Run conforme, phases, causes

test("run conforme : tous les critères automatiques PASS, verdict PASS", () => {
  const r = run(input(header(), events()));
  assert.deepEqual(r.validity_issues, []);
  assert.deepEqual(r.input_issues, []);
  const notPass = r.criteria.filter((c) => c.status !== "PASS").map((c) => `${c.id}:${c.status}`);
  assert.deepEqual(notPass, ["mobile_start_rendition:NOT-APPLICABLE"]);
  assert.equal(r.verdict, "PASS");
  assert.deepEqual(
    r.manual_checks.map((m) => m.status),
    ["NOT-AUTOMATED", "NOT-AUTOMATED"],
  );
});

test("phases : swipes comptés en phase swipe seulement, auto_advance à part", () => {
  const r = run(input(header(), events({ ttff: (k) => k * 10 })));
  assert.equal(r.metrics.swipe["swipes"], 100);
  assert.equal(r.metrics.swipe["duration_ms"], 303_000);
  assert.equal(r.metrics.swipe["ttff_samples"], 100);
  assert.equal(r.metrics.swipe["ttff_median_ms"], 505);
  assert.equal(r.metrics.swipe["ttff_p90_ms"], 901);
  assert.equal(r.metrics.continuous_playback["auto_advances"], 3);
  assert.equal(r.metrics.continuous_playback["ttff_samples"], 3);
  assert.equal(r.metrics.continuous_playback["ttff_median_ms"], 100);
  assert.equal(r.metrics.run["first_launch_ms"], 900);
  assert.equal(r.metrics.run["activations"], 104);
  assert.deepEqual(r.phases, {
    swipe: { start_ms: 1000, end_ms: 304_000, duration_ms: 303_000 },
    continuous_playback: { start_ms: 304_000, end_ms: 364_000, duration_ms: 60_000 },
  });
});

test("fil JavaScript : phase swipe uniquement, médiane et p10, échantillon hors phase signalé", () => {
  const r = run(input(header(), events({ fps: (t) => (t % 10_000 === 1000 ? 30 : 58) })));
  assert.equal(r.metrics.swipe["js_fps_median"], 58);
  assert.equal(r.metrics.swipe["js_fps_p10"], 58);
  assert.equal(r.metrics.swipe["js_fps_samples"], 302);
  assert.equal("js_fps_median" in r.metrics.continuous_playback, false);
  assert.equal(
    r.criteria.some((c) => c.id === "js_max_freeze_continuous"),
    false,
  );
  const slow = run(input(header(), events({ fps: () => 40 })));
  assert.equal(statusOf(slow, "js_fps_median"), "FAIL");
  const outside = /** @type {FeedEvent[]} */ ([
    { type: "js_fps", fps: 60, max_frame_gap_ms: 17, window_ms: 1000, t_ms: 320_000 },
  ]);
  const o = run(input(header(), events({ extra: outside })));
  assert.match(o.validity_issues.join("\n"), /1 échantillon\(s\) js_fps hors de la phase swipe/);
  assert.equal(o.verdict, "INCOMPLETE");
});

test("run_end : absent (run tronqué), répété ou suivi d'événements → INCOMPLETE", () => {
  const missing = run(input(header(), events({ runEnd: false })));
  assert.match(missing.validity_issues.join("\n"), /run_end absent : run tronqué/);
  assert.equal(missing.verdict, "INCOMPLETE");
  const twice = /** @type {FeedEvent[]} */ ([{ type: "run_end", t_ms: 364_000, wall_ms: 5 }]);
  assert.match(
    run(input(header(), events({ extra: twice }))).validity_issues.join("\n"),
    /run_end répété/,
  );
  const after = [...events(), /** @type {FeedEvent} */ ({ type: "session_start", t_ms: 364_500 })];
  assert.match(run(input(header(), after)).validity_issues.join("\n"), /événements après run_end/);
});

test("causes incohérentes : swipe hors phase swipe, auto_advance en phase swipe → INCOMPLETE", () => {
  const extra = /** @type {FeedEvent[]} */ ([
    { type: "item_active", index: 500, cause: "swipe", t_ms: 320_000 },
    { type: "first_frame", index: 500, t_ms: 320_100 },
    { type: "item_active", index: 501, cause: "auto_advance", t_ms: 150_000 },
    { type: "first_frame", index: 501, t_ms: 150_100 },
  ]);
  const r = run(input(header(), events({ extra })));
  assert.match(r.validity_issues.join("\n"), /1 swipe\(s\) hors de la phase swipe/);
  assert.match(r.validity_issues.join("\n"), /1 auto_advance hors de la phase continuous_playback/);
  assert.equal(r.metrics.swipe["swipes"], 100);
  assert.equal(r.verdict, "INCOMPLETE");
});

test("marqueurs de phase absents : métriques de phase missing, run INCOMPLETE", () => {
  const r = run(input(header(), events({ phases: false })));
  assert.match(r.validity_issues.join("\n"), /phase swipe : absente/);
  assert.equal(r.metrics.swipe["swipes"], "missing");
  assert.equal(r.metrics.swipe["stalled_share"], "missing");
  assert.equal(r.phases["swipe"], "missing");
  assert.equal(r.verdict, "INCOMPLETE");
});

test("phase non terminée ou plus courte que le scénario : signalée", () => {
  const cut = events().filter(
    (e) => !(e.type === "phase_end" && e.phase === "continuous_playback"),
  );
  const r = run(input(header(), cut));
  assert.match(r.validity_issues.join("\n"), /continuous_playback : non terminée/);
  assert.equal(r.verdict, "INCOMPLETE");
  const h = header();
  h.scenario.continuous_s = 600;
  assert.match(run(input(h, events())).validity_issues.join("\n"), /plus courte que le scénario/);
});

// --- Stalls

test("stalls terminés : nombre, durée, part et fréquence par phase", () => {
  const r = run(
    input(
      header(),
      events({
        stalls: [
          { index: 10, start: 31_500, end: 32_000 },
          { index: 50, start: 151_500, end: 153_000 },
          { index: 101, start: 320_000, end: 320_250 },
        ],
      }),
    ),
  );
  const s = r.metrics.swipe;
  assert.equal(s["stall_count"], 2);
  assert.equal(s["stall_total_ms"], 2000);
  assert.equal(s["max_stall_ms"], 1500);
  assert.equal(s["stalled_share"], round(2000 / 303_000));
  assert.equal(s["stalls_per_minute"], round(2 / (303_000 / 60_000)));
  const c = r.metrics.continuous_playback;
  assert.equal(c["stall_count"], 1);
  assert.equal(c["stalls_per_minute"], 1);
  assert.equal(c["stalled_share"], round(250 / 60_000));
  assert.equal(statusOf(r, "stalled_share_continuous"), "PASS");
  assert.equal(statusOf(r, "stalled_share_swipe"), "FAIL");
});

test("stall commencé et jamais terminé : incomplete-data (jamais une durée inventée), run INCOMPLETE", () => {
  const r = run(input(header(), events({ stalls: [{ index: 102, start: 350_000, end: null }] })));
  const c = r.metrics.continuous_playback;
  assert.equal(c["unterminated_stalls"], 1);
  assert.equal(c["stall_count"], 1);
  assert.equal(c["stall_total_ms"], "incomplete-data");
  assert.equal(c["stalled_share"], "incomplete-data");
  assert.equal(c["max_stall_ms"], "incomplete-data");
  assert.equal(statusOf(r, "max_stall_continuous"), "INCOMPLETE-DATA");
  assert.equal(statusOf(r, "max_stall_swipe"), "PASS");
  assert.equal(r.verdict, "INCOMPLETE");
});

test("stalls : instrumentation absente ≠ zéro stall mesuré", () => {
  const measured = run(input(header(), events()));
  assert.equal(measured.metrics.swipe["stall_count"], 0);
  assert.equal(statusOf(measured, "max_stall_swipe"), "PASS");
  // Lecteur instrumenté (status/playing présents) mais détection de stall déclarée absente.
  const blind = run(input(header({ missing: ["stall"] }), events()));
  for (const key of [
    "stall_count",
    "stall_total_ms",
    "stalled_share",
    "stalls_per_minute",
    "max_stall_ms",
  ]) {
    assert.equal(blind.metrics.swipe[key], "not-instrumented", key);
  }
  assert.equal(statusOf(blind, "stalled_share_swipe"), "NOT-INSTRUMENTED");
  assert.equal(blind.verdict, "INCOMPLETE");
});

// --- Capacités

test("capacité déclarée missing : critères NOT-INSTRUMENTED, jamais PASS", () => {
  const r = run(
    input(
      header({ missing: ["gfxinfo", "memory", "js_fps"] }),
      events().filter((e) => e.type !== "js_fps"),
      adb({ gfxinfo: null, meminfo: [] }),
    ),
  );
  for (const id of [
    "ui_frame_time_p50",
    "ui_frame_time_p90",
    "ui_janky_share",
    "js_fps_median",
    "js_max_freeze_swipe",
    "memory_after_100",
    "memory_growth",
  ]) {
    assert.equal(statusOf(r, id), "NOT-INSTRUMENTED", id);
  }
  assert.equal(r.memory_snapshots, "not-instrumented");
  assert.deepEqual(r.validity_issues, []);
  assert.equal(r.verdict, "INCOMPLETE");
});

test("capacité déclarée enabled sans donnée : MISSING et problème de validité", () => {
  const r = run(input(header(), events(), null, null));
  for (const id of ["ui_janky_share", "memory_after_100", "no_crash", "process_alive", "no_anr"]) {
    assert.equal(statusOf(r, id), "MISSING", id);
  }
  assert.equal(r.metrics.run["hls_body_bytes"], "missing");
  const issues = r.validity_issues.join("\n");
  for (const c of ["memory", "gfxinfo", "process_liveness", "server_bytes"]) {
    assert.match(issues, new RegExp(`capacité ${c} déclarée enabled mais aucune donnée reçue`));
  }
  assert.equal(r.verdict, "INCOMPLETE");
});

test("capacité déclarée missing alors que des données existent : incohérence signalée", () => {
  const r = run(input(header({ missing: ["first_frame", "server_bytes"] }), events()));
  const issues = r.validity_issues.join("\n");
  assert.match(issues, /capacité first_frame déclarée missing mais des données existent/);
  assert.match(issues, /capacité server_bytes déclarée missing mais des données existent/);
  assert.equal(r.metrics.swipe["ttff_median_ms"], "not-instrumented");
  assert.equal(r.verdict, "INCOMPLETE");
});

// --- Lecture

test("lecture simultanée et délai de pause de la vidéo précédente", () => {
  const late = run(input(header(), events({ pauseDelay: 400 })));
  assert.equal(late.metrics.run["max_concurrent_playing"], 2);
  assert.equal(late.metrics.swipe["previous_pause_max_ms"], 400);
  assert.equal(statusOf(late, "previous_paused"), "FAIL");
  assert.equal(statusOf(late, "no_concurrent_playback"), "FAIL");
});

test("vidéo précédente jamais lancée : aucun délai fabriqué (échantillon ignoré, pas 0)", () => {
  const r = run(input(header(), events({ ttff: (k) => (k === 7 ? null : 200) })));
  assert.equal(r.metrics.run["items_without_first_frame"], 1);
  assert.equal(r.metrics.swipe["ttff_samples"], 99);
  assert.equal(r.metrics.swipe["previous_pause_max_ms"], 20);
  assert.equal(statusOf(r, "one_video_per_item"), "FAIL");
});

// --- Mémoire, processus

test("mémoire aux points swipe-020 / swipe-100, croissance, fin de lecture continue", () => {
  const r = run(input(header(), events()));
  assert.equal(r.metrics.swipe["memory_swipe_20_mib"], 200);
  assert.equal(r.metrics.swipe["memory_swipe_100_mib"], 220);
  assert.equal(r.metrics.swipe["memory_growth_20_100"], 0.1);
  assert.equal(r.metrics.continuous_playback["memory_end_mib"], 230);
  const only100 = [{ point: "swipe-100", phase: "swipe", swipe: 100, total_pss_kb: 300 * 1024 }];
  const partial = run(
    input(header(), events(), adb({ meminfo: /** @type {AdbRunData["meminfo"]} */ (only100) })),
  );
  assert.equal(partial.metrics.swipe["memory_growth_20_100"], "missing");
  assert.equal(statusOf(partial, "memory_growth"), "MISSING");
});

test("processus : PID changé ou disparu, crash, ANR, kill mémoire journalisé", () => {
  const base = adb().process;
  /** @param {Partial<AdbRunData["process"]>} p */
  const withProcess = (p) => adb({ process: { ...base, ...p } });
  /** @param {(number | null)[]} pids */
  const withPids = (pids) =>
    withProcess({ pid_samples: base.pid_samples.map((s, i) => ({ ...s, pid: pids[i] ?? null })) });

  const restarted = run(input(header(), events(), withPids([4321, 4321, 5555, 5555, 5555])));
  assert.equal(restarted.metrics.run["process_deaths"], 1);
  assert.equal(statusOf(restarted, "process_alive"), "FAIL");
  const gone = run(input(header(), events(), withPids([4321, 4321, 4321, null, null])));
  assert.equal(gone.metrics.run["process_deaths"], 1);
  const absent = run(input(header(), events(), withPids([null, 4321, 4321, 4321, 4321])));
  assert.equal(absent.metrics.run["process_deaths"], "incomplete-data");
  assert.match(absent.validity_issues.join("\n"), /processus absent au premier point/);

  const logged = run(
    input(
      header(),
      events(),
      withProcess({ crashes: { java: 0, native: 1 }, anrs: 1, lmk_kills: 1, died_log: 1 }),
    ),
  );
  assert.equal(logged.metrics.run["crashes"], 1);
  assert.equal(logged.metrics.run["lmk_kills"], 1);
  assert.equal(statusOf(logged, "no_crash"), "FAIL");
  assert.equal(statusOf(logged, "no_anr"), "FAIL");

  const unknown = run(
    input(
      header(),
      events(),
      withProcess({ crashes: null, anrs: null, lmk_kills: null, died_log: null }),
    ),
  );
  assert.equal(unknown.metrics.run["crashes"], "missing");
  assert.equal(unknown.metrics.run["anrs"], "missing");
  assert.equal(statusOf(unknown, "no_crash"), "MISSING");
});

// --- Octets servis

test("octets HLS et en-têtes HTTP séparés, Mo/min, répartition par rendition", () => {
  const r = run(input(header(), events()));
  const m = r.metrics.run;
  assert.equal(m["http_requests"], 13);
  assert.equal(m["hls_body_bytes"], 11_500_300);
  assert.equal(m["http_header_bytes"], 2600);
  assert.equal(m["incomplete_responses"], 1);
  assert.equal(m["server_span_ms"], 120_500);
  assert.equal(m["data_mb_per_min"], round(11_500_300 / 1e6 / (120_500 / 60_000)));
  assert.deepEqual(r.server_bytes_by_rendition, {
    "240p": 500_000,
    "360p": 11_000_000,
    master: 300,
  });
});

test("octets servis : profil serveur différent du profil déclaré, journal d'un autre run", () => {
  const mismatch = run(input(header(), events(), adb(), serverLog("run-a", "mobile-avg")));
  assert.match(mismatch.validity_issues.join("\n"), /profil\(s\) mobile-avg ≠ profil déclaré wifi/);
  const wrongRun = run(input(header(), events(), adb(), serverLog("autre-run")));
  assert.equal(wrongRun.metrics.run["hls_body_bytes"], "missing");
  assert.ok(
    wrongRun.input_issues.some((i) => /en-tête invalide ou run_id différent/.test(i.reason)),
  );
});

// --- Seuils et en-tête

test("seuils dépendant du profil : ttff médian 800 ms échoue en wifi, passe en mobile-avg", () => {
  const slow = events({ ttff: () => 800 });
  const wifi = run(input(header(), slow));
  const mobile = run(input(header({ profile: "mobile-avg" }), slow));
  assert.equal(statusOf(wifi, "ttff_median"), "FAIL");
  assert.equal(wifi.verdict, "FAIL");
  assert.equal(statusOf(mobile, "ttff_median"), "PASS");
  assert.equal(statusOf(mobile, "mobile_start_rendition"), "PASS");
  assert.equal(mobile.verdict, "PASS");
});

test("run non représentatif : js_dev, build Android non release, nombre de swipes différent", () => {
  assert.match(run(input(header({ js_dev: true }), events())).validity_issues.join(" "), /js_dev/);
  assert.match(
    run(input(header({ build: "expo-go-production" }), events())).validity_issues.join(" "),
    /build release exigé/,
  );
  const fewer = run(input(header({ swipes: 100 }), events({ swipes: 97 })));
  assert.match(fewer.validity_issues.join(" "), /swipes mesurés en phase swipe \(97\)/);
  assert.equal(fewer.verdict, "INCOMPLETE");
});

test("lignes invalides signalées ; en-tête sans instrumentation ou run_id réservé : INVALID", () => {
  const text =
    jsonl(header(), events({ swipes: 2 })) + "{pas du json\n" + '{"t_ms":5,"type":"inconnu"}\n';
  assert.deepEqual(
    parseRunText(text).issues.map((i) => i.reason),
    ["JSON invalide", "événement : type inconnu (inconnu)"],
  );
  /** @type {Record<string, unknown>} */
  const noInst = { ...header() };
  delete noInst["instrumentation"];
  const r = analyzeRun({ file: "y.jsonl", text: jsonl(noInst, []), adb: null, server: null });
  assert.equal(r.verdict, "INVALID");
  assert.match(r.input_issues.map((i) => i.reason).join("\n"), /instrumentation doit déclarer/);
  const reserved = jsonl(header({ run_id: "NUL" }), []);
  assert.equal(
    analyzeRun({ file: "z.jsonl", text: reserved, adb: null, server: null }).verdict,
    "INVALID",
  );
  for (const id of ["CON", "nul.txt", "com1", "LPT9"]) assert.equal(isValidRunId(id), false, id);
  for (const id of ["console", "null-run", "com10x"]) assert.equal(isValidRunId(id), true, id);
});

// --- Regroupement, doublons, déterminisme

/**
 * @param {"wifi" | "mobile-avg"} profile
 * @param {number} n
 * @param {string} [sha]
 * @param {(k: number) => number} [ttff]
 */
function runs(profile, n, sha = "17a9098", ttff) {
  return Array.from({ length: n }, (_, i) =>
    input(
      header({ run_id: `${sha}-${profile}-${i + 1}`, git_sha: sha, profile }),
      events({ ttff }),
    ),
  );
}

test("regroupement par SHA : un ancien run en échec ne contamine jamais le nouveau SHA", () => {
  const before = runs("wifi", 3, "aaaaaaa", () => 900);
  const after = [...runs("wifi", 3, "bbbbbbb"), ...runs("mobile-avg", 3, "bbbbbbb")];
  const r = analyzeRuns([...after, ...before]);
  assert.deepEqual(
    r.groups.map((g) => [g.git_sha, g.verdict]),
    [
      ["aaaaaaa", "FAIL"],
      ["bbbbbbb", "PASS"],
    ],
  );
  assert.deepEqual(r.groups[1]?.runs[0], {
    run_id: "bbbbbbb-mobile-avg-1",
    platform: "android",
    model: "Appareil synthétique",
    network_profile: "mobile-avg",
    verdict: "PASS",
  });
});

test("regroupement : moins de 3 runs par profil ou versions différentes → INCOMPLETE", () => {
  const partial = analyzeRuns([...runs("wifi", 3), ...runs("mobile-avg", 2)]).groups[0];
  assert.equal(partial?.verdict, "INCOMPLETE");
  assert.match(partial?.reasons.join("\n") ?? "", /mobile-avg : 2 run\(s\) retenu\(s\), 3 exigés/);
  const h = header({ run_id: "17a9098-wifi-4" });
  h.expo_video = "57.0.6";
  const mixed = analyzeRuns([...runs("wifi", 3), ...runs("mobile-avg", 3), input(h, events())]);
  assert.equal(mixed.groups[0]?.verdict, "INCOMPLETE");
  assert.match(mixed.groups[0]?.reasons.join("\n") ?? "", /versions .* différentes/);
});

test("run_id dupliqué : erreur explicite, aucune analyse partielle", () => {
  const a = input(header({ run_id: "dup" }), events());
  assert.throws(
    () => analyzeRuns([a, { ...a, file: "copie/dup.jsonl" }]),
    /run_id dupliqué : dup \(copie\/dup\.jsonl, dup\.jsonl\)/,
  );
});

test("runs de chauffe exclus ; iPhone seul : INCOMPLETE (indicatif)", () => {
  const warm = input(header({ run_id: "chauffe", warmup: true }), events({ ttff: () => 5000 }));
  const r = analyzeRuns([warm, ...runs("wifi", 3), ...runs("mobile-avg", 3)]);
  assert.deepEqual(r.excluded_warmup, ["chauffe"]);
  assert.equal(r.groups[0]?.verdict, "PASS");
  const ios = analyzeRuns([input(header({ platform: "ios" }), events())]).groups[0];
  assert.equal(ios?.verdict, "INCOMPLETE");
  assert.match(ios?.reasons.join("\n") ?? "", /aucun run Android/);
});

test("déterminisme : même entrée ou ordre différent → sortie identique octet pour octet", () => {
  const inputs = [...runs("wifi", 3), ...runs("mobile-avg", 3, "ccccccc")];
  const a = formatResults(analyzeRuns(inputs));
  assert.equal(a, formatResults(analyzeRuns([...inputs].reverse())));
  assert.equal(a, formatResults(analyzeRuns(inputs)));
});

// --- Fichiers et ligne de commande

test("fichiers compagnons lus, journal serveur jamais pris pour un run, CLI identique", () => {
  const dir = mkdtempSync(join(tmpdir(), "feed-poc-analyze-"));
  try {
    const h = header({ run_id: "run-fichier" });
    writeFileSync(join(dir, "run-fichier.jsonl"), jsonl(h, events()));
    writeFileSync(join(dir, "run-fichier.adb.json"), JSON.stringify(adb()));
    writeFileSync(join(dir, "run-fichier.server.jsonl"), serverLog("run-fichier"));
    assert.deepEqual(collectRunFiles([dir]), [join(dir, "run-fichier.jsonl")]);
    const results = analyzeFiles(collectRunFiles([dir]));
    const r = results.runs[0];
    assert.ok(r && r.verdict !== "INVALID");
    assert.deepEqual(r.files, {
      events: "run-fichier.jsonl",
      adb: "run-fichier.adb.json",
      server: "run-fichier.server.jsonl",
    });
    assert.equal(r.verdict, "PASS");
    assert.ok(!formatResults(results).includes(dir));

    const out = join(dir, "results.json");
    const script = fileURLToPath(new URL("./analyze.mjs", import.meta.url));
    const cli = spawnSync(process.execPath, [script, dir, "--out", out], { encoding: "utf8" });
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(readFileSync(out, "utf8"), formatResults(results));

    mkdirSync(join(dir, "copie"));
    writeFileSync(join(dir, "copie", "run-fichier.jsonl"), jsonl(h, events()));
    const dup = spawnSync(process.execPath, [script, dir, join(dir, "copie")], {
      encoding: "utf8",
    });
    assert.equal(dup.status, 1);
    assert.match(dup.stderr, /Analyse refusée : run_id dupliqué : run-fichier/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("durée minimale de stall : 0 par défaut (aucun stall exclu), configurable à l'analyse", () => {
  assert.equal(MIN_STALL_DURATION_MS, 0);
  const h = header();
  const evts = events({
    stalls: [
      { index: 10, start: 31_500, end: 31_600 },
      { index: 50, start: 151_500, end: 153_000 },
    ],
  });
  const all = computeMetrics(/** @type {any} */ (h), evts, adb(), null);
  assert.equal(all.metrics.swipe["stall_count"], 2);
  assert.equal(all.metrics.swipe["short_stalls_ignored"], 0);
  const filtered = computeMetrics(/** @type {any} */ (h), evts, adb(), null, { minStallMs: 500 });
  assert.equal(filtered.metrics.swipe["stall_count"], 1);
  assert.equal(filtered.metrics.swipe["short_stalls_ignored"], 1);
  assert.equal(filtered.metrics.swipe["stall_total_ms"], 1500);
  // Un stall non terminé compte toujours, quelle que soit la durée minimale.
  const open = computeMetrics(
    /** @type {any} */ (h),
    events({ stalls: [{ index: 102, start: 363_900, end: null }] }),
    adb(),
    null,
    { minStallMs: 500 },
  );
  assert.equal(open.metrics.continuous_playback["stall_total_ms"], "incomplete-data");
});
