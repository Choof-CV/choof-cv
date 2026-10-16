import assert from "node:assert/strict";
import { it } from "node:test";
import { loadCampaignImage } from "./authenticatedImage.ts";
it("loads a protected image with a header and releases its browser URL", async (t) => {
  const url = "https://example.test/v1/candidate/campaigns/id/media/content";
  let requested = "";
  let options: RequestInit | undefined;
  t.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
    requested = String(input);
    options = init;
    return new Response(new Blob(["image"], { type: "image/png" }), { status: 200 });
  });
  const resource = await loadCampaignImage(url, "private-session", new AbortController().signal);
  assert.equal(requested, url);
  assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer private-session");
  assert.equal(options?.cache, "no-store");
  assert.equal(options?.redirect, "error");
  assert.match(resource.uri ?? "", /^blob:/);
  resource.release();
  assert.equal(resource.uri, null);
  resource.release();
});
it("rejects non-image payloads, empty images and cancelled requests", async (t) => {
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(new Blob(["video"], { type: "video/mp4" })),
  );
  await assert.rejects(
    loadCampaignImage("https://example.test/image", "session", new AbortController().signal),
    /Invalid campaign image/,
  );
  fetch.mock.mockImplementation(async () => new Response(new Blob([], { type: "image/png" })));
  await assert.rejects(
    loadCampaignImage("https://example.test/image", "session", new AbortController().signal),
    /Invalid campaign image/,
  );
  fetch.mock.mockImplementation(
    async () => new Response(new Blob(["image"], { type: "image/png" })),
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    loadCampaignImage("https://example.test/image", "session", controller.signal),
    /cancelled/,
  );
});
