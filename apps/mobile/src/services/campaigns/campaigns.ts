import type { ApiClient } from "../api/client.ts";
import {
  expectShape,
  isRecord,
  isText,
  isOneOf,
  isPageOf,
  isListOf,
  isNullableText,
} from "../api/shape.ts";
import type { ApiError, ApiResult } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
export const CAMPAIGN_KINDS = [
  "RECRUITMENT",
  "RECRUITMENT_DAY",
  "EMPLOYER_BRAND",
  "TRAINING",
  "EMPLOYMENT_EVENT",
] as const;
export const CAMPAIGN_STATUSES = ["DRAFT", "PUBLISHED", "PAUSED", "CLOSED", "REMOVED"] as const;
export interface CampaignCriteria {
  occupationId: string | null;
  cityId: string | null;
  contractTypeId: string | null;
  skillIds: string[];
  minExperienceYears: number | null;
  availableBy: string | null;
}
export interface CampaignInput {
  title: string;
  body: string;
  kind: (typeof CAMPAIGN_KINDS)[number];
  sponsored: boolean;
  endsAt: string;
  action: { kind: "COMPANY" } | { kind: "JOB" | "SPEED_MEETING"; id: string };
  criteria: CampaignCriteria;
}
export const CAMPAIGN_VIDEO_STATUSES = ["PROCESSING", "READY", "FAILED"] as const;
/** Médias facultatifs d'une annonce (CDC §7.5) : image et vidéo verticale, lues par l'API avec la session. */
export interface CampaignMedia {
  image: { mimeType: string; width: number; height: number } | null;
  video: {
    status: (typeof CAMPAIGN_VIDEO_STATUSES)[number];
    durationMs: number;
    width: number;
    height: number;
    /** Streaming adaptatif (HLS) disponible ; absent ou faux : lecture progressive. */
    hasStream?: boolean;
  } | null;
}
export interface Campaign extends Omit<CampaignInput, "action"> {
  id: string;
  company: { id: string; name: string; hasLogo: boolean };
  status: (typeof CAMPAIGN_STATUSES)[number];
  createdAt: string;
  updatedAt: string;
  action: { kind: "COMPANY" | "JOB" | "SPEED_MEETING"; id: string };
  media: CampaignMedia;
}
export interface Metrics {
  impressions: number;
  views: number;
  clicks: number;
  applications: number;
  registrations: number;
  cost: null;
}
export const EMPTY_CRITERIA: CampaignCriteria = {
  occupationId: null,
  cityId: null,
  contractTypeId: null,
  skillIds: [],
  minExperienceYears: null,
  availableBy: null,
};
const integer = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;
function isCampaignMedia(v: unknown): v is CampaignMedia {
  if (!isRecord(v)) return false;
  const image = v["image"];
  const video = v["video"];
  return (
    (image === null ||
      (isRecord(image) &&
        isText(image["mimeType"]) &&
        integer(image["width"]) &&
        integer(image["height"]))) &&
    (video === null ||
      (isRecord(video) &&
        isOneOf(CAMPAIGN_VIDEO_STATUSES, video["status"]) &&
        integer(video["durationMs"]) &&
        integer(video["width"]) &&
        integer(video["height"]) &&
        (video["hasStream"] === undefined || typeof video["hasStream"] === "boolean")))
  );
}
export function isCampaign(v: unknown): v is Campaign {
  if (!isRecord(v) || !isRecord(v["company"]) || !isRecord(v["action"]) || !isRecord(v["criteria"]))
    return false;
  const c = v["criteria"];
  return (
    isText(v["id"]) &&
    isText(v["title"]) &&
    isText(v["body"]) &&
    isOneOf(CAMPAIGN_KINDS, v["kind"]) &&
    isOneOf(CAMPAIGN_STATUSES, v["status"]) &&
    typeof v["sponsored"] === "boolean" &&
    isText(v["endsAt"]) &&
    Number.isFinite(Date.parse(v["endsAt"])) &&
    isText(v["createdAt"]) &&
    isText(v["updatedAt"]) &&
    isCampaignMedia(v["media"]) &&
    isText(v["company"]["id"]) &&
    isText(v["company"]["name"]) &&
    typeof v["company"]["hasLogo"] === "boolean" &&
    isOneOf(["COMPANY", "JOB", "SPEED_MEETING"], v["action"]["kind"]) &&
    isText(v["action"]["id"]) &&
    isNullableText(c["occupationId"]) &&
    isNullableText(c["cityId"]) &&
    isNullableText(c["contractTypeId"]) &&
    isListOf(c["skillIds"], isText) &&
    (c["minExperienceYears"] === null ||
      (integer(c["minExperienceYears"]) && Number(c["minExperienceYears"]) <= 50)) &&
    isNullableText(c["availableBy"])
  );
}
export function isMetrics(v: unknown): v is Metrics {
  return (
    isRecord(v) &&
    ["impressions", "views", "clicks", "applications", "registrations"].every((k) =>
      integer(v[k]),
    ) &&
    v["cost"] === null
  );
}
export function campaignEnd(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const value = new Date(y ?? 0, (m ?? 0) - 1, d ?? 0, h, min);
  if (
    value.getFullYear() !== y ||
    value.getMonth() + 1 !== m ||
    value.getDate() !== d ||
    value.getHours() !== h ||
    value.getMinutes() !== min
  )
    return null;
  return value.toISOString();
}
/** Ajoute un fichier au formulaire : fichier de l'appareil dans l'application, Blob dans les tests Node. */
export type AppendCampaignPart = (form: FormData, field: string, file: PickedFile) => void;
export type CampaignMediaPart = "image" | "video" | "thumbnail";
/** Délai d'envoi d'une vidéo (100 Mo au plus) sur un réseau mobile moyen, comme le CV vidéo. */
const VIDEO_UPLOAD_TIMEOUT_MS = 10 * 60_000;

/** Clés i18n des erreurs de médias d'annonce (catalogue `campaigns.media.errors.*`). */
export type CampaignMediaErrorKey =
  | "campaigns.media.errors.tooLarge"
  | "campaigns.media.errors.unsupported"
  | "campaigns.media.errors.orientation"
  | "campaigns.media.errors.duration"
  | "campaigns.media.errors.invalid"
  | "campaigns.media.errors.draftOnly"
  | "campaigns.media.errors.processing"
  | "campaigns.media.errors.processingFailed"
  | "campaigns.media.errors.uploadInterrupted"
  | "campaigns.media.errors.unavailable"
  | "campaigns.media.errors.sessionExpired"
  | "campaigns.media.errors.unexpected";

/** Erreur de l'API → message ; codes stables uniquement. Coupure pendant un envoi : « envoi interrompu ». */
export function describeCampaignMediaError(error: ApiError): {
  key: CampaignMediaErrorKey;
  sessionExpired: boolean;
} {
  const view = (key: CampaignMediaErrorKey, sessionExpired = false) => ({ key, sessionExpired });
  if (error.kind === "network" || error.kind === "timeout") {
    return view("campaigns.media.errors.uploadInterrupted");
  }
  if (error.kind !== "http") return view("campaigns.media.errors.unexpected");
  const issue = error.problem?.errors?.[0];
  switch (error.status) {
    case 401:
      return view("campaigns.media.errors.sessionExpired", true);
    case 409:
      if (issue?.code === "processing") return view("campaigns.media.errors.processing");
      if (issue?.code === "processing_failed")
        return view("campaigns.media.errors.processingFailed");
      if (issue?.code === "edit_draft_only") return view("campaigns.media.errors.draftOnly");
      return view("campaigns.media.errors.unexpected");
    case 413:
      return view("campaigns.media.errors.tooLarge");
    case 415:
      return view("campaigns.media.errors.unsupported");
    case 422:
      if (issue?.code === "orientation") return view("campaigns.media.errors.orientation");
      if (issue?.code === "duration") return view("campaigns.media.errors.duration");
      return view("campaigns.media.errors.invalid");
    case 400:
      return view("campaigns.media.errors.invalid");
    case 503:
      return view("campaigns.media.errors.unavailable");
    default:
      return view("campaigns.media.errors.unexpected");
  }
}

export function createCampaignsApi(client: ApiClient, appendPart?: AppendCampaignPart) {
  const path = (id: string) => "/v1/recruiter/campaigns/" + encodeURIComponent(id);
  const form = (parts: [string, PickedFile][]) => {
    if (appendPart === undefined) throw new Error("envoi de fichiers indisponible");
    const data = new FormData();
    for (const [field, file] of parts) appendPart(data, field, file);
    return data;
  };
  const one = async (p: Promise<ApiResult<unknown>>) =>
    expectShape(
      await p,
      (v): v is { campaign: Campaign } => isRecord(v) && isCampaign(v["campaign"]),
    );
  const list = async (
    token: string,
    recruiter: boolean,
    cursor: string | null = null,
    companyId?: string,
  ) => {
    const params: Record<string, string> = { limit: "20" };
    if (cursor) params["cursor"] = cursor;
    if (companyId) params["companyId"] = companyId;
    const q = Object.entries(params)
      .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v))
      .join("&");
    return expectShape(
      await client.get("/v1/" + (recruiter ? "recruiter" : "candidate") + "/campaigns?" + q, {
        token,
      }),
      (v): v is { items: Campaign[]; nextCursor: string | null } => isPageOf(v, isCampaign),
    );
  };
  return {
    list,
    get: (token: string, id: string) =>
      one(client.get("/v1/recruiter/campaigns/" + encodeURIComponent(id), { token })),
    save: (token: string, input: CampaignInput, id?: string) =>
      one(
        id
          ? client.put("/v1/recruiter/campaigns/" + encodeURIComponent(id), input, { token })
          : client.post("/v1/recruiter/campaigns", input, { token }),
      ),
    state: (token: string, id: string, status: "PUBLISHED" | "PAUSED" | "CLOSED") =>
      one(
        client.post(
          "/v1/recruiter/campaigns/" + encodeURIComponent(id) + "/status",
          { status },
          { token },
        ),
      ),
    metrics: async (token: string, id: string) =>
      expectShape(
        await client.get("/v1/recruiter/campaigns/" + encodeURIComponent(id) + "/metrics", {
          token,
        }),
        isMetrics,
      ),
    uploadImage: (token: string, id: string, image: PickedFile) =>
      client.upload<undefined>(path(id) + "/image", form([["image", image]]), { token }),
    removeImage: (token: string, id: string) => client.delete(path(id) + "/image", { token }),
    uploadVideo: (token: string, id: string, video: PickedFile, thumbnail: PickedFile) =>
      client.upload<undefined>(
        path(id) + "/video",
        form([
          ["video", video],
          ["thumbnail", thumbnail],
        ]),
        { token, timeoutMs: VIDEO_UPLOAD_TIMEOUT_MS },
      ),
    removeVideo: (token: string, id: string) => client.delete(path(id) + "/video", { token }),
    /**
     * Adresse de lecture authentifiée (en-tête `Authorization`) ; `updatedAt` évite un ancien fichier en cache
     * après remplacement. Recruteur : ses annonces ; candidat : les annonces qui lui sont montrées.
     */
    mediaUrl: (campaign: Campaign, scope: "recruiter" | "candidate", part: CampaignMediaPart) =>
      client.baseUrl === undefined
        ? null
        : client.baseUrl +
          "/v1/" +
          scope +
          "/campaigns/" +
          encodeURIComponent(campaign.id) +
          "/media/" +
          part +
          "?v=" +
          encodeURIComponent(campaign.updatedAt),
    /** Lecture de la vidéo : streaming adaptatif (HLS) s'il existe, sinon fichier progressif. */
    playbackUrl: (campaign: Campaign, scope: "recruiter" | "candidate") =>
      client.baseUrl === undefined
        ? null
        : client.baseUrl +
          "/v1/" +
          scope +
          "/campaigns/" +
          encodeURIComponent(campaign.id) +
          (campaign.media.video?.hasStream === true ? "/media/video/stream.m3u8" : "/media/video") +
          "?v=" +
          encodeURIComponent(campaign.updatedAt),
    event: (token: string, id: string, kind: "IMPRESSION" | "VIEW" | "CLICK") =>
      client.post<undefined>(
        "/v1/candidate/campaigns/" + encodeURIComponent(id) + "/events",
        { kind },
        { token },
      ),
  };
}
