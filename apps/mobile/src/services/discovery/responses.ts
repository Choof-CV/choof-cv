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
import { AVAILABILITIES, WORK_TYPES } from "../candidateProfile/types.ts";
import { LANGUAGE_LEVELS } from "../candidateSections/types.ts";
import type { Page } from "../jobs/types.ts";
import type {
  CandidateFavorite,
  DismissedCandidate,
  DiscoveryCandidate,
  DiscoveryCandidateDetail,
} from "./types.ts";

// Contrôle des réponses 2xx de `/v1/recruiter/candidates` et `/v1/recruiter/candidate-favorites`
// (apps/api/src/recruiter/recruiter-discovery.schemas.ts). Seuls les champs autorisés par l'API sont lus.

const isNullableInt = (value: unknown): value is number | null => value === null || isNumber(value);

function isVideo(value: unknown): boolean {
  return (
    isRecord(value) &&
    isText(value["title"]) &&
    isNumber(value["durationMs"]) &&
    isNumber(value["width"]) &&
    isNumber(value["height"]) &&
    (value["hasStream"] === undefined || typeof value["hasStream"] === "boolean") &&
    (value["hasSubtitles"] === undefined || typeof value["hasSubtitles"] === "boolean") &&
    (value["occupation"] === null || isLabelledRef(value["occupation"])) &&
    isListOf(value["skills"], isLabelledRef) &&
    isText(value["publishedAt"])
  );
}

function isLanguage(value: unknown): boolean {
  return (
    isRecord(value) && isLabelledRef(value["language"]) && isOneOf(LANGUAGE_LEVELS, value["level"])
  );
}

function isCandidateSummary(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const city = value["city"];
  return (
    isText(value["firstName"]) &&
    isText(value["lastName"]) &&
    isNullableText(value["headline"]) &&
    (city === null || (isRecord(city) && isLabelledRef(city) && isText(city["regionId"]))) &&
    isListOf(value["mobilityRegions"], isLabelledRef) &&
    (value["availability"] === null || isOneOf(AVAILABILITIES, value["availability"])) &&
    isNullableText(value["availableFrom"]) &&
    Array.isArray(value["workTypes"]) &&
    value["workTypes"].every((item) => isOneOf(WORK_TYPES, item)) &&
    isNumber(value["experienceYears"]) &&
    isListOf(value["skills"], isLabelledRef) &&
    Array.isArray(value["languages"]) &&
    value["languages"].every(isLanguage) &&
    typeof value["hasPhoto"] === "boolean"
  );
}

export function isDiscoveryCandidate(value: unknown): value is DiscoveryCandidate {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    isVideo(value["video"]) &&
    isCandidateSummary(value["candidate"]) &&
    typeof value["isFavorite"] === "boolean"
  );
}

function isExperience(value: unknown): boolean {
  return (
    isRecord(value) &&
    isText(value["jobTitle"]) &&
    isNullableText(value["companyName"]) &&
    isText(value["startMonth"]) &&
    isNullableText(value["endMonth"]) &&
    typeof value["isCurrent"] === "boolean" &&
    isNullableText(value["description"])
  );
}

function isEducation(value: unknown): boolean {
  return (
    isRecord(value) &&
    isOneOf(["DEGREE", "CERTIFICATION"], value["kind"]) &&
    isText(value["title"]) &&
    isNullableText(value["institution"]) &&
    (value["educationLevel"] === null || isLabelledRef(value["educationLevel"])) &&
    isNullableInt(value["startYear"]) &&
    isNullableInt(value["endYear"])
  );
}

export function isCandidateDetailResponse(
  value: unknown,
): value is { candidate: DiscoveryCandidateDetail } {
  if (!isRecord(value)) return false;
  const candidate = value["candidate"];
  if (!isRecord(candidate) || !isDiscoveryCandidate(candidate)) return false;
  const experiences = candidate["experiences"];
  const educations = candidate["educations"];
  return (
    Array.isArray(experiences) &&
    experiences.every(isExperience) &&
    Array.isArray(educations) &&
    educations.every(isEducation)
  );
}

export function isDiscoveryPage(value: unknown): value is Page<DiscoveryCandidate> {
  return isPageOf(value, isDiscoveryCandidate);
}

function isFavoriteItem(value: unknown): value is CandidateFavorite {
  return (
    isRecord(value) && isDiscoveryCandidate(value["candidate"]) && isText(value["favoritedAt"])
  );
}

export function isFavoritesPage(value: unknown): value is Page<CandidateFavorite> {
  return isPageOf(value, isFavoriteItem);
}

export function isDismissalsPage(value: unknown): value is Page<DismissedCandidate> {
  return isPageOf(
    value,
    (item): item is DismissedCandidate =>
      isRecord(item) && isDiscoveryCandidate(item["candidate"]) && isText(item["dismissedAt"]),
  );
}

export function isFavoriteAdded(
  value: unknown,
): value is { favorite: { videoCvId: string; createdAt: string } } {
  return (
    isRecord(value) &&
    isRecord(value["favorite"]) &&
    isText(value["favorite"]["videoCvId"]) &&
    isText(value["favorite"]["createdAt"])
  );
}
