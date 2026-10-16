import type { PickedFile } from "../candidateMedia/types.ts";
import type { ApiError, ApiResult } from "../api/types.ts";
import type { Campaign, CampaignInput, CampaignsApi } from "./campaigns.ts";

export const CAMPAIGN_MEDIA_LIMITS = {
  imageBytes: 5 * 1024 * 1024,
  videoBytes: 100 * 1024 * 1024,
  minDurationMs: 1000,
  maxDurationMs: 90_000,
} as const;
export interface PickedCampaignMedia extends PickedFile {
  kind: "IMAGE" | "VIDEO";
  width: number;
  height: number;
  durationMs: number | null;
  thumbnail: PickedFile | null;
  /** Browser-selected File, kept in memory until the multipart request. */
  browserFile?: Blob;
}
export type CampaignMediaProblem = "type" | "size" | "duration" | "vertical";
/** ImagePicker can preserve the old filename after exporting a different encoding. */
export function campaignFilename(name: string, mimeType: string): string {
  const extension: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
  };
  const suffix = extension[mimeType];
  if (!suffix) return name;
  const base =
    name
      .replace(/\.[^./\\]+$/, "")
      .replace(/[^\p{L}\p{N}._-]/gu, "_")
      .slice(0, 80) || "annonce";
  return base + "." + suffix;
}
export function campaignMediaError(
  error: ApiError,
):
  | "campaigns.media.invalid_file"
  | "campaigns.media.duration"
  | "campaigns.media.dimensions"
  | "campaigns.media.size"
  | "campaigns.media.notReady"
  | "campaigns.media.draftOnly"
  | null {
  if (error.kind !== "http") return null;
  if (error.status === 413) return "campaigns.media.size";
  for (const issue of error.problem?.errors ?? []) {
    if (issue.path === "media" && issue.code === "not_ready") return "campaigns.media.notReady";
    if (issue.path === "status" && issue.code === "edit_draft_only")
      return "campaigns.media.draftOnly";
    if (issue.path !== "file" && issue.path !== "thumbnail") continue;
    if (issue.code === "duration") return "campaigns.media.duration";
    if (issue.code === "vertical_required") return "campaigns.media.dimensions";
    if (issue.code === "too_large") return "campaigns.media.size";
    return "campaigns.media.invalid_file";
  }
  return null;
}
export function checkCampaignMedia(file: PickedCampaignMedia): CampaignMediaProblem | null {
  const allowed =
    file.kind === "IMAGE" ? ["image/jpeg", "image/png"] : ["video/mp4", "video/quicktime"];
  if (!allowed.includes(file.mimeType)) return "type";
  const limit =
    file.kind === "IMAGE" ? CAMPAIGN_MEDIA_LIMITS.imageBytes : CAMPAIGN_MEDIA_LIMITS.videoBytes;
  if (file.size !== null && (!Number.isFinite(file.size) || file.size <= 0 || file.size > limit))
    return "size";
  if (file.width <= 0 || file.height <= 0 || !Number.isFinite(file.width + file.height))
    return "type";
  if (file.kind === "VIDEO") {
    if (Math.abs(file.width / file.height - 9 / 16) > 0.02) return "vertical";
    if (
      file.durationMs === null ||
      !Number.isFinite(file.durationMs) ||
      file.durationMs < CAMPAIGN_MEDIA_LIMITS.minDurationMs ||
      file.durationMs > CAMPAIGN_MEDIA_LIMITS.maxDurationMs + 1000
    )
      return "duration";
  }
  return null;
}

export type CampaignMediaChange =
  { kind: "KEEP" } | { kind: "REMOVE" } | { kind: "UPLOAD"; form: FormData };
/** Counts watched progress only: preparation, buffering, pause, background and large seeks do not count. */
export function createCampaignViewTracker(onView: () => void) {
  let last: number | null = null;
  let played = 0;
  let reported = false;
  return {
    pause() {
      last = null;
    },
    update(currentTime: number, duration: number, active: boolean, playing: boolean) {
      if (!active || !playing) {
        last = null;
        return;
      }
      const delta = last === null ? 0 : currentTime - last;
      last = currentTime;
      if (delta > 0 && delta < 1) played += delta;
      const threshold = duration > 0 ? Math.min(2, duration * 0.8) : 2;
      if (!reported && played >= threshold) {
        reported = true;
        onView();
      }
    },
  };
}
/** Keep the created draft available even when attaching its file fails. Retrying must update this id. */
export async function saveCampaignDraft(
  api: Pick<CampaignsApi, "save" | "uploadMedia" | "removeMedia">,
  token: string,
  input: CampaignInput,
  id: string | undefined,
  media: CampaignMediaChange,
  onDraftSaved: (campaign: Campaign) => void,
): Promise<ApiResult<{ campaign: Campaign }>> {
  const saved = await api.save(token, input, id);
  if (!saved.ok) return saved;
  onDraftSaved(saved.data.campaign);
  if (media.kind === "UPLOAD") return api.uploadMedia(token, saved.data.campaign.id, media.form);
  if (media.kind === "REMOVE") return api.removeMedia(token, saved.data.campaign.id);
  return saved;
}
