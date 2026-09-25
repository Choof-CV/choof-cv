// Tests de l'export d'un run : journal local toujours, POST /metrics optionnel.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exportRun,
  logcatLines,
  markLine,
  metricsBatches,
  type ExportTransport,
} from "./exporter.ts";
import type { FeedEvent, RunHeader } from "./types.ts";

const HEADER = { schema: "choofcv.poc.feed-perf/1", run_id: "run-x" } as unknown as RunHeader;
const EVENTS: FeedEvent[] = [
  { type: "session_start", t_ms: 0 },
  { type: "run_end", t_ms: 10, wall_ms: 1 },
];

function transport(post: (url: string, body: string) => Promise<number>) {
  const logs: string[] = [];
  const posts: { url: string; body: string }[] = [];
  const t: ExportTransport = {
    log: (line) => logs.push(line),
    post: (url, body) => {
      posts.push({ url, body });
      return post(url, body);
    },
  };
  return { t, logs, posts };
}

test("lignes de journal numérotées « FEEDPOC|run|n/total|json » et marqueurs", () => {
  assert.deepEqual(logcatLines("run-x", [{ a: 1 }, { b: 2 }]), [
    'FEEDPOC|run-x|1/2|{"a":1}',
    'FEEDPOC|run-x|2/2|{"b":2}',
  ]);
  assert.equal(markLine("run-x", "phase_start", "swipe"), "FEEDPOC_MARK|run-x|phase_start|swipe");
});

test("lots : ordre conservé, en-tête en premier, taille bornée", () => {
  const records = Array.from({ length: 10 }, (_, i) => ({ i, pad: "x".repeat(40) }));
  const batches = metricsBatches(records, 200);
  assert.ok(batches.length > 1);
  assert.deepEqual(batches.flat(), records);
  assert.deepEqual(batches[0]?.[0], records[0]);
});

test("export : journal local puis POST /metrics ; succès", async () => {
  const { t, logs, posts } = transport(async () => 200);
  const r = await exportRun({
    serverOrigin: "http://127.0.0.1:8787",
    header: HEADER,
    events: EVENTS,
    transport: t,
  });
  assert.deepEqual(r, { logged: 3, posted: true, detail: "POST /metrics : OK" });
  assert.equal(logs.length, 3);
  assert.equal(posts[0]?.url, "http://127.0.0.1:8787/metrics?run_id=run-x");
  assert.deepEqual(JSON.parse(posts[0]?.body ?? "[]"), [HEADER, ...EVENTS]);
});

test("export : endpoint indisponible ou refus → mesures conservées dans le journal local", async () => {
  const down = transport(async () => {
    throw new Error("Network request failed");
  });
  const r1 = await exportRun({
    serverOrigin: "http://127.0.0.1:8787",
    header: HEADER,
    events: EVENTS,
    transport: down.t,
  });
  assert.equal(r1.posted, false);
  assert.match(r1.detail, /indisponible : Network request failed/);
  assert.equal(down.logs.length, 3);
  const refused = transport(async () => 409);
  const r2 = await exportRun({
    serverOrigin: "http://127.0.0.1:8787",
    header: HEADER,
    events: EVENTS,
    transport: refused.t,
  });
  assert.deepEqual([r2.posted, r2.detail], [false, "POST /metrics : HTTP 409"]);
});
