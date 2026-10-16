import { isListOf, isNullableText, isNumber, isOneOf, isRecord, isText } from "../api/shape.ts";
import { isLabelledRef } from "../candidateProfile/responses.ts";
import { isSubtitles } from "./subtitles.ts";
import { VIDEO_CV_STATUSES, type VideoCv, type VideoCvSettings } from "./types.ts";

// Contrôle des réponses 2xx de `/v1/candidate/video-cvs` et `/v1/candidate/video-cv-settings`
// (apps/api/src/candidate-profile/candidate-video.schemas.ts) : statut et métadonnées exactement ceux de l'API.

const MISSING = ["title", "occupation", "skills"] as const;

function isPublicListing(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value["enabled"] === "boolean" &&
    isNullableText(value["consentedAt"]) &&
    isNullableText(value["textVersion"]) &&
    isNullableText(value["blockedReason"])
  );
}

export function isVideoCv(value: unknown): value is VideoCv {
  if (!isRecord(value)) return false;
  const thumbnail = value["thumbnail"];
  return (
    isText(value["id"]) &&
    isOneOf(VIDEO_CV_STATUSES, value["status"]) &&
    isNullableText(value["title"]) &&
    (value["occupation"] === null || isLabelledRef(value["occupation"])) &&
    isListOf(value["skills"], isLabelledRef) &&
    isNumber(value["durationMs"]) &&
    isNumber(value["width"]) &&
    isNumber(value["height"]) &&
    isNumber(value["sizeBytes"]) &&
    isText(value["mimeType"]) &&
    (value["hasStream"] === undefined || typeof value["hasStream"] === "boolean") &&
    (value["subtitles"] === undefined ||
      value["subtitles"] === null ||
      isSubtitles(value["subtitles"])) &&
    isRecord(thumbnail) &&
    isText(thumbnail["mimeType"]) &&
    isNumber(thumbnail["width"]) &&
    isNumber(thumbnail["height"]) &&
    (value["refusalReason"] === null ||
      value["refusalReason"] === "PROCESSING_FAILED" ||
      value["refusalReason"] === "MODERATION") &&
    isNullableText(value["moderationReason"]) &&
    (value["publicListing"] === undefined || isPublicListing(value["publicListing"])) &&
    isListOf(value["missingForPublication"], (item): item is (typeof MISSING)[number] =>
      isOneOf(MISSING, item),
    ) &&
    isNullableText(value["processedAt"]) &&
    isNullableText(value["publishedAt"]) &&
    isNullableText(value["archivedAt"]) &&
    isText(value["createdAt"]) &&
    isText(value["updatedAt"])
  );
}

/** Réponse portant un CV vidéo (création, lecture, remplacement, métadonnées, publication, archivage). */
export function isVideoCvResponse(value: unknown): value is { videoCv: VideoCv } {
  return isRecord(value) && isVideoCv(value["videoCv"]);
}

export function isVideoCvListResponse(value: unknown): value is { items: VideoCv[] } {
  return isRecord(value) && isListOf(value["items"], isVideoCv);
}

export function isVideoCvSettingsResponse(value: unknown): value is { settings: VideoCvSettings } {
  if (!isRecord(value) || !isRecord(value["settings"])) return false;
  const settings = value["settings"];
  return (
    isNumber(settings["minDurationSeconds"]) &&
    isNumber(settings["maxDurationSeconds"]) &&
    isNumber(settings["maxSizeBytes"])
  );
}
