import { isListOf, isNullableText, isOneOf, isRecord, isText } from "../api/shape.ts";
import {
  AVAILABILITIES,
  type CandidateProfile,
  type LabelledRef,
  VISIBILITIES,
  WORK_TYPES,
} from "./types.ts";

// Contrôle des réponses 2xx de `/v1/candidate/profile` (apps/api/src/candidate-profile/candidate-profile.schemas.ts).

export function isLabelledRef(value: unknown): value is LabelledRef {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    isText(value["code"]) &&
    isText(value["labelFr"]) &&
    isText(value["labelAr"])
  );
}

export function isCandidateProfile(value: unknown): value is CandidateProfile {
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
    isListOf(value["workTypes"], (item): item is (typeof WORK_TYPES)[number] =>
      isOneOf(WORK_TYPES, item),
    ) &&
    isOneOf(VISIBILITIES, value["visibility"]) &&
    isText(value["createdAt"]) &&
    isText(value["updatedAt"])
  );
}

/** `GET` : profil, ou `null` tant que le candidat ne l'a pas encore enregistré. */
export function isProfileResponse(value: unknown): value is { profile: CandidateProfile | null } {
  return isRecord(value) && (value["profile"] === null || isCandidateProfile(value["profile"]));
}

/** `PUT` : profil enregistré. */
export function isSavedProfileResponse(value: unknown): value is { profile: CandidateProfile } {
  return isRecord(value) && isCandidateProfile(value["profile"]);
}
