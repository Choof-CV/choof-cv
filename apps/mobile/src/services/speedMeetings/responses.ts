import {
  isListOf,
  isNullableText,
  isNumber,
  isOneOf,
  isPageOf,
  isRecord,
  isText,
} from "../api/shape.ts";
import { isLabelledRef } from "../candidateProfile/responses.ts";
import type { Page } from "../jobs/types.ts";
import { isMatch } from "../matching/responses.ts";
import type { Match } from "../matching/types.ts";
import {
  ATTENDANCES,
  type CandidateSpeedMeeting,
  REGISTRATION_STATUSES,
  type RecruiterRegistration,
  type RecruiterSpeedMeeting,
  SPEED_MEETING_ACCESS,
  SPEED_MEETING_DECISIONS,
  SPEED_MEETING_MODES,
  SPEED_MEETING_STATUSES,
} from "./types.ts";

// Contrôle des réponses 2xx du Speed Meeting (apps/api/src/speed-meetings/speed-meetings.schemas.ts) : statuts,
// modes, accès et décisions exactement ceux de l'API ; forme inattendue → erreur `parse`.

const isNullableRef = (value: unknown) => value === null || isLabelledRef(value);
const isNullableNumber = (value: unknown) => value === null || isNumber(value);
const isDecision = (value: unknown) => value === null || isOneOf(SPEED_MEETING_DECISIONS, value);
const isSlot = (value: unknown) =>
  value === null || (isRecord(value) && isNumber(value["index"]) && isText(value["startsAt"]));

function isBase(value: Record<string, unknown>): boolean {
  const { city, criteria } = value;
  return (
    isText(value["id"]) &&
    isOneOf(SPEED_MEETING_STATUSES, value["status"]) &&
    isText(value["title"]) &&
    isNullableText(value["description"]) &&
    isRecord(city) &&
    isLabelledRef(city) &&
    isText(city["regionId"]) &&
    isOneOf(SPEED_MEETING_MODES, value["mode"]) &&
    isNullableText(value["address"]) &&
    isOneOf(SPEED_MEETING_ACCESS, value["access"]) &&
    typeof value["urgent"] === "boolean" &&
    isText(value["date"]) &&
    isText(value["startTime"]) &&
    isText(value["endTime"]) &&
    isText(value["startsAt"]) &&
    isText(value["endsAt"]) &&
    isNumber(value["interviewMinutes"]) &&
    isNumber(value["places"]) &&
    isNumber(value["placesLeft"]) &&
    isRecord(criteria) &&
    isNullableRef(criteria["occupation"]) &&
    isNullableRef(criteria["region"]) &&
    isNullableNumber(criteria["minExperienceYears"]) &&
    isListOf(criteria["skills"], isLabelledRef) &&
    typeof criteria["availableByEvent"] === "boolean" &&
    isNullableText(value["cancelReason"])
  );
}

function isDashboard(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value["decisions"])) return false;
  const decisions = value["decisions"];
  return (
    [
      "confirmed",
      "waitlisted",
      "invited",
      "declined",
      "cancelled",
      "checkedIn",
      "inInterview",
      "done",
      "noShow",
    ].every((key) => isNumber(value[key])) &&
    SPEED_MEETING_DECISIONS.every((decision) => isNumber(decisions[decision]))
  );
}

export function isRecruiterSpeedMeeting(value: unknown): value is RecruiterSpeedMeeting {
  if (!isRecord(value) || !isBase(value)) return false;
  const { jobOffer, alert } = value;
  return (
    (jobOffer === null ||
      (isRecord(jobOffer) && isText(jobOffer["id"]) && isText(jobOffer["title"]))) &&
    isNullableText(value["visioUrl"]) &&
    isNullableNumber(value["alertReach"]) &&
    (alert === null || (isRecord(alert) && isText(alert["sentAt"]) && isNumber(alert["count"]))) &&
    isDashboard(value["dashboard"]) &&
    (value["removal"] === null ||
      (isRecord(value["removal"]) &&
        isText(value["removal"]["reason"]) &&
        isText(value["removal"]["removedAt"]))) &&
    isNullableText(value["publishedAt"]) &&
    isNullableText(value["openedAt"]) &&
    isNullableText(value["closedAt"]) &&
    isNullableText(value["cancelledAt"]) &&
    isText(value["createdAt"]) &&
    isText(value["updatedAt"])
  );
}

function isCandidateRegistration(value: unknown): boolean {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  const { queue, session } = value;
  return (
    isOneOf(REGISTRATION_STATUSES, value["status"]) &&
    typeof value["invited"] === "boolean" &&
    isSlot(value["slot"]) &&
    isNullableNumber(value["waitlistPosition"]) &&
    isOneOf(ATTENDANCES, value["attendance"]) &&
    isDecision(value["decision"]) &&
    (queue === null ||
      (isRecord(queue) &&
        isNumber(queue["position"]) &&
        isNumber(queue["present"]) &&
        typeof queue["interviewInProgress"] === "boolean")) &&
    (session === null ||
      (isRecord(session) &&
        isNullableText(session["visioUrl"]) &&
        isRecord(session["live"]) &&
        typeof session["live"]["available"] === "boolean" &&
        isNullableText(session["live"]["provider"])))
  );
}

export function isCandidateSpeedMeeting(value: unknown): value is CandidateSpeedMeeting {
  if (!isRecord(value) || !isBase(value)) return false;
  const company = value["company"];
  return (
    isRecord(company) &&
    isText(company["id"]) &&
    isText(company["name"]) &&
    typeof value["eligible"] === "boolean" &&
    isCandidateRegistration(value["registration"])
  );
}

export function isRecruiterRegistration(value: unknown): value is RecruiterRegistration {
  if (!isRecord(value)) return false;
  const candidate = value["candidate"];
  return (
    isText(value["id"]) &&
    isOneOf(REGISTRATION_STATUSES, value["status"]) &&
    typeof value["invited"] === "boolean" &&
    isSlot(value["slot"]) &&
    isNullableNumber(value["waitlistPosition"]) &&
    isOneOf(ATTENDANCES, value["attendance"]) &&
    isDecision(value["decision"]) &&
    isRecord(candidate) &&
    isText(candidate["firstName"]) &&
    isText(candidate["lastName"]) &&
    isNullableText(candidate["headline"]) &&
    isNullableRef(candidate["city"]) &&
    isNumber(candidate["experienceYears"]) &&
    isNullableText(candidate["videoCvId"]) &&
    isNullableText(value["checkedInAt"]) &&
    isNullableText(value["calledAt"]) &&
    isNullableText(value["finishedAt"]) &&
    isNullableText(value["decidedAt"]) &&
    isText(value["createdAt"])
  );
}

export const isRecruiterMeetingResponse = (
  value: unknown,
): value is { speedMeeting: RecruiterSpeedMeeting } =>
  isRecord(value) && isRecruiterSpeedMeeting(value["speedMeeting"]);
export const isCandidateMeetingResponse = (
  value: unknown,
): value is { speedMeeting: CandidateSpeedMeeting } =>
  isRecord(value) && isCandidateSpeedMeeting(value["speedMeeting"]);
export const isRecruiterMeetingsPage = (value: unknown): value is Page<RecruiterSpeedMeeting> =>
  isPageOf(value, isRecruiterSpeedMeeting);
export const isCandidateMeetingsPage = (value: unknown): value is Page<CandidateSpeedMeeting> =>
  isPageOf(value, isCandidateSpeedMeeting);
/** Speed Meetings recommandés : chaque événement avec son score de compatibilité (moteur du §8). */
export const isRecommendedMeetings = (
  value: unknown,
): value is { items: { speedMeeting: CandidateSpeedMeeting; match: Match }[] } =>
  isRecord(value) &&
  isListOf(
    value["items"],
    (item: unknown): item is { speedMeeting: CandidateSpeedMeeting; match: Match } =>
      isRecord(item) && isCandidateSpeedMeeting(item["speedMeeting"]) && isMatch(item["match"]),
  );
/** Inscriptions paginées (curseur opaque). */
export const isRegistrationsPage = (value: unknown): value is Page<RecruiterRegistration> =>
  isPageOf(value, isRecruiterRegistration);
export const isRegistrationResponse = (
  value: unknown,
): value is { registration: RecruiterRegistration } =>
  isRecord(value) && isRecruiterRegistration(value["registration"]);
export const isConsentResponse = (value: unknown): value is { enabled: boolean } =>
  isRecord(value) && typeof value["enabled"] === "boolean";
export const isInvitationsResult = (
  value: unknown,
): value is { invited: number; skipped: { videoCvId: string; reason: string }[] } =>
  isRecord(value) &&
  isNumber(value["invited"]) &&
  isListOf(
    value["skipped"],
    (item): item is { videoCvId: string; reason: string } =>
      isRecord(item) && isText(item["videoCvId"]) && isText(item["reason"]),
  );
