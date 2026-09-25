// @ts-check
// Tests du serveur HLS de test (fichiers synthétiques créés dans un dossier temporaire ; aucun réseau public).
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { after, before, describe, test } from "node:test";
import {
  createPocServer,
  createRateLimiter,
  DEFAULT_PORT,
  parseOptions,
  parseRange,
  PROFILES,
  renditionOf,
  resolveHlsPath,
  splitRunPrefix,
} from "./hls-server.mjs";
import { CAPABILITIES, parseServerText } from "./lib/analysis.mjs";

const ROOT = resolve(sep, "poc", "media", "hls");

describe("résolution des chemins HLS", () => {
  test("chemins HLS valides résolus dans le dossier", () => {
    assert.equal(
      resolveHlsPath(ROOT, "/clip-01/master.m3u8"),
      join(ROOT, "clip-01", "master.m3u8"),
    );
    assert.equal(
      resolveHlsPath(ROOT, "/clip-01/240p/seg-000.ts"),
      join(ROOT, "clip-01", "240p", "seg-000.ts"),
    );
    assert.equal(resolveHlsPath(ROOT, "/clip%2D01/init.mp4"), join(ROOT, "clip-01", "init.mp4"));
  });

  test("toute tentative de sortie ou de contournement est refusée", () => {
    for (const p of [
      "/../secret.m3u8",
      "/clip-01/../../secret.m3u8",
      "/%2e%2e/secret.m3u8",
      "/%2E%2E%2Fsecret.m3u8",
      "/clip-01/%2e%2e%2f%2e%2e%2fsecret.m3u8",
      "/..%5Csecret.m3u8",
      "/clip-01\\..\\secret.m3u8",
      "/C:/Windows/secret.m3u8",
      "/seg.ts%00.m3u8",
      "/seg.ts:flux.m3u8",
      "/%E0%A4%A.m3u8",
      "/.cache/seg.ts",
      "/clip-01/.master.m3u8",
      "/./master.m3u8",
    ]) {
      assert.equal(resolveHlsPath(ROOT, p), null, p);
    }
  });

  test("extensions hors HLS, racine et dossiers refusés", () => {
    for (const p of [
      "/",
      "",
      "/clip-01/",
      "/catalog.json",
      "/runs/run.jsonl",
      "/clip-01/master",
      "/a.exe",
    ]) {
      assert.equal(resolveHlsPath(ROOT, p), null, p);
    }
  });
});

describe("plages d'octets", () => {
  test("plage unique valide, suffixe, plage ouverte ; invalides → 416", () => {
    assert.equal(parseRange(undefined, 100), null);
    assert.deepEqual(parseRange("bytes=0-9", 100), { start: 0, end: 9 });
    assert.deepEqual(parseRange("bytes=90-", 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange("bytes=95-500", 100), { start: 95, end: 99 });
    for (const h of [
      "bytes=100-",
      "bytes=10-5",
      "bytes=-",
      "bytes=0-1,5-6",
      "items=0-1",
      "bytes=-0",
    ]) {
      assert.equal(parseRange(h, 100), "invalid", h);
    }
  });
});

describe("options et profils réseau", () => {
  test("par défaut : 127.0.0.1, port 8787, profil wifi sans limitation", () => {
    const o = parseOptions([], {});
    assert.equal(o.host, "127.0.0.1");
    assert.equal(o.port, DEFAULT_PORT);
    assert.deepEqual(o.profile, { name: "wifi", down_kbps: null, rtt_ms: null });
  });

  test("profil mobile-avg : ≈ 1500 kbit/s et ≈ 150 ms", () => {
    assert.deepEqual(PROFILES["mobile-avg"], { name: "mobile-avg", down_kbps: 1500, rtt_ms: 150 });
  });

  test("variables d'environnement, puis arguments prioritaires", () => {
    const env = { FEED_POC_PORT: "9001", FEED_POC_PROFILE: "mobile-avg" };
    assert.equal(parseOptions([], env).port, 9001);
    assert.equal(parseOptions([], env).profile.name, "mobile-avg");
    const o = parseOptions(["--port", "9100", "--profile", "wifi", "--quiet"], env);
    assert.equal(o.port, 9100);
    assert.equal(o.profile.name, "wifi");
    assert.equal(o.quiet, true);
  });

  test("hôte hors bouclage, port ou profil invalides refusés", () => {
    assert.throws(() => parseOptions(["--host", "0.0.0.0"], {}), /hôte refusé/);
    assert.throws(() => parseOptions([], { FEED_POC_HOST: "192.168.1.10" }), /hôte refusé/);
    for (const port of ["0", "65536", "80a", "-1", "1e3"]) {
      assert.throws(() => parseOptions(["--port", port], {}), /port invalide/, port);
    }
    assert.throws(() => parseOptions(["--profile", "5g"], {}), /profil inconnu/);
    assert.throws(() => parseOptions(["--profile", "toString"], {}), /profil inconnu/);
    assert.throws(() => parseOptions(["--root", "/"], {}), /option inconnue/);
    assert.throws(() => parseOptions(["--port"], {}), /option inconnue ou sans valeur/);
    assert.equal(parseOptions(["--host", "::1"], {}).host, "::1");
  });

  test("limiteur de débit partagé : 1500 kbit/s = 187,5 octets/ms, créneaux à la suite", () => {
    let now = 0;
    const limiter = createRateLimiter(1500, () => now);
    assert.equal(limiter.reserve(187_500), 1000);
    assert.equal(limiter.reserve(187_500), 2000);
    now = 1500;
    assert.equal(limiter.reserve(18_750), 600);
    now = 10_000;
    assert.equal(limiter.reserve(1875), 10);
    assert.throws(() => createRateLimiter(0));
  });
});

/**
 * @param {number} port
 * @param {{ method?: string, path: string, headers?: Record<string, string>, body?: string }} o
 * @returns {Promise<{ status: number, headers: import("node:http").IncomingHttpHeaders, body: Buffer, ms: number }>}
 */
function call(port, o) {
  return new Promise((done, fail) => {
    const started = performance.now();
    const req = request(
      { host: "127.0.0.1", port, method: o.method ?? "GET", path: o.path, headers: o.headers },
      (res) => {
        /** @type {Buffer[]} */
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          done({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
            ms: performance.now() - started,
          }),
        );
      },
    );
    req.on("error", fail);
    req.end(o.body);
  });
}

/**
 * @param {import("node:http").Server} server
 * @returns {Promise<number>}
 */
function listen(server) {
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      done(typeof address === "object" && address ? address.port : 0);
    });
  });
}

/** @param {object} o */
const json = (o) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(o),
});

const HEADER = {
  schema: "choofcv.poc.feed-perf/1",
  run_id: "run-test",
  git_sha: "17a9098",
  expo_sdk: "57.0.25",
  react_native: "0.86.3",
  expo_video: "57.0.5",
  device: {
    platform: "android",
    model: "Appareil synthétique",
    os_version: "12",
    ram_gb: 3,
    refresh_hz: 60,
  },
  build: { type: "release", js_dev: false },
  network_profile: {
    name: "wifi",
    down_kbps: null,
    rtt_ms: null,
    measured_down_kbps: null,
    measured_rtt_ms: null,
  },
  scenario: { swipes: 100, interval_ms: 3000, continuous_s: 600, warmup: false },
  instrumentation: Object.fromEntries(CAPABILITIES.map((c) => [c, "enabled"])),
};

/**
 * Attend que le journal d'octets d'un run contienne `lines` lignes (écriture asynchrone après la réponse).
 * @param {ReturnType<typeof createPocServer>} server
 * @param {string} file
 * @param {number} lines
 */
async function waitForLines(server, file, lines) {
  for (let i = 0; i < 100; i += 1) {
    await server.flushWrites();
    try {
      const text = readFileSync(file, "utf8");
      if (text.trimEnd().split("\n").length >= lines) return text;
    } catch {
      // fichier pas encore créé
    }
    await new Promise((done) => setTimeout(done, 20));
  }
  throw new Error(`${file} : ${lines} lignes attendues`);
}

describe("serveur (profil wifi)", () => {
  /** @type {string} */
  let dir;
  /** @type {string} */
  let runsDir;
  /** @type {ReturnType<typeof createPocServer>} */
  let server;
  let port = 0;
  const segment = Buffer.from(Array.from({ length: 50_000 }, (_, i) => (i * 7) % 256));
  const master =
    "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=364000,RESOLUTION=240x426\n240p/index.m3u8\n";

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "feed-poc-server-"));
    const hls = join(dir, "hls");
    runsDir = join(dir, "runs");
    mkdirSync(join(hls, "clip-01", "240p"), { recursive: true });
    writeFileSync(join(hls, "clip-01", "master.m3u8"), master);
    writeFileSync(join(hls, "clip-01", "240p", "seg-000.ts"), segment);
    writeFileSync(join(hls, "clip-01", "notes.txt"), "non servi");
    writeFileSync(join(dir, "secret.m3u8"), "#EXTM3U\n# HORS DU DOSSIER HLS\n");
    server = createPocServer({ hlsRoot: hls, runsDir });
    port = await listen(server);
  });

  after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test("GET playlist .m3u8 : 200, type HLS, sans cache, profil annoncé", async () => {
    const r = await call(port, { path: "/clip-01/master.m3u8" });
    assert.equal(r.status, 200);
    assert.equal(r.headers["content-type"], "application/vnd.apple.mpegurl");
    assert.equal(r.headers["cache-control"], "no-store");
    assert.equal(r.headers["x-poc-network-profile"], "wifi");
    assert.equal(r.body.toString("utf8"), master);
  });

  test("GET segment .ts complet, HEAD sans corps, plage d'octets 206 et 416", async () => {
    const full = await call(port, { path: "/clip-01/240p/seg-000.ts" });
    assert.equal(full.status, 200);
    assert.equal(full.headers["content-type"], "video/mp2t");
    assert.ok(full.body.equals(segment));
    const head = await call(port, { method: "HEAD", path: "/clip-01/240p/seg-000.ts" });
    assert.equal(head.status, 200);
    assert.equal(head.headers["content-length"], String(segment.length));
    assert.equal(head.body.length, 0);
    const part = await call(port, {
      path: "/clip-01/240p/seg-000.ts",
      headers: { Range: "bytes=100-199" },
    });
    assert.equal(part.status, 206);
    assert.equal(part.headers["content-range"], `bytes 100-199/${segment.length}`);
    assert.ok(part.body.equals(segment.subarray(100, 200)));
    const bad = await call(port, {
      path: "/clip-01/240p/seg-000.ts",
      headers: { Range: "bytes=99999-" },
    });
    assert.equal(bad.status, 416);
  });

  test("traversée de dossier, fichiers non HLS et absents : 404 sans contenu du fichier", async () => {
    for (const path of [
      "/../secret.m3u8",
      "/clip-01/../../secret.m3u8",
      "/%2e%2e/secret.m3u8",
      "/%2e%2e%2fsecret.m3u8",
      "/..%5csecret.m3u8",
      "/clip-01/notes.txt",
      "/clip-01/absent.m3u8",
      "/clip-01",
      "/",
    ]) {
      const r = await call(port, { path });
      assert.equal(r.status, 404, path);
      assert.ok(!r.body.toString("utf8").includes("HORS DU DOSSIER"), path);
    }
  });

  test("lien symbolique vers l'extérieur du dossier HLS : 404", async (t) => {
    const link = join(dir, "hls", "clip-01", "lien.m3u8");
    try {
      symlinkSync(join(dir, "secret.m3u8"), link);
    } catch {
      t.skip("création de lien symbolique non autorisée sur ce poste");
      return;
    }
    const r = await call(port, { path: "/clip-01/lien.m3u8" });
    assert.equal(r.status, 404);
  });

  test("méthodes refusées : 405 avec Allow", async () => {
    const post = await call(port, { method: "POST", path: "/clip-01/master.m3u8" });
    assert.equal(post.status, 405);
    assert.equal(post.headers["allow"], "GET, HEAD");
    const get = await call(port, { path: "/metrics" });
    assert.equal(get.status, 405);
    assert.equal(get.headers["allow"], "POST");
  });

  test("POST /metrics : en-tête puis événements ajoutés à runs/<run_id>.jsonl", async () => {
    const first = await call(port, { path: "/metrics?run_id=run-test", ...json(HEADER) });
    assert.equal(first.status, 200, first.body.toString());
    const events = [
      { type: "session_start", t_ms: 0 },
      { type: "item_active", index: 0, cause: "initial", t_ms: 10 },
    ];
    const second = await call(port, { path: "/metrics?run_id=run-test", ...json(events) });
    assert.equal(second.status, 200);
    assert.deepEqual(JSON.parse(second.body.toString()), { accepted: 2 });
    const lines = readFileSync(join(runsDir, "run-test.jsonl"), "utf8").trimEnd().split("\n");
    assert.deepEqual(
      lines.map((l) => JSON.parse(l)),
      [HEADER, ...events],
    );
    assert.deepEqual(readdirSync(runsDir), ["run-test.jsonl"]);
  });

  test("POST /metrics : écritures concurrentes d'un même run jamais entrelacées", async () => {
    const h = { ...HEADER, run_id: "run-concurrent" };
    await call(port, { path: "/metrics?run_id=run-concurrent", ...json(h) });
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        call(port, {
          path: "/metrics?run_id=run-concurrent",
          ...json(
            Array.from({ length: 50 }, (_, j) => ({
              type: "js_fps",
              fps: 60,
              max_frame_gap_ms: 17,
              window_ms: 1000,
              t_ms: i * 1000 + j,
            })),
          ),
        }),
      ),
    );
    const lines = readFileSync(join(runsDir, "run-concurrent.jsonl"), "utf8").trimEnd().split("\n");
    assert.equal(lines.length, 1 + 20 * 50);
    for (const l of lines) JSON.parse(l);
  });

  test("POST /metrics : refus stricts, rien n'est écrit", async () => {
    const cases = [
      { path: "/metrics?run_id=../evil", o: json(HEADER), status: 400 },
      { path: "/metrics?run_id=a%2Fb", o: json(HEADER), status: 400 },
      { path: "/metrics", o: json(HEADER), status: 400 },
      {
        path: "/metrics?run_id=run-x",
        o: { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" },
        status: 415,
      },
      {
        path: "/metrics?run_id=run-x",
        o: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{pas du json",
        },
        status: 400,
      },
      { path: "/metrics?run_id=run-x", o: json([]), status: 400 },
      { path: "/metrics?run_id=run-x", o: json({ type: "inconnu", t_ms: 1 }), status: 400 },
      { path: "/metrics?run_id=run-x", o: json({ ...HEADER, run_id: "autre" }), status: 400 },
      { path: "/metrics?run_id=run-x", o: json({ ...HEADER, expo_sdk: "latest" }), status: 400 },
      { path: "/metrics?run_id=run-x", o: json({ type: "session_start", t_ms: 0 }), status: 409 },
      {
        path: "/metrics?run_id=run-x",
        o: json([
          { type: "session_start", t_ms: 0 },
          { ...HEADER, run_id: "run-x" },
        ]),
        status: 400,
      },
    ];
    for (const c of cases) {
      const r = await call(port, { path: c.path, ...c.o });
      assert.equal(r.status, c.status, `${c.path} ${c.o.body.slice(0, 40)}`);
    }
    assert.ok(!readdirSync(runsDir).includes("run-x.jsonl"));
    assert.ok(!readdirSync(dir).includes("evil.jsonl"));
  });

  test("POST /metrics : second en-tête refusé (409), corps trop volumineux refusé (413)", async () => {
    const again = await call(port, { path: "/metrics?run_id=run-test", ...json(HEADER) });
    assert.equal(again.status, 409);
    const big = await call(port, {
      path: "/metrics?run_id=run-big",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: `[${"1,".repeat(600_000)}1]`,
    });
    assert.equal(big.status, 413);
    assert.ok(!readdirSync(runsDir).includes("run-big.jsonl"));
  });

  test("/r/<run_id>/ : même contenu, octets HLS et en-têtes HTTP enregistrés pour le run", async () => {
    const seg = await call(port, { path: "/r/run-bytes/clip-01/240p/seg-000.ts" });
    assert.equal(seg.status, 200);
    assert.ok(seg.body.equals(segment));
    const pl = await call(port, { path: "/r/run-bytes/clip-01/master.m3u8" });
    assert.equal(pl.body.toString("utf8"), master);
    const head = await call(port, { method: "HEAD", path: "/r/run-bytes/clip-01/master.m3u8" });
    assert.equal(head.status, 200);
    const missing = await call(port, { path: "/r/run-bytes/clip-01/absent.m3u8" });
    assert.equal(missing.status, 404);

    const file = join(runsDir, "run-bytes.server.jsonl");
    const text = await waitForLines(server, file, 5);
    const [first, ...records] = text
      .trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l));
    assert.deepEqual(first, {
      schema: "choofcv.poc.feed-perf.server/1",
      run_id: "run-bytes",
      profile: { name: "wifi", down_kbps: null, rtt_ms: null },
    });
    assert.deepEqual(
      records.map((r) => [r.method, r.path, r.rendition, r.status, r.body_bytes, r.completed]),
      [
        ["GET", "/clip-01/240p/seg-000.ts", "240p", 200, segment.length, true],
        ["GET", "/clip-01/master.m3u8", null, 200, Buffer.byteLength(master), true],
        ["HEAD", "/clip-01/master.m3u8", null, 200, 0, true],
        ["GET", "/clip-01/absent.m3u8", null, 404, 0, true],
      ],
    );
    for (const r of records) {
      assert.ok(r.header_bytes > 50 && r.header_bytes < 1000, `en-têtes : ${r.header_bytes}`);
      assert.ok(r.t_end_wall_ms >= r.t_start_wall_ms);
      assert.equal(r.profile, "wifi");
    }
    // Le journal produit par le serveur est lisible tel quel par l'analyseur.
    const parsed = parseServerText(text, "run-bytes");
    assert.deepEqual(parsed.issues, []);
    assert.equal(parsed.records.length, 4);
  });

  test("/r/<run_id>/ : écritures concurrentes, en-tête unique ; chemins sans préfixe non attribués", async () => {
    await Promise.all(
      Array.from({ length: 10 }, () => call(port, { path: "/r/run-many/clip-01/master.m3u8" })),
    );
    const text = await waitForLines(server, join(runsDir, "run-many.server.jsonl"), 11);
    const lines = text
      .trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l));
    assert.equal(lines.length, 11);
    assert.equal(lines.filter((l) => "schema" in l).length, 1);
    const before = readdirSync(runsDir)
      .filter((n) => n.endsWith(".server.jsonl"))
      .sort();
    await call(port, { path: "/clip-01/master.m3u8" });
    await server.flushWrites();
    assert.deepEqual(
      readdirSync(runsDir)
        .filter((n) => n.endsWith(".server.jsonl"))
        .sort(),
      before,
    );
  });

  test("/r/<run_id>/ : préfixe invalide refusé (404), rien n'est écrit", async () => {
    const before = readdirSync(runsDir).sort();
    for (const path of [
      "/r/NUL/clip-01/master.m3u8",
      "/r/a%2Fb/clip-01/master.m3u8",
      "/r//clip-01/master.m3u8",
      "/r/run-x",
      "/r/.cache/clip-01/master.m3u8",
    ]) {
      assert.equal((await call(port, { path })).status, 404, path);
    }
    await server.flushWrites();
    assert.deepEqual(readdirSync(runsDir).sort(), before);
  });
});

describe("préfixe de run et rendition", () => {
  test("splitRunPrefix : préfixe valide, absent ou refusé", () => {
    assert.deepEqual(splitRunPrefix("/r/run-1/clip-01/master.m3u8"), {
      runId: "run-1",
      path: "/clip-01/master.m3u8",
    });
    assert.deepEqual(splitRunPrefix("/clip-01/master.m3u8"), {
      runId: null,
      path: "/clip-01/master.m3u8",
    });
    for (const p of [
      "/r/",
      "/r/run-1",
      "/r//x.ts",
      "/r/CON/x.ts",
      "/r/%2e%2e/x.ts",
      "/r/.x/x.ts",
    ]) {
      assert.equal(splitRunPrefix(p), null, p);
    }
  });

  test("renditionOf : dossier de rendition, sinon null", () => {
    assert.equal(renditionOf("/clip-01/360p/seg-001.ts"), "360p");
    assert.equal(renditionOf("/clip-01/1080p/index.m3u8"), "1080p");
    assert.equal(renditionOf("/clip-01/master.m3u8"), null);
  });
});

describe("serveur (profil mobile-avg)", () => {
  /** @type {string} */
  let dir;
  /** @type {ReturnType<typeof createPocServer>} */
  let server;
  let port = 0;
  // 93 750 octets = 0,5 s à 1500 kbit/s.
  const segment = Buffer.alloc(93_750, 1);

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "feed-poc-mobile-"));
    mkdirSync(join(dir, "hls"), { recursive: true });
    writeFileSync(join(dir, "hls", "seg.ts"), segment);
    server = createPocServer({
      hlsRoot: join(dir, "hls"),
      runsDir: join(dir, "runs"),
      profile: PROFILES["mobile-avg"],
    });
    port = await listen(server);
  });

  after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test("latence ajoutée et débit limité (borne basse ≈ 150 ms + 500 ms), contenu intact", async () => {
    const r = await call(port, { path: "/seg.ts" });
    assert.equal(r.status, 200);
    assert.equal(r.headers["x-poc-network-profile"], "mobile-avg");
    assert.ok(r.body.equals(segment));
    assert.ok(r.ms >= 600, `durée ${r.ms.toFixed(0)} ms`);
  });

  test("débit partagé entre requêtes simultanées (≈ 1 s pour deux segments)", async () => {
    const started = performance.now();
    await Promise.all([call(port, { path: "/seg.ts" }), call(port, { path: "/seg.ts" })]);
    const ms = performance.now() - started;
    assert.ok(ms >= 950, `durée ${ms.toFixed(0)} ms`);
  });

  test("réponse interrompue par le client : completed false, octets partiels, profil mobile-avg", async () => {
    await new Promise((done, fail) => {
      const req = request({ host: "127.0.0.1", port, path: "/r/run-abort/seg.ts" }, (res) => {
        res.once("data", () => {
          req.destroy();
          done(undefined);
        });
      });
      req.on("error", () => undefined);
      req.on("timeout", fail);
      req.end();
    });
    const text = await waitForLines(server, join(dir, "runs", "run-abort.server.jsonl"), 2);
    const record = JSON.parse(text.trimEnd().split("\n")[1] ?? "{}");
    assert.equal(record.completed, false);
    assert.equal(record.profile, "mobile-avg");
    assert.ok(record.body_bytes > 0 && record.body_bytes < segment.length, `${record.body_bytes}`);
  });
});
