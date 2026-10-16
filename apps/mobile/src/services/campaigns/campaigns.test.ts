import assert from "node:assert/strict";
import { it } from "node:test";
import { createApiClient } from "../api/client.ts";
import {
  createCampaignsApi,
  isCampaign,
  isMetrics,
  campaignEnd,
  EMPTY_CRITERIA,
} from "./campaigns.ts";
const id = "00000000-0000-4000-8000-000000000001";
const campaign = {
  id,
  title: "Annonce test",
  body: "Recrutement",
  kind: "RECRUITMENT",
  sponsored: true,
  status: "PUBLISHED",
  endsAt: "2030-01-01T12:00:00Z",
  createdAt: "2026-10-07T00:00:00Z",
  company: { id, name: "Entreprise", hasLogo: false },
  action: { kind: "COMPANY", id },
  criteria: EMPTY_CRITERIA,
  media: null,
};
it("validates campaign disclosure, action, status and professional criteria", () => {
  assert.equal(isCampaign(campaign), true);
  for (const patch of [
    { sponsored: "true" },
    { status: "unknown" },
    { action: { kind: "PAY", id } },
    { criteria: { ...EMPTY_CRITERIA, minExperienceYears: -1 } },
    { endsAt: "bad" },
  ])
    assert.equal(isCampaign({ ...campaign, ...patch }), false);
});
it("accepts finite integer metrics with no invented billing amount", () => {
  const m = { impressions: 1, views: 0, clicks: 0, applications: 0, registrations: 0, cost: null };
  assert.equal(isMetrics(m), true);
  assert.equal(isMetrics({ ...m, views: -1 }), false);
  assert.equal(isMetrics({ ...m, views: 1.5 }), false);
  assert.equal(isMetrics({ ...m, cost: 0 }), false);
});
it("expiry input rejects invalid calendar dates and times", () => {
  assert.equal(campaignEnd("2026-02-30", "18:00"), null);
  assert.equal(campaignEnd("2026-10-07", "24:00"), null);
  assert.equal(campaignEnd("2026-10-07", "18:60"), null);
  const end = campaignEnd("2026-10-07", "18:00");
  assert.ok(end);
  const d = new Date(end);
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 9);
  assert.equal(d.getDate(), 7);
  assert.equal(d.getHours(), 18);
});
it("API uses authenticated role routes and preserves paging and company filters", async () => {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const api = createCampaignsApi(
    createApiClient({
      baseUrl: "http://localhost",
      fetch: async (url, init) => {
        requests.push({ url: String(url), init });
        return new Response(JSON.stringify({ items: [campaign], nextCursor: null }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    }),
  );
  assert.equal((await api.list("session", false, "next", id)).ok, true);
  assert.equal((await api.list("session", true)).ok, true);
  const first = new URL(requests[0]?.url ?? "");
  assert.equal(first.pathname, "/v1/candidate/campaigns");
  assert.equal(first.searchParams.get("cursor"), "next");
  assert.equal(first.searchParams.get("companyId"), id);
  assert.equal(new Headers(requests[0]?.init?.headers).get("Authorization"), "Bearer session");
  assert.equal(new URL(requests[1]?.url ?? "").pathname, "/v1/recruiter/campaigns");
});
it("unexpected campaign data fails closed instead of being shown", async () => {
  const api = createCampaignsApi(
    createApiClient({
      baseUrl: "http://localhost",
      fetch: async () =>
        new Response(
          JSON.stringify({ items: [{ ...campaign, sponsored: null }], nextCursor: null }),
          { status: 200 },
        ),
    }),
  );
  const r = await api.list("session", false);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error.kind, "parse");
});
it("impressions, reads and clicks are explicit separate events", async () => {
  const events: unknown[] = [];
  const api = createCampaignsApi(
    createApiClient({
      baseUrl: "http://localhost",
      fetch: async (_url, init) => {
        events.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      },
    }),
  );
  for (const kind of ["IMPRESSION", "VIEW", "CLICK"] as const)
    assert.equal((await api.event("session", id, kind)).ok, true);
  assert.deepEqual(events, [{ kind: "IMPRESSION" }, { kind: "VIEW" }, { kind: "CLICK" }]);
});
it("media metadata is mandatory, bounded and has known lifecycle states", () => {
  const media = {
    kind: "VIDEO",
    status: "PROCESSING",
    mimeType: "video/mp4",
    sizeBytes: 200,
    width: 720,
    height: 1280,
    durationMs: 1000,
    hasThumbnail: true,
    updatedAt: "2026-10-15T12:00:00Z",
  };
  assert.equal(isCampaign({ ...campaign, media }), true);
  assert.equal(
    isCampaign({
      ...campaign,
      media: { ...media, kind: "IMAGE", mimeType: "image/png", durationMs: null, status: "READY" },
    }),
    true,
  );
  for (const patch of [
    { status: "PUBLISHED" },
    { sizeBytes: 0 },
    { width: 0 },
    { height: -1 },
    { durationMs: null },
    { updatedAt: "bad" },
    { hasThumbnail: "yes" },
  ])
    assert.equal(isCampaign({ ...campaign, media: { ...media, ...patch } }), false);
  assert.equal(isCampaign({ ...campaign, media: undefined }), false);
});
it("uploads and removes media on authenticated draft routes without tokens in URLs", async () => {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const api = createCampaignsApi(
    createApiClient({
      baseUrl: "http://localhost",
      fetch: async (url, init) => {
        requests.push({ url: String(url), init });
        return new Response(JSON.stringify({ campaign }), { status: 200 });
      },
    }),
  );
  const form = new FormData();
  form.append("file", new Blob(["image"], { type: "image/png" }), "annonce.png");
  assert.equal((await api.uploadMedia("secret-session", id, form)).ok, true);
  assert.equal((await api.removeMedia("secret-session", id)).ok, true);
  assert.equal(requests[0]?.init?.method, "PUT");
  assert.equal(requests[0]?.init?.body, form);
  assert.equal(new Headers(requests[0]?.init?.headers).get("Content-Type"), null);
  assert.equal(requests[1]?.init?.method, "DELETE");
  for (const request of requests) {
    assert.equal(new Headers(request.init?.headers).get("Authorization"), "Bearer secret-session");
    assert.equal(request.url.includes("secret-session"), false);
    assert.ok(request.url.endsWith("/" + id + "/media"));
  }
  assert.equal(
    api.mediaUrl("candidate", id),
    "http://localhost/v1/candidate/campaigns/" + id + "/media/content",
  );
  assert.equal(
    api.mediaUrl("recruiter", id, "thumbnail"),
    "http://localhost/v1/recruiter/campaigns/" + id + "/media/thumbnail",
  );
  const version = "2026-10-15T15:12:13.123+00:00";
  const versioned = new URL(api.mediaUrl("candidate", id, "content", version) ?? "");
  assert.equal(versioned.pathname, "/v1/candidate/campaigns/" + id + "/media/content");
  assert.equal(versioned.searchParams.get("v"), version);
  assert.equal(versioned.searchParams.size, 1);
  assert.equal(versioned.href.includes("secret-session"), false);
  assert.notEqual(
    api.mediaUrl("candidate", id, "content", version),
    api.mediaUrl("candidate", id, "content", "2026-10-15T15:12:14.123+00:00"),
  );
});
