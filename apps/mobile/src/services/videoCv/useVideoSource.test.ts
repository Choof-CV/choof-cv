import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { BrowserVideoResource } from "./authenticatedVideo.ts";

type Result = {
  source: { uri: string; headers?: { Authorization: string } } | null;
  loading: boolean;
  failed: boolean;
  retry(): void;
};
type Request = {
  uri: string;
  token: string;
  signal: AbortSignal;
  resolve(resource: BrowserVideoResource): void;
  reject(error: Error): void;
};
function resource(value: string) {
  let uri: string | null = value;
  let releases = 0;
  return {
    get uri() {
      return uri;
    },
    get releases() {
      return releases;
    },
    release() {
      if (uri !== null) releases += 1;
      uri = null;
    },
  };
}
function harness(t: TestContext, platform = "web") {
  let cursor = 0;
  const slots: unknown[] = [];
  const dependencies: unknown[][] = [];
  const cleanups: (undefined | (() => void))[] = [];
  const effects: (() => void)[] = [];
  const requests: Request[] = [];
  const module = {
    exports: {} as {
      useVideoSource?: (uri: string, token: string | undefined, enabled: boolean) => Result;
    },
  };
  const require = (name: string) => {
    if (name === "react")
      return {
        useState(initial: unknown) {
          const index = cursor++;
          if (!(index in slots)) slots[index] = initial;
          return [
            slots[index],
            (next: unknown) => {
              slots[index] = typeof next === "function" ? next(slots[index]) : next;
            },
          ];
        },
        useEffect(effect: () => undefined | (() => void), next: unknown[]) {
          const index = cursor++;
          const old = dependencies[index];
          if (!old || next.some((value, i) => !Object.is(value, old[i]))) {
            effects.push(() => {
              cleanups[index]?.();
              cleanups[index] = effect();
            });
          }
          dependencies[index] = next;
        },
      };
    if (name === "react-native") return { Platform: { OS: platform } };
    if (name === "./authenticatedVideo.ts")
      return {
        loadAuthenticatedVideo(uri: string, token: string, signal: AbortSignal) {
          return new Promise<BrowserVideoResource>((resolve, reject) => {
            requests.push({ uri, token, signal, resolve, reject });
          });
        },
      };
    throw new Error("Unexpected dependency: " + name);
  };
  const source = readFileSync(new URL("./useVideoSource.ts", import.meta.url), "utf8");
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    { module, exports: module.exports, require, AbortController, setTimeout, clearTimeout },
  );
  t.after(() => {
    for (const cleanup of cleanups) cleanup?.();
  });
  return {
    requests,
    render(uri: string, token: string | undefined, enabled = true) {
      cursor = 0;
      assert.ok(module.exports.useVideoSource);
      const result = module.exports.useVideoSource(uri, token, enabled);
      for (const effect of effects.splice(0)) effect();
      return result;
    },
  };
}

test("web video shows loading, releases idle files and fetches again when resumed", async (t) => {
  const { render, requests } = harness(t);
  const uri = "https://preview.example.test/private-video";
  const initial = render(uri, "session");
  assert.equal(initial.source, null);
  assert.equal(initial.loading, true);
  assert.equal(requests.length, 1);
  const first = resource("blob:first");
  requests[0]?.resolve(first);
  await tick();
  assert.equal(render(uri, "session").source?.uri, "blob:first");
  assert.equal(render(uri, "session", false).source, null);
  assert.equal(first.releases, 1);
  const resumed = render(uri, "session");
  assert.equal(resumed.source, null, "a revoked URL must never be reused");
  assert.equal(resumed.loading, true);
  assert.equal(requests.length, 2);
});

test("web video cancels old sessions and discards late responses", async (t) => {
  const { render, requests } = harness(t);
  const uri = "https://preview.example.test/private-video";
  render(uri, "first-session");
  assert.equal(render(uri, "new-session").source, null);
  assert.equal(requests[0]?.signal.aborted, true);
  const old = resource("blob:old-session");
  requests[0]?.resolve(old);
  const next = resource("blob:new-session");
  requests[1]?.resolve(next);
  await tick();
  assert.equal(old.releases, 1);
  assert.equal(render(uri, "new-session").source?.uri, "blob:new-session");
  const publicSource = render("https://preview.example.test/public-video", undefined);
  assert.equal(publicSource.source?.uri, "https://preview.example.test/public-video");
  assert.equal(next.releases, 1);
});

test("web video retry requests the file again after a failed download", async (t) => {
  const { render, requests } = harness(t);
  const uri = "https://preview.example.test/private-video";
  render(uri, "session");
  requests[0]?.reject(new Error("Network error"));
  await tick();
  const failed = render(uri, "session");
  assert.equal(failed.failed, true);
  assert.equal(failed.loading, false);
  failed.retry();
  const retried = render(uri, "session");
  assert.equal(retried.failed, false);
  assert.equal(retried.loading, true);
  assert.equal(requests.length, 2);
  requests[1]?.resolve(resource("blob:retried"));
  await tick();
  assert.equal(render(uri, "session").source?.uri, "blob:retried");
});

test("native video retains Bearer streaming and public web videos do not download privately", (t) => {
  const native = harness(t, "ios");
  const source = native.render("https://api.example.test/video", "session").source;
  assert.equal(source?.headers?.Authorization, "Bearer session");
  assert.equal(native.requests.length, 0);
  const web = harness(t);
  assert.equal(
    web.render("https://api.example.test/public-video", undefined).source?.uri,
    "https://api.example.test/public-video",
  );
  assert.equal(web.requests.length, 0);
  assert.equal(web.render("https://api.example.test/video", "session", false).source, null);
  assert.equal(web.requests.length, 0);
});
