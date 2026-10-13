import type { ApiClient } from "../api/client.ts";
import {
  expectShape,
  isListOf,
  isNullableText,
  isNumber,
  isOneOf,
  isRecord,
  isText,
} from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import { isLabelledRef } from "../candidateProfile/responses.ts";
import type { LabelledRef } from "../candidateProfile/types.ts";
import { isCityRef, isJobSummary } from "../jobs/responses.ts";
import type { JobSummary } from "../jobs/types.ts";
import { COMPANY_SIZES, type CompanySize } from "../recruiter/types.ts";
import {
  SPEED_MEETING_ACCESS,
  SPEED_MEETING_MODES,
  SPEED_MEETING_STATUSES,
  type SpeedMeetingAccess,
  type SpeedMeetingMode,
  type SpeedMeetingStatus,
} from "../speedMeetings/types.ts";

// Espace de l'entreprise vu par le candidat (CDC §7.1, §9.4) : `GET /v1/candidate/companies/{id}`
// (apps/api/src/company-space/*). Jamais le représentant ni ses coordonnées.

export interface CompanySpaceEvent {
  id: string;
  status: SpeedMeetingStatus;
  title: string;
  urgent: boolean;
  mode: SpeedMeetingMode;
  access: SpeedMeetingAccess;
  city: LabelledRef & { regionId: string };
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  places: number;
  placesLeft: number;
}

export interface CompanySpace {
  id: string;
  name: string;
  sector: LabelledRef | null;
  city: (LabelledRef & { regionId: string }) | null;
  sizeRange: CompanySize | null;
  description: string | null;
  websiteUrl: string | null;
  socialUrls: string[];
  /** Vérifiée par l'administration (§7.1). */
  verified: boolean;
  logo: { mimeType: string; width: number; height: number; updatedAt: string } | null;
  jobs: { total: number; items: JobSummary[] };
  speedMeetings: { total: number; items: CompanySpaceEvent[] };
}

function isEvent(value: unknown): value is CompanySpaceEvent {
  if (!isRecord(value)) return false;
  const city = value["city"];
  return (
    isText(value["id"]) &&
    isOneOf(SPEED_MEETING_STATUSES, value["status"]) &&
    isText(value["title"]) &&
    typeof value["urgent"] === "boolean" &&
    isOneOf(SPEED_MEETING_MODES, value["mode"]) &&
    isOneOf(SPEED_MEETING_ACCESS, value["access"]) &&
    isRecord(city) &&
    isLabelledRef(city) &&
    isText(city["regionId"]) &&
    isText(value["date"]) &&
    isText(value["startTime"]) &&
    isText(value["endTime"]) &&
    isText(value["startsAt"]) &&
    isNumber(value["places"]) &&
    isNumber(value["placesLeft"])
  );
}

export function isCompanySpace(value: unknown): value is CompanySpace {
  if (!isRecord(value)) return false;
  const { logo, jobs, speedMeetings } = value;
  return (
    isText(value["id"]) &&
    isText(value["name"]) &&
    (value["sector"] === null || isLabelledRef(value["sector"])) &&
    isCityRef(value["city"]) &&
    (value["sizeRange"] === null || isOneOf(COMPANY_SIZES, value["sizeRange"])) &&
    isNullableText(value["description"]) &&
    isNullableText(value["websiteUrl"]) &&
    isListOf(value["socialUrls"], isText) &&
    typeof value["verified"] === "boolean" &&
    (logo === null ||
      (isRecord(logo) &&
        isText(logo["mimeType"]) &&
        isNumber(logo["width"]) &&
        isNumber(logo["height"]) &&
        isText(logo["updatedAt"]))) &&
    isRecord(jobs) &&
    isNumber(jobs["total"]) &&
    isListOf(jobs["items"], isJobSummary) &&
    isRecord(speedMeetings) &&
    isNumber(speedMeetings["total"]) &&
    isListOf(speedMeetings["items"], isEvent)
  );
}

const isResponse = (value: unknown): value is { company: CompanySpace } =>
  isRecord(value) && isCompanySpace(value["company"]);

/** Espace de l'entreprise (session CANDIDAT) : refusée, restreinte, bloquée ou inconnue → 404 de l'API. */
export function createCompanySpaceApi(client: ApiClient) {
  const id = (value: string) => encodeURIComponent(value);
  return {
    get: async (token: string, companyId: string): Promise<ApiResult<{ company: CompanySpace }>> =>
      expectShape(
        await client.get(`/v1/candidate/companies/${id(companyId)}`, { token }),
        isResponse,
      ),
    /** Logo (lecture authentifiée), versionné par sa date de mise à jour. */
    logoUrl: (company: Pick<CompanySpace, "id" | "logo">) =>
      client.baseUrl === undefined || company.logo === null
        ? null
        : `${client.baseUrl}/v1/candidate/companies/${id(company.id)}/logo?v=${encodeURIComponent(company.logo.updatedAt)}`,
  };
}

export type CompanySpaceApi = ReturnType<typeof createCompanySpaceApi>;
