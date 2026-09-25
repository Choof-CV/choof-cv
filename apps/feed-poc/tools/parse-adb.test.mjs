// @ts-check
// Tests du parseur adb. ATTENTION : les textes ci-dessous sont des sorties SYNTHÉTIQUES reconstituées d'après la
// documentation Android et le code AOSP, pas des captures d'un appareil réel. Ils vérifient le comportement du
// parseur ; la conformité aux sorties réelles reste à confirmer sur l'appareil de test.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildAdbRunData,
  bundleDirectory,
  describePoint,
  jsonlFromLogcat,
  parseCrashBuffer,
  parseGfxinfo,
  parseMeminfo,
  parsePid,
  parseProcessLog,
} from "./parse-adb.mjs";
import { validateAdb } from "./lib/analysis.mjs";

const PKG = "cv.choof.feedpoc";

const GFXINFO = `Applications Graphics Acceleration Info:
Uptime: 1234567 Realtime: 1234567

** Graphics info for pid 4321 [${PKG}] **

Stats since: 987654321ns
Total frames rendered: 5400
Janky frames: 270 (5.00%)
Janky frames (legacy): 432 (8.00%)
50th percentile: 9ms
90th percentile: 17ms
95th percentile: 23ms
99th percentile: 45ms
Number Missed Vsync: 12
Number High input latency: 40
Number Slow UI thread: 80
Number Slow bitmap uploads: 2
Number Slow issue draw commands: 30
Number Frame deadline missed: 270
Number Frame deadline missed (legacy): 150
HISTOGRAM: 5ms=100 6ms=200 7ms=300
50th gpu percentile: 3ms
90th gpu percentile: 6ms
95th gpu percentile: 8ms
99th gpu percentile: 12ms
GPU HISTOGRAM: 1ms=10 2ms=20
`;

const MEMINFO_RECENT = `Applications Memory Usage (in Kilobytes):
Uptime: 1234567 Realtime: 1234567

** MEMINFO in pid 4321 [${PKG}] **
                   Pss  Private  Private  SwapPss      Rss     Heap     Heap     Heap
                 Total    Dirty    Clean    Dirty    Total     Size    Alloc     Free
                ------   ------   ------   ------   ------   ------   ------   ------
  Native Heap    61234    61100        0       12    62000    80000    70000    10000
  Dalvik Heap    12345    12200        0        4    14000    20000    15000     5000
        TOTAL   204800   180000     9000       20   260000   100000    85000    15000

 App Summary
                       Pss(KB)                        Rss(KB)
                        ------                         ------
           Java Heap:    14000                          20000
         Native Heap:    61100                          62000
                Code:    20000                          40000
               Stack:      900                            900
            Graphics:    70000                          70000
       Private Other:    13000
              System:    25800
             Unknown:                                    30000

           TOTAL PSS:   204800            TOTAL RSS:   260000       TOTAL SWAP PSS:       20
`;

test("gfxinfo : images, janky (Android 12+ et legacy distincts), percentiles hors GPU", () => {
  const { process: proc, stats } = parseGfxinfo(GFXINFO, PKG);
  assert.deepEqual(proc, { pid: 4321, package: PKG });
  assert.deepEqual(stats, {
    total_frames: 5400,
    janky_frames: 270,
    janky_percent: 5,
    janky_frames_legacy: 432,
    janky_percent_legacy: 8,
    frame_time_p50_ms: 9,
    frame_time_p90_ms: 17,
    frame_time_p95_ms: 23,
    frame_time_p99_ms: 45,
  });
});

test("gfxinfo : fins de ligne CRLF acceptées ; sortie sans « Janky frames (legacy) » (Android ≤ 11)", () => {
  const older = GFXINFO.replace(/^Janky frames \(legacy\).*\n/m, "").replace(/\n/g, "\r\n");
  const { stats } = parseGfxinfo(older, PKG);
  assert.equal(stats.total_frames, 5400);
  assert.equal(stats.janky_frames, 270);
  assert.equal(stats.janky_frames_legacy, null);
  assert.equal(stats.frame_time_p90_ms, 17);
});

test("gfxinfo : bloc du bon package choisi ; package absent ou texte inconnu → null, rien d'inventé", () => {
  const other = GFXINFO.replaceAll(PKG, "com.autre.app")
    .replace("4321", "999")
    .replace("5400", "10");
  const both = `${other}\n${GFXINFO}`;
  assert.equal(parseGfxinfo(both, PKG).stats.total_frames, 5400);
  assert.equal(parseGfxinfo(both, "com.autre.app").stats.total_frames, 10);
  const absent = parseGfxinfo(GFXINFO, "com.inexistant.app");
  assert.equal(absent.process, null);
  assert.ok(Object.values(absent.stats).every((v) => v === null));
  assert.ok(Object.values(parseGfxinfo("sortie inattendue", PKG).stats).every((v) => v === null));
});

test("meminfo : TOTAL PSS de l'App Summary (format récent) et détail", () => {
  const m = parseMeminfo(MEMINFO_RECENT, PKG);
  assert.deepEqual(m.process, { pid: 4321, package: PKG });
  assert.equal(m.total_pss_kb, 204800);
  assert.equal(m.total_source, "app-summary-total-pss");
  assert.deepEqual(m.summary_kb, {
    java_heap: 14000,
    native_heap: 61100,
    code: 20000,
    stack: 900,
    graphics: 70000,
    private_other: 13000,
    system: 25800,
  });
});

test("meminfo : format ancien « TOTAL: », repli sur la ligne TOTAL du tableau, texte inconnu → null", () => {
  const old = MEMINFO_RECENT.replace(
    /TOTAL PSS:.*$/m,
    "TOTAL:   204000       TOTAL SWAP PSS:       20",
  );
  const o = parseMeminfo(old, PKG);
  assert.equal(o.total_pss_kb, 204000);
  assert.equal(o.total_source, "app-summary-total");
  const tableOnly = MEMINFO_RECENT.slice(0, MEMINFO_RECENT.indexOf(" App Summary"));
  const t = parseMeminfo(tableOnly, PKG);
  assert.equal(t.total_pss_kb, 204800);
  assert.equal(t.total_source, "table-total");
  const none = parseMeminfo("No process found for: cv.choof.feedpoc", PKG);
  assert.equal(none.total_pss_kb, null);
  assert.equal(none.total_source, null);
});

test("tampon crash : crashs Java et natifs du package uniquement", () => {
  const text = `--------- beginning of crash
09-25 10:00:00.000  4321  4321 E AndroidRuntime: FATAL EXCEPTION: main
09-25 10:00:00.000  4321  4321 E AndroidRuntime: Process: ${PKG}, PID: 4321
09-25 10:00:00.000  4321  4321 E AndroidRuntime: java.lang.IllegalStateException: synthétique
09-25 10:05:00.000  5555  5555 E AndroidRuntime: FATAL EXCEPTION: main
09-25 10:05:00.000  5555  5555 E AndroidRuntime: Process: com.autre.app, PID: 5555
09-25 10:05:00.000  5555  5555 E AndroidRuntime: Process: ${PKG}.extra, PID: 5555
09-25 10:07:00.000  6666  6666 F DEBUG   : pid: 6666, tid: 6666, name: feedpoc  >>> ${PKG} <<<
`;
  assert.deepEqual(parseCrashBuffer(text, PKG), { java: 1, native: 1, total: 2 });
  assert.deepEqual(parseCrashBuffer("--------- beginning of crash\n", PKG), {
    java: 0,
    native: 0,
    total: 0,
  });
  assert.throws(() => parseCrashBuffer(text, "pas un package"), /package invalide/);
});

test("journal système filtré : ANR, lowmemorykiller, « has died » du package uniquement", () => {
  const text = `09-25 10:00:00.000  1000  1200 E ActivityManager: ANR in ${PKG} (${PKG}/.MainActivity)
09-25 10:01:00.000  1000  1200 E ActivityManager: ANR in ${PKG}.autre
09-25 10:02:00.000   500   500 I lowmemorykiller: Kill '${PKG}' (4321), uid 10200, oom_score_adj 0 to free 150000kB rss
09-25 10:02:00.100  1000  1300 I ActivityManager: Process ${PKG} (pid 4321) has died: fg  TOP
09-25 10:03:00.000   500   500 I lowmemorykiller: Kill '${PKG}.service' (4400), uid 10200
`;
  assert.deepEqual(parseProcessLog(text, PKG), { anrs: 1, lmk_kills: 1, died_log: 1 });
  assert.deepEqual(parseProcessLog("", PKG), { anrs: 0, lmk_kills: 0, died_log: 0 });
  assert.throws(() => parseProcessLog(text, "pas un package"), /package invalide/);
});

test("pidof : PID lu, sortie vide → null (processus absent), jamais 0", () => {
  assert.equal(parsePid("4321\n"), 4321);
  assert.equal(parsePid("4321 5555\n"), 4321);
  assert.equal(parsePid(""), null);
  assert.equal(parsePid("error: no devices\n"), null);
});

test("points de collecte : phase et nombre de swipes ; nom inconnu refusé", () => {
  assert.deepEqual(describePoint("swipe-020"), { phase: "swipe", swipe: 20 });
  assert.deepEqual(describePoint("continuous-end"), { phase: "continuous_playback", swipe: null });
  assert.throws(() => describePoint("swipe-20"), /point de collecte invalide/);
});

test("assemblage AdbRunData V1 : conforme au schéma de l'analyseur ; texte absent → null, jamais 0", () => {
  const data = buildAdbRunData({
    pkg: PKG,
    gfxinfo: GFXINFO,
    meminfo: [
      { point: "continuous-end", text: MEMINFO_RECENT },
      { point: "swipe-100", text: MEMINFO_RECENT },
      { point: "swipe-020", text: MEMINFO_RECENT.replaceAll("204800", "190000") },
    ],
    pids: [
      { point: "swipe-100", text: "" },
      { point: "swipe-020", text: "4321\n" },
    ],
    crash: null,
    processLog: null,
  });
  assert.deepEqual(validateAdb(data), []);
  assert.deepEqual(
    data.meminfo.map((m) => [m.point, m.phase, m.swipe, m.total_pss_kb]),
    [
      ["swipe-020", "swipe", 20, 190000],
      ["swipe-100", "swipe", 100, 204800],
      ["continuous-end", "continuous_playback", null, 204800],
    ],
  );
  assert.deepEqual(data.process, {
    pid_samples: [
      { point: "swipe-020", pid: 4321 },
      { point: "swipe-100", pid: null },
    ],
    crashes: null,
    anrs: null,
    lmk_kills: null,
    died_log: null,
  });
  assert.equal(data.gfxinfo?.total_frames, 5400);
});

test("dossier brut d'un run : fichiers reconnus par leur nom, autres ignorés", () => {
  const dir = mkdtempSync(join(tmpdir(), "feed-poc-adb-"));
  try {
    writeFileSync(join(dir, "gfxinfo.txt"), GFXINFO);
    writeFileSync(join(dir, "gfxinfo-framestats.txt"), "ignoré");
    writeFileSync(join(dir, "meminfo-swipe-000.txt"), MEMINFO_RECENT);
    writeFileSync(join(dir, "meminfo-swipe-020.txt"), MEMINFO_RECENT);
    writeFileSync(join(dir, "meminfo-continuous-end.txt"), MEMINFO_RECENT);
    writeFileSync(join(dir, "meminfo-autre.txt"), MEMINFO_RECENT);
    writeFileSync(join(dir, "pid-swipe-000.txt"), "4321\n");
    writeFileSync(join(dir, "pid-continuous-end.txt"), "4321\n");
    writeFileSync(join(dir, "crash.txt"), "--------- beginning of crash\n");
    writeFileSync(join(dir, "process-log-collect-failed.txt"), "partiel");
    const data = bundleDirectory(dir, PKG);
    assert.deepEqual(
      data.meminfo.map((m) => m.point),
      ["swipe-000", "swipe-020", "continuous-end"],
    );
    assert.deepEqual(
      data.process.pid_samples.map((p) => p.point),
      ["swipe-000", "continuous-end"],
    );
    assert.deepEqual(data.process.crashes, { java: 0, native: 0 });
    // Journal système en échec de collecte : absent, donc null (et non 0 ANR).
    assert.equal(data.process.anrs, null);
    assert.deepEqual(validateAdb(data), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("journal de l'application → JSONL du run : ordre rétabli, doublons ignorés, autre run ignoré", () => {
  const text = [
    '09-25 10:00:00.000  4321  4400 I ReactNativeJS: FEEDPOC|run-a|2/3|{"type":"session_start","t_ms":0}',
    "FEEDPOC_MARK|run-a|phase_start|swipe",
    'I ReactNativeJS: FEEDPOC|run-a|1/3|{"schema":"x"}',
    'I ReactNativeJS: FEEDPOC|run-b|1/1|{"autre":true}',
    'I ReactNativeJS: FEEDPOC|run-a|3/3|{"type":"run_end","t_ms":5,"wall_ms":1}',
    'I ReactNativeJS: FEEDPOC|run-a|3/3|{"type":"run_end","t_ms":5,"wall_ms":1}',
  ].join("\n");
  assert.equal(
    jsonlFromLogcat(text, "run-a"),
    '{"schema":"x"}\n{"type":"session_start","t_ms":0}\n{"type":"run_end","t_ms":5,"wall_ms":1}\n',
  );
});

test("journal de l'application : ligne manquante, tronquée ou total incohérent → erreur, jamais partiel", () => {
  assert.throws(
    () => jsonlFromLogcat("FEEDPOC|run-a|1/3|{}\nFEEDPOC|run-a|3/3|{}", "run-a"),
    /1 ligne\(s\) manquante\(s\) sur 3 : 2/,
  );
  assert.throws(() => jsonlFromLogcat('FEEDPOC|run-a|1/1|{"coupé', "run-a"), /illisible/);
  assert.throws(
    () => jsonlFromLogcat("FEEDPOC|run-a|1/2|{}\nFEEDPOC|run-a|2/3|{}", "run-a"),
    /totaux incohérents/,
  );
  assert.throws(() => jsonlFromLogcat("rien", "run-a"), /aucune ligne exportée/);
  assert.throws(() => jsonlFromLogcat("", "NUL"), /run_id invalide/);
});
