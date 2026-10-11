import { isSubtitles } from "../videoCv/subtitles.ts";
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
import { AVAILABILITIES } from "../candidateProfile/types.ts";
import { LANGUAGE_LEVELS } from "../candidateSections/types.ts";
import { isCityRef, isCriterion, isHistoryStep, isLanguageCriterion } from "../jobs/responses.ts";
import { APPLICATION_STATUSES, type Page } from "../jobs/types.ts";
import {
  COMPANY_SIZES,
  type Company,
  JOB_OFFER_STATUSES,
  RECRUITER_STATUSES,
  type ReceivedApplication,
  type ReceivedApplicationDetail,
  type RecruiterJob,
  VERIFICATION_STATUSES,
} from "./types.ts";

// Contrôle des réponses 2xx de `/v1/recruiter/company` (apps/api/src/recruiter/company.schemas.ts) : le statut
// de vérification affiché est exactement celui de l'API, jamais supposé.

export function isCompany(value: unknown): value is Company {
  if (!isRecord(value)) return false;
  const { city, logo, representative, publication } = value;
  return (
    isText(value["id"]) &&
    isText(value["name"]) &&
    (value["sector"] === null || isLabelledRef(value["sector"])) &&
    (city === null || (isRecord(city) && isLabelledRef(city) && isText(city["regionId"]))) &&
    (value["sizeRange"] === null || isOneOf(COMPANY_SIZES, value["sizeRange"])) &&
    isNullableText(value["description"]) &&
    isNullableText(value["websiteUrl"]) &&
    isListOf(value["socialUrls"], isText) &&
    (logo === null ||
      (isRecord(logo) &&
        isText(logo["mimeType"]) &&
        isNumber(logo["width"]) &&
        isNumber(logo["height"]) &&
        isText(logo["updatedAt"]))) &&
    isOneOf(VERIFICATION_STATUSES, value["verificationStatus"]) &&
    isNullableText(value["verifiedAt"]) &&
    isNullableText(value["verificationReason"]) &&
    isRecord(representative) &&
    isNullableText(representative["firstName"]) &&
    isNullableText(representative["lastName"]) &&
    isNullableText(representative["jobTitle"]) &&
    isNullableText(representative["professionalEmail"]) &&
    isNullableText(representative["professionalPhone"]) &&
    isRecord(publication) &&
    isNumber(publication["openOffers"]) &&
    (publication["unverifiedMaxOpenOffers"] === null ||
      isNumber(publication["unverifiedMaxOpenOffers"])) &&
    isText(value["createdAt"]) &&
    isText(value["updatedAt"])
  );
}

/** `GET` : entreprise du recruteur, ou `null` tant qu'elle n'est pas créée. */
export function isCompanyResponse(value: unknown): value is { company: Company | null } {
  return isRecord(value) && (value["company"] === null || isCompany(value["company"]));
}

/** Création, modification, logo : l'entreprise enregistrée est toujours renvoyée. */
export function isSavedCompanyResponse(value: unknown): value is { company: Company } {
  return isRecord(value) && isCompany(value["company"]);
}

// Offres et candidatures reçues (`/v1/recruiter/jobs`, `/v1/recruiter/applications` ;
// apps/api/src/recruiter/recruiter-{jobs,applications}.schemas.ts) : statuts et transitions de l'API.

const isNullableRef = (value: unknown) => value === null || isLabelledRef(value);
const isNullableNumber = (value: unknown) => value === null || isNumber(value);
const MISSING = ["occupation", "city", "contractType"] as const;

export function isRecruiterJob(value: unknown): value is RecruiterJob {
  if (!isRecord(value)) return false;
  const applications = value["applications"];
  return (
    isText(value["id"]) &&
    isOneOf(JOB_OFFER_STATUSES, value["status"]) &&
    typeof value["open"] === "boolean" &&
    isText(value["title"]) &&
    isText(value["description"]) &&
    isNullableText(value["missions"]) &&
    isNullableRef(value["occupation"]) &&
    isNullableRef(value["sector"]) &&
    isCityRef(value["city"]) &&
    isNullableRef(value["contractType"]) &&
    isNullableNumber(value["minExperienceYears"]) &&
    typeof value["remotePossible"] === "boolean" &&
    typeof value["requiresMobility"] === "boolean" &&
    isNullableText(value["closesAt"]) &&
    isNullableText(value["startDate"]) &&
    isNullableRef(value["educationLevel"]) &&
    Array.isArray(value["skills"]) &&
    value["skills"].every(isCriterion) &&
    Array.isArray(value["languages"]) &&
    value["languages"].every(isLanguageCriterion) &&
    Array.isArray(value["missingForPublication"]) &&
    value["missingForPublication"].every((item) => isOneOf(MISSING, item)) &&
    isRecord(applications) &&
    isNumber(applications["total"]) &&
    isRecord(applications["byStatus"]) &&
    Object.entries(applications["byStatus"]).every(
      ([status, count]) => isOneOf(APPLICATION_STATUSES, status) && isNumber(count),
    ) &&
    isNullableText(value["publishedAt"]) &&
    isNullableText(value["closedAt"]) &&
    isNullableText(value["archivedAt"]) &&
    (value["removal"] === null ||
      (isRecord(value["removal"]) &&
        isText(value["removal"]["reason"]) &&
        isText(value["removal"]["removedAt"]))) &&
    isText(value["createdAt"]) &&
    isText(value["updatedAt"])
  );
}

/** Création, modification, changement de statut, duplication : l'offre enregistrée est renvoyée. */
export const isRecruiterJobResponse = (value: unknown): value is { job: RecruiterJob } =>
  isRecord(value) && isRecruiterJob(value["job"]);

export const isRecruiterJobsPage = (value: unknown): value is Page<RecruiterJob> =>
  isPageOf(value, isRecruiterJob);

export function isReceivedApplication(value: unknown): value is ReceivedApplication {
  if (!isRecord(value)) return false;
  const { job, candidate, videoCv } = value;
  return (
    isText(value["id"]) &&
    isOneOf(APPLICATION_STATUSES, value["status"]) &&
    isRecord(job) &&
    isText(job["id"]) &&
    isText(job["title"]) &&
    (candidate === null ||
      (isRecord(candidate) &&
        isText(candidate["firstName"]) &&
        isText(candidate["lastName"]) &&
        isNullableText(candidate["headline"]) &&
        isCityRef(candidate["city"]))) &&
    isRecord(videoCv) &&
    isText(videoCv["title"]) &&
    isNumber(videoCv["durationMs"]) &&
    typeof value["hasCv"] === "boolean" &&
    Array.isArray(value["allowedStatuses"]) &&
    value["allowedStatuses"].every((status) => isOneOf(RECRUITER_STATUSES, status)) &&
    isText(value["statusChangedAt"]) &&
    isText(value["createdAt"])
  );
}

export const isReceivedApplicationsPage = (value: unknown): value is Page<ReceivedApplication> =>
  isPageOf(value, isReceivedApplication);

function isSharedProfile(value: unknown): boolean {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  const profile = value["profile"];
  return (
    isRecord(profile) &&
    isText(profile["firstName"]) &&
    isText(profile["lastName"]) &&
    isNullableText(profile["headline"]) &&
    isCityRef(profile["city"]) &&
    isListOf(profile["mobilityRegions"], isLabelledRef) &&
    (profile["availability"] === null || isOneOf(AVAILABILITIES, profile["availability"])) &&
    isNullableText(profile["availableFrom"]) &&
    isListOf(profile["workTypes"], isText) &&
    typeof value["hasPhoto"] === "boolean" &&
    Array.isArray(value["experiences"]) &&
    Array.isArray(value["educations"]) &&
    isListOf(value["skills"], isLabelledRef) &&
    Array.isArray(value["languages"]) &&
    value["languages"].every(
      (entry) =>
        isRecord(entry) &&
        isLabelledRef(entry["language"]) &&
        isOneOf(LANGUAGE_LEVELS, entry["level"]),
    )
  );
}

/** Note interne : visible des seuls membres de l'entreprise (jamais renvoyée au candidat par l'API). */
function isNote(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const author = value["author"];
  return (
    isText(value["id"]) &&
    isText(value["body"]) &&
    (author === null ||
      (isRecord(author) &&
        isNullableText(author["firstName"]) &&
        isNullableText(author["lastName"]))) &&
    typeof value["mine"] === "boolean" &&
    isText(value["createdAt"])
  );
}

export function isReceivedApplicationResponse(
  value: unknown,
): value is { application: ReceivedApplicationDetail } {
  if (!isRecord(value)) return false;
  const application = value["application"];
  if (!isRecord(application) || !isReceivedApplication(application)) return false;
  const { video, cv, history, notes } = application;
  return (
    isSharedProfile(application["profile"]) &&
    isRecord(video) &&
    isText(video["title"]) &&
    isNumber(video["durationMs"]) &&
    isNumber(video["width"]) &&
    isNumber(video["height"]) &&
    isText(video["mimeType"]) &&
    (video["hasStream"] === undefined || typeof video["hasStream"] === "boolean") &&
    (video["subtitles"] === undefined ||
      video["subtitles"] === null ||
      isSubtitles(video["subtitles"])) &&
    (cv === null || (isRecord(cv) && isText(cv["filename"]) && isNumber(cv["sizeBytes"]))) &&
    Array.isArray(history) &&
    history.every(
      (step) =>
        isHistoryStep(step) &&
        isRecord(step) &&
        (step["by"] === null || isOneOf(["CANDIDATE", "COMPANY"], step["by"])),
    ) &&
    Array.isArray(notes) &&
    notes.every(isNote)
  );
}
