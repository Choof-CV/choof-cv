import type { ApiClient } from "../api/client.ts";
import { apiClient } from "../api/index.ts";
import {
  expectShape,
  isRecord,
  isText,
  isOneOf,
  isPageOf,
  isListOf,
  isNullableText,
} from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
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
export interface Campaign extends Omit<CampaignInput, "action"> {
  id: string;
  company: { id: string; name: string; hasLogo: boolean };
  status: (typeof CAMPAIGN_STATUSES)[number];
  createdAt: string;
  action: { kind: "COMPANY" | "JOB" | "SPEED_MEETING"; id: string };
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
export function createCampaignsApi(client: ApiClient) {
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
    event: (token: string, id: string, kind: "IMPRESSION" | "VIEW" | "CLICK") =>
      client.post<undefined>(
        "/v1/candidate/campaigns/" + encodeURIComponent(id) + "/events",
        { kind },
        { token },
      ),
  };
}
export const campaignsApi = createCampaignsApi(apiClient);
