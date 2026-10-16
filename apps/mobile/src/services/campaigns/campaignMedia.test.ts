import assert from "node:assert/strict";
import { it } from "node:test";
import { createApiClient } from "../api/client.ts";
import { createCampaignsApi, EMPTY_CRITERIA, type CampaignInput } from "./campaigns.ts";
import {
  CAMPAIGN_MEDIA_LIMITS,
  campaignMediaError,
  campaignFilename,
  checkCampaignMedia,
  createCampaignViewTracker,
  saveCampaignDraft,
  type PickedCampaignMedia,
} from "./campaignMedia.ts";
const image: PickedCampaignMedia = {
  kind: "IMAGE",
  uri: "file:///image.png",
  name: "image.png",
  mimeType: "image/png",
  size: 50,
  width: 800,
  height: 600,
  durationMs: null,
  thumbnail: null,
};
const video: PickedCampaignMedia = {
  ...image,
  kind: "VIDEO",
  name: "video.mp4",
  mimeType: "video/mp4",
  width: 720,
  height: 1280,
  durationMs: 1000,
};
it("uses the actual exported encoding for multipart filenames", () => {
  assert.equal(campaignFilename("photo.HEIC", "image/jpeg"), "photo.jpg");
  assert.equal(campaignFilename("annonce", "image/png"), "annonce.png");
  assert.equal(campaignFilename("video.MOV", "video/mp4"), "video.mp4");
  assert.equal(
    campaignFilename("vidéo recrutement.mp4", "video/quicktime"),
    "vidéo_recrutement.mov",
  );
});
it("checks size, MIME, real dimensions, duration and vertical video before uploading", () => {
  assert.equal(checkCampaignMedia(image), null);
  assert.equal(checkCampaignMedia(video), null);
  assert.equal(checkCampaignMedia({ ...image, mimeType: "image/webp" }), "type");
  assert.equal(
    checkCampaignMedia({ ...image, size: CAMPAIGN_MEDIA_LIMITS.imageBytes + 1 }),
    "size",
  );
  assert.equal(
    checkCampaignMedia({ ...video, size: CAMPAIGN_MEDIA_LIMITS.videoBytes + 1 }),
    "size",
  );
  assert.equal(checkCampaignMedia({ ...video, width: 1280, height: 720 }), "vertical");
  for (const durationMs of [null, 999, 91_001, NaN])
    assert.equal(checkCampaignMedia({ ...video, durationMs }), "duration");
  assert.equal(checkCampaignMedia({ ...video, durationMs: 91_000 }), null);
  assert.equal(checkCampaignMedia({ ...image, width: 0 }), "type");
});
it("failed file upload preserves the created draft id and retries without duplicate creation", async () => {
  const input: CampaignInput = {
    title: "Annonce",
    body: "Recrutement",
    kind: "RECRUITMENT",
    sponsored: false,
    endsAt: "2030-01-01T12:00:00Z",
    action: { kind: "COMPANY" },
    criteria: EMPTY_CRITERIA,
  };
  const campaign = {
    ...input,
    id: "saved-id",
    status: "DRAFT",
    createdAt: "2026-10-15T12:00:00Z",
    company: { id: "company", name: "Entreprise", hasLogo: false },
    action: { kind: "COMPANY", id: "company" },
    media: null,
  };
  const calls: string[] = [];
  let attempts = 0;
  let savedId: string | undefined;
  const api = createCampaignsApi(
    createApiClient({
      baseUrl: "http://localhost",
      fetch: async (url, init) => {
        const path = new URL(String(url)).pathname;
        calls.push(String(init?.method) + " " + path);
        if (path.endsWith("/media")) {
          assert.equal(savedId, "saved-id");
          attempts++;
          if (attempts === 1)
            return new Response(JSON.stringify({ status: 503, code: "STORAGE_UNAVAILABLE" }), {
              status: 503,
            });
        }
        return new Response(JSON.stringify({ campaign }), { status: 200 });
      },
    }),
  );
  const form = new FormData();
  const remember = (c: { id: string }) => {
    savedId = c.id;
  };
  const first = await saveCampaignDraft(
    api,
    "session",
    input,
    savedId,
    { kind: "UPLOAD", form },
    remember,
  );
  assert.equal(first.ok, false);
  assert.equal(savedId, "saved-id");
  const retry = await saveCampaignDraft(
    api,
    "session",
    input,
    savedId,
    { kind: "UPLOAD", form },
    remember,
  );
  assert.equal(retry.ok, true);
  assert.deepEqual(calls, [
    "POST /v1/recruiter/campaigns",
    "PUT /v1/recruiter/campaigns/saved-id/media",
    "PUT /v1/recruiter/campaigns/saved-id",
    "PUT /v1/recruiter/campaigns/saved-id/media",
  ]);
});
it("distinguishes processing, invalid formats and read-only media errors", () => {
  const error = (path: string, code: string) => ({
    kind: "http" as const,
    status: 409,
    problem: {
      status: 409,
      type: "about:blank",
      title: "",
      code: "CONFLICT",
      errors: [{ path, code }],
    },
  });
  assert.equal(campaignMediaError(error("media", "not_ready")), "campaigns.media.notReady");
  assert.equal(
    campaignMediaError(error("file", "vertical_required")),
    "campaigns.media.dimensions",
  );
  assert.equal(campaignMediaError(error("file", "duration")), "campaigns.media.duration");
  assert.equal(campaignMediaError(error("thumbnail", "required")), "campaigns.media.invalid_file");
  assert.equal(campaignMediaError(error("status", "edit_draft_only")), "campaigns.media.draftOnly");
});
it("video views require actual visible playback and include one-second clips", () => {
  let views = 0;
  const tracker = createCampaignViewTracker(() => views++);
  tracker.update(0, 30, true, false);
  tracker.update(5, 30, false, true);
  tracker.update(10, 30, true, true);
  tracker.update(20, 30, true, true);
  assert.equal(views, 0);
  for (let time = 20.25; time <= 22.5; time += 0.25) tracker.update(time, 30, true, true);
  assert.equal(views, 1);
  tracker.update(22.75, 30, true, true);
  assert.equal(views, 1);
  let short = 0;
  const clip = createCampaignViewTracker(() => short++);
  for (let time = 0; time <= 1; time += 0.25) clip.update(time, 1, true, true);
  assert.equal(short, 1);
  let paused = 0;
  const stopped = createCampaignViewTracker(() => paused++);
  stopped.update(0, 30, true, true);
  stopped.pause();
  stopped.update(25, 30, true, true);
  assert.equal(paused, 0);
});
