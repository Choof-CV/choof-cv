import { isNullableText, isNumber, isOneOf, isPageOf, isRecord, isText } from "../api/shape.ts";
import { isLabelledRef } from "../candidateProfile/responses.ts";
import { LANGUAGE_LEVELS } from "../candidateSections/types.ts";
import {
  APPLICATION_STATUSES,
  type Application,
  type ApplicationDetail,
  type Favorite,
  JOB_AVAILABILITIES,
  type JobDetail,
  type JobSummary,
  type Page,
} from "./types.ts";

// Contrôle des réponses 2xx de `/v1/candidate/{jobs,favorites,applications}`
// (apps/api/src/candidate-jobs/candidate-jobs.schemas.ts) : statuts exactement ceux de l'API.

const isNullableRef = (value: unknown) => value === null || isLabelledRef(value);
const isNullableNumber = (value: unknown) => value === null || isNumber(value);
const isStatus = (value: unknown) => isOneOf(APPLICATION_STATUSES, value);

export const isCityRef = (value: unknown) =>
  value === null || (isRecord(value) && isLabelledRef(value) && isText(value["regionId"]));

/** Critère d'une offre (compétence ou langue) : obligatoire ou souhaité. */
export function isCriterion(value: unknown): boolean {
  return isRecord(value) && isLabelledRef(value) && typeof value["required"] === "boolean";
}

export function isLanguageCriterion(value: unknown): boolean {
  return (
    isCriterion(value) &&
    isRecord(value) &&
    (value["minLevel"] === null || isOneOf(LANGUAGE_LEVELS, value["minLevel"]))
  );
}

export function isJobSummary(value: unknown): value is JobSummary {
  if (!isRecord(value)) return false;
  const { company, application } = value;
  return (
    isText(value["id"]) &&
    isText(value["title"]) &&
    isRecord(company) &&
    isText(company["id"]) &&
    isText(company["name"]) &&
    isCityRef(value["city"]) &&
    isNullableRef(value["contractType"]) &&
    isNullableNumber(value["minExperienceYears"]) &&
    typeof value["remotePossible"] === "boolean" &&
    typeof value["requiresMobility"] === "boolean" &&
    isNullableText(value["publishedAt"]) &&
    isNullableText(value["closesAt"]) &&
    isOneOf(JOB_AVAILABILITIES, value["availability"]) &&
    typeof value["isFavorite"] === "boolean" &&
    (application === null ||
      (isRecord(application) && isText(application["id"]) && isStatus(application["status"])))
  );
}

export function isJobDetailResponse(value: unknown): value is { job: JobDetail } {
  if (!isRecord(value)) return false;
  const job = value["job"];
  return (
    isRecord(job) &&
    isJobSummary(job) &&
    isText(job["description"]) &&
    isNullableText(job["missions"]) &&
    isNullableRef(job["occupation"]) &&
    isNullableRef(job["sector"]) &&
    isNullableText(job["startDate"]) &&
    isNullableRef(job["educationLevel"]) &&
    Array.isArray(job["skills"]) &&
    job["skills"].every(isCriterion) &&
    Array.isArray(job["languages"]) &&
    job["languages"].every(isLanguageCriterion)
  );
}

export function isApplication(value: unknown): value is Application {
  if (!isRecord(value)) return false;
  const { videoCv, cv } = value;
  return (
    isText(value["id"]) &&
    isStatus(value["status"]) &&
    isJobSummary(value["job"]) &&
    isRecord(videoCv) &&
    isNullableText(videoCv["id"]) &&
    isText(videoCv["title"]) &&
    isNumber(videoCv["durationMs"]) &&
    (cv === null || (isRecord(cv) && isText(cv["filename"]) && isNumber(cv["sizeBytes"]))) &&
    typeof value["canWithdraw"] === "boolean" &&
    isText(value["statusChangedAt"]) &&
    isNullableText(value["withdrawnAt"]) &&
    isText(value["createdAt"]) &&
    isText(value["updatedAt"])
  );
}

/** Étape de l'historique d'une candidature (changements de statut datés). */
export function isHistoryStep(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value["from"] === null || isStatus(value["from"])) &&
    isStatus(value["to"]) &&
    isText(value["at"])
  );
}

/** Candidature envoyée, consultée ou retirée : le statut affiché est celui renvoyé par l'API. */
export function isApplicationDetailResponse(
  value: unknown,
): value is { application: ApplicationDetail } {
  if (!isRecord(value)) return false;
  const application = value["application"];
  return (
    isRecord(application) &&
    isApplication(application) &&
    Array.isArray(application["history"]) &&
    application["history"].every(isHistoryStep)
  );
}

export const isJobsPage = (value: unknown): value is Page<JobSummary> =>
  isPageOf(value, isJobSummary);

const isFavorite = (value: unknown): value is Favorite =>
  isRecord(value) && isJobSummary(value["job"]) && isText(value["favoritedAt"]);

export const isFavoritesPage = (value: unknown): value is Page<Favorite> =>
  isPageOf(value, isFavorite);

export const isApplicationsPage = (value: unknown): value is Page<Application> =>
  isPageOf(value, isApplication);

export function isJobFavoriteAdded(
  value: unknown,
): value is { favorite: { jobOfferId: string; createdAt: string } } {
  return (
    isRecord(value) &&
    isRecord(value["favorite"]) &&
    isText(value["favorite"]["jobOfferId"]) &&
    isText(value["favorite"]["createdAt"])
  );
}
