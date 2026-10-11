import assert from "node:assert/strict";
import { it } from "node:test";
import { createApiClient } from "../api/client.ts";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import type { ApiError } from "../api/types.ts";
import {
  createCampaignsApi,
  describeCampaignMediaError,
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
  updatedAt: "2026-10-08T00:00:00Z",
  company: { id, name: "Entreprise", hasLogo: false },
  action: { kind: "COMPANY", id },
  criteria: EMPTY_CRITERIA,
  media: { image: null, video: null },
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
it("media: image and vertical video are validated, unknown video status fails closed", () => {
  const media = {
    image: { mimeType: "image/jpeg", width: 800, height: 600 },
    video: { status: "READY", durationMs: 45000, width: 1080, height: 1920 },
  };
  assert.equal(isCampaign({ ...campaign, media }), true);
  assert.equal(
    isCampaign({ ...campaign, media: { ...media, video: { ...media.video, status: "LIVE" } } }),
    false,
  );
  assert.equal(
    isCampaign({
      ...campaign,
      media: { image: { mimeType: "image/jpeg", width: -1, height: 1 }, video: null },
    }),
    false,
  );
  const withoutMedia: Record<string, unknown> = { ...campaign };
  delete withoutMedia["media"];
  assert.equal(isCampaign(withoutMedia), false);
});
it("media: uploads are multipart on the recruiter routes; reading addresses carry a cache version", async () => {
  const requests: { method: string; url: string; fields: string[]; timeout: boolean }[] = [];
  const api = createCampaignsApi(
    createApiClient({
      baseUrl: "http://localhost",
      fetch: async (url, init) => {
        const body = init?.body;
        requests.push({
          method: init?.method ?? "GET",
          url: String(url),
          fields: body instanceof FormData ? [...body.keys()] : [],
          timeout: init?.signal !== undefined,
        });
        return new Response(null, { status: 204 });
      },
    }),
    (form, field, file) => form.append(field, new Blob(["x"], { type: file.mimeType }), file.name),
  );
  const file = (name: string, mimeType: string) => ({
    uri: "file:///" + name,
    name,
    mimeType,
    size: 1,
  });
  assert.equal((await api.uploadImage("session", id, file("a.jpg", "image/jpeg"))).ok, true);
  assert.equal(
    (await api.uploadVideo("session", id, file("v.mp4", "video/mp4"), file("t.jpg", "image/jpeg")))
      .ok,
    true,
  );
  assert.equal((await api.removeImage("session", id)).ok, true);
  assert.equal((await api.removeVideo("session", id)).ok, true);
  assert.deepEqual(
    requests.map((r) => [r.method, new URL(r.url).pathname, r.fields]),
    [
      ["PUT", `/v1/recruiter/campaigns/${id}/image`, ["image"]],
      ["PUT", `/v1/recruiter/campaigns/${id}/video`, ["video", "thumbnail"]],
      ["DELETE", `/v1/recruiter/campaigns/${id}/image`, []],
      ["DELETE", `/v1/recruiter/campaigns/${id}/video`, []],
    ],
  );
  const url = new URL(
    api.mediaUrl(campaign as Parameters<typeof api.mediaUrl>[0], "candidate", "video") ?? "",
  );
  assert.equal(url.pathname, `/v1/candidate/campaigns/${id}/media/video`);
  assert.equal(url.searchParams.get("v"), campaign.updatedAt);
  // Lecture : streaming adaptatif quand il existe, sinon vidéo progressive.
  const base = campaign as Parameters<typeof api.playbackUrl>[0];
  const playing = (hasStream: boolean | undefined) =>
    new URL(
      api.playbackUrl(
        {
          ...base,
          media: {
            image: null,
            video: { status: "READY", durationMs: 1, width: 9, height: 16, hasStream },
          },
        },
        "candidate",
      ) ?? "",
    ).pathname;
  assert.equal(playing(true), `/v1/candidate/campaigns/${id}/media/video/stream.m3u8`);
  assert.equal(playing(undefined), `/v1/candidate/campaigns/${id}/media/video`);
});
it("media: errors give a clear message, publication blocked while the video is processed", () => {
  const http = (status: number, code?: string): ApiError => ({
    kind: "http",
    status,
    problem: {
      type: "x",
      title: "x",
      status,
      code: "X",
      errors: code === undefined ? [] : [{ path: "video", code }],
    },
  });
  assert.equal(
    describeCampaignMediaError({ kind: "network", message: "x" }).key,
    "campaigns.media.errors.uploadInterrupted",
  );
  assert.equal(
    describeCampaignMediaError(http(409, "processing")).key,
    "campaigns.media.errors.processing",
  );
  assert.equal(
    describeCampaignMediaError(http(409, "processing_failed")).key,
    "campaigns.media.errors.processingFailed",
  );
  assert.equal(
    describeCampaignMediaError(http(409, "edit_draft_only")).key,
    "campaigns.media.errors.draftOnly",
  );
  assert.equal(
    describeCampaignMediaError(http(422, "orientation")).key,
    "campaigns.media.errors.orientation",
  );
  assert.equal(describeCampaignMediaError(http(413)).key, "campaigns.media.errors.tooLarge");
  assert.equal(describeCampaignMediaError(http(415)).key, "campaigns.media.errors.unsupported");
  assert.deepEqual(describeCampaignMediaError(http(401)), {
    key: "campaigns.media.errors.sessionExpired",
    sessionExpired: true,
  });
  const keys = new Set(flattenKeys(fr));
  for (const key of [
    "campaigns.media.title",
    "campaigns.media.videoStatus.PROCESSING",
    "campaigns.media.errors.processing",
    "campaigns.media.errors.pickerFailed",
  ])
    assert.ok(keys.has(key), key);
});
