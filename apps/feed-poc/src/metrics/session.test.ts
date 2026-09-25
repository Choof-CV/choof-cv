// Test d'intégration : un run simulé traverse RunSession (enregistreur, phases, stalls, js_fps, export), puis
// l'analyseur du POC lit le résultat. Vérifie que l'application et l'analyseur appliquent le même contrat V1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeRun } from "../../tools/lib/analysis.mjs";
import type { ExportResult } from "./exporter.ts";
import { BUILD_VERSIONS, buildRunHeader, parseRunUrl } from "./runConfig.ts";
import { RunSession } from "./session.ts";

/** Horloge et minuterie simulées, partagées par l'enregistreur et le contrôleur. */
function simulatedTime() {
  let now = 0;
  const timers: { at: number; fn: () => void; cancelled: boolean }[] = [];
  return {
    now: () => now,
    scheduler: {
      after(ms: number, fn: () => void) {
        const timer = { at: now + ms, fn, cancelled: false };
        timers.push(timer);
        return () => {
          timer.cancelled = true;
        };
      },
    },
    /** Avance jusqu'à `t`, en déclenchant les minuteries échues dans l'ordre. */
    advanceTo(t: number) {
      for (;;) {
        const next = timers.filter((x) => !x.cancelled && x.at <= t).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = next.at;
        next.cancelled = true;
        next.fn();
      }
      now = Math.max(now, t);
    },
  };
}

function runUrl(external: string) {
  return (
    "choofcvfeedpoc://run?run_id=sim-01&git_sha=17a9098&build=release&warmup=0&swipes=5" +
    "&interval_ms=3000&continuous_s=60&profile=wifi&measured_down_kbps=&measured_rtt_ms=" +
    `&model=Simulateur&os_version=12&ram_gb=3&refresh_hz=60&external=${external}`
  );
}

test("run simulé complet : événements V1 acceptés par l'analyseur sans problème de validité", async () => {
  const parsed = parseRunUrl(runUrl(""));
  assert.ok(parsed.ok);
  const header = buildRunHeader(parsed.config, {
    platform: "android",
    gitSha: "17a90980003131adb37a280b42895180b32a3b6e",
    jsDev: false,
    versions: BUILD_VERSIONS,
  });
  const time = simulatedTime();
  const logs: string[] = [];
  const posts: string[] = [];
  let exported: ExportResult | null = null;
  let locked = false;
  const session = new RunSession(header, {
    now: time.now,
    wall: () => 1_700_000_000_000 + time.now(),
    scheduler: time.scheduler,
    transport: {
      log: (line) => logs.push(line),
      post: async (_url, body) => {
        posts.push(body);
        return 200;
      },
    },
    serverOrigin: "http://127.0.0.1:8787",
    onScrollLock: (l) => {
      locked = l;
    },
    onExported: (r) => {
      exported = r;
    },
  });

  /** Images JS toutes les 16 ms jusqu'à `until`. */
  let frameT = 0;
  const frames = (until: number) => {
    for (; frameT <= until; frameT += 16) {
      time.advanceTo(frameT);
      session.frame(frameT);
    }
  };

  session.start();
  time.advanceTo(100);
  session.activation(0, "initial");
  session.status(0, "loading");
  time.advanceTo(700);
  session.status(0, "readyToPlay");
  time.advanceTo(800);
  session.firstFrame(0, 360);
  session.playing(0, true);
  // Phase swipe : 5 swipes toutes les 3 s ; un rebuffering sur l'élément 3.
  for (let k = 1; k <= 5; k += 1) {
    const t = 800 + k * 3000;
    frames(t);
    session.activation(k, "swipe");
    time.advanceTo(t + 20);
    session.playing(k - 1, false);
    time.advanceTo(t + 200);
    session.firstFrame(k, 360);
    session.playing(k, true);
    if (k === 3) {
      time.advanceTo(t + 1000);
      session.status(3, "loading");
      session.playing(3, false);
      time.advanceTo(t + 1400);
      session.status(3, "readyToPlay");
      session.playing(3, true);
    }
  }
  frames(800 + 5 * 3000 + 3000);
  assert.equal(session.state, "continuous_playback");
  assert.equal(locked, true);
  // Lecture continue : fin de vidéo toutes les 15 s → auto_advance.
  let active = 5;
  const cpStart = 800 + 6 * 3000;
  for (let t = cpStart + 15_000; t < cpStart + 60_000; t += 15_000) {
    time.advanceTo(t);
    assert.equal(session.playToEnd(active), true);
    active += 1;
    session.activation(active, "auto_advance");
    time.advanceTo(t + 20);
    session.playing(active - 1, false);
    time.advanceTo(t + 150);
    session.firstFrame(active, 360);
    session.playing(active, true);
  }
  time.advanceTo(cpStart + 60_000);
  await new Promise((done) => setImmediate(done));

  assert.equal(session.state, "ended");
  assert.equal(session.events.at(-1)?.type, "run_end");
  assert.ok(exported !== null);
  assert.equal(posts.length, 1);
  assert.deepEqual(
    logs
      .filter((l) => l.startsWith("FEEDPOC_MARK|"))
      .map((l) => l.split("|").slice(2, 4).join(":")),
    [
      "session_start:",
      "phase_start:swipe",
      "phase_end:swipe",
      "phase_start:continuous_playback",
      "phase_end:continuous_playback",
      "run_end:",
      `export:${session.events.length + 1} lignes ; POST /metrics : OK`,
    ],
  );
  // Aucun js_fps hors de la phase swipe.
  const swipeEnd =
    session.events.find((e) => e.type === "phase_end" && e.phase === "swipe")?.t_ms ?? 0;
  assert.ok(session.events.filter((e) => e.type === "js_fps").every((e) => e.t_ms < swipeEnd));

  const text = [header, ...session.events].map((x) => JSON.stringify(x)).join("\n");
  const r = analyzeRun({ file: "sim-01.jsonl", text, adb: null, server: null });
  assert.ok(r.verdict !== "INVALID", JSON.stringify(r.input_issues));
  assert.deepEqual(r.input_issues, []);
  assert.deepEqual(r.validity_issues, []);
  assert.equal(r.metrics.swipe["swipes"], 5);
  assert.equal(r.metrics.swipe["stall_count"], 1);
  assert.equal(r.metrics.swipe["stall_total_ms"], 400);
  assert.equal(r.metrics.continuous_playback["auto_advances"], 3);
  assert.equal(r.metrics.continuous_playback["stall_count"], 0);
  assert.equal(r.metrics.run["first_launch_ms"], 800);
  assert.equal(typeof r.metrics.swipe["js_fps_median"], "number");
  // Capacités externes non déclarées : critères correspondants NOT-INSTRUMENTED, jamais PASS.
  assert.equal(r.criteria.find((c) => c.id === "memory_after_100")?.status, "NOT-INSTRUMENTED");
  // 400 ms de stall sur 18 s de phase swipe = 2,2 % > 0,5 % (wifi) : seul critère en échec, verdict FAIL.
  assert.deepEqual(
    r.criteria.filter((c) => c.status === "FAIL").map((c) => c.id),
    ["stalled_share_swipe"],
  );
  assert.equal(r.verdict, "FAIL");
});
