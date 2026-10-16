import assert from "node:assert/strict";
import { it } from "node:test";
import { createApiClient } from "../api/client.ts";
import { createTalentsApi, isPublicTalent } from "./talentsApi.ts";

const item = {
  id: "video",
  firstName: "Test",
  title: "Presentation",
  occupation: null,
  city: null,
  durationMs: 45000,
  width: 1920,
  height: 1080,
};
it("visitor requests have no authentication and use the public media route", async () => {
  const requests: { url: string; headers: Headers }[] = [];
  const api = createTalentsApi(
    createApiClient({
      baseUrl: "http://127.0.0.1:3000",
      fetch: async (input, init) => {
        requests.push({ url: String(input), headers: new Headers(init?.headers) });
        return new Response(JSON.stringify({ items: [item], nextCursor: null }), {
          headers: { "Content-Type": "application/json" },
        });
      },
    }),
  );
  assert.equal((await api.search()).ok, true);
  assert.equal((await api.search("next+/=")).ok, true);
  assert.equal(requests[0]?.url, "http://127.0.0.1:3000/v1/talents?limit=20");
  assert.equal(requests[1]?.url, "http://127.0.0.1:3000/v1/talents?limit=20&cursor=next%2B%2F%3D");
  assert.ok(requests.every((request) => !request.headers.has("Authorization")));
  assert.equal(api.videoUrl("a/b"), "http://127.0.0.1:3000/v1/talents/a%2Fb/video");
});
it("visitor responses support every aspect ratio and reject malformed media", async () => {
  for (const [width, height] of [
    [1080, 1920],
    [1920, 1080],
    [1080, 1080],
  ]) {
    assert.equal(isPublicTalent({ ...item, width, height }), true);
  }
  assert.equal(isPublicTalent({ ...item, width: 0 }), false);
  assert.equal(isPublicTalent({ ...item, durationMs: null }), false);
  assert.equal(isPublicTalent({ ...item, firstName: undefined }), false);
  const api = createTalentsApi(
    createApiClient({
      baseUrl: "http://127.0.0.1:3000",
      fetch: async () =>
        new Response(JSON.stringify({ items: [{ ...item, height: 0 }], nextCursor: null }), {
          headers: { "Content-Type": "application/json" },
        }),
    }),
  );
  const result = await api.search();
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.error.kind, "parse");
});
