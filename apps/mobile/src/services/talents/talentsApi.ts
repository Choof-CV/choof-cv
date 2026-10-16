import type { ApiClient } from "../api/client.ts";
import {
  expectShape,
  isListOf,
  isNullableText,
  isNumber,
  isOneOf,
  isPageOf,
  isRecord,
  isText,
} from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";
import { isLabelledRef } from "../candidateProfile/responses.ts";
import {
  AVAILABILITIES,
  type Availability,
  type LabelledRef,
  WORK_TYPES,
  type WorkType,
} from "../candidateProfile/types.ts";
import type { Page } from "../jobs/types.ts";
import { isSubtitles, type Subtitles } from "../videoCv/subtitles.ts";

/**
 * Talent du fil public, visible sans compte (`/v1/talents`, apps/api/src/talents/talents.schemas.ts) : uniquement
 * les CV vidéo que le candidat a choisi de partager publiquement ; présentation réduite (jamais de nom de famille,
 * de photo ni de coordonnées).
 */
export interface PublicTalent {
  id: string;
  video: {
    title: string;
    durationMs: number;
    width: number;
    height: number;
    hasStream: boolean;
    hasSubtitles: boolean;
    occupation: LabelledRef | null;
    skills: LabelledRef[];
    publishedAt: string;
  };
  candidate: {
    firstName: string;
    headline: string | null;
    city: LabelledRef | null;
    availability: Availability | null;
    availableFrom: string | null;
    workTypes: WorkType[];
  };
}

/** Une vidéo par écran : petites pages, comme l'API (5 par défaut, 10 au plus). */
export const TALENTS_PAGE_SIZE = 5;

export function isPublicTalent(value: unknown): value is PublicTalent {
  if (!isRecord(value) || !isText(value["id"])) return false;
  const video = value["video"];
  const candidate = value["candidate"];
  return (
    isRecord(video) &&
    isText(video["title"]) &&
    isNumber(video["durationMs"]) &&
    isNumber(video["width"]) &&
    isNumber(video["height"]) &&
    typeof video["hasStream"] === "boolean" &&
    typeof video["hasSubtitles"] === "boolean" &&
    (video["occupation"] === null || isLabelledRef(video["occupation"])) &&
    isListOf(video["skills"], isLabelledRef) &&
    isText(video["publishedAt"]) &&
    isRecord(candidate) &&
    isText(candidate["firstName"]) &&
    isNullableText(candidate["headline"]) &&
    (candidate["city"] === null || isLabelledRef(candidate["city"])) &&
    (candidate["availability"] === null || isOneOf(AVAILABILITIES, candidate["availability"])) &&
    isNullableText(candidate["availableFrom"]) &&
    isListOf(candidate["workTypes"], (item): item is WorkType => isOneOf(WORK_TYPES, item))
  );
}

/** Fil public : appels SANS session (aucun jeton n'est envoyé, même si l'appareil en possède un). */
export function createTalentsApi(client: ApiClient) {
  const base = "/v1/talents";
  const id = (value: string) => encodeURIComponent(value);
  return {
    search: async (cursor: string | null): Promise<ApiResult<Page<PublicTalent>>> =>
      expectShape(
        await client.get(
          `${base}?limit=${String(TALENTS_PAGE_SIZE)}${
            cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`
          }`,
        ),
        (value: unknown): value is Page<PublicTalent> => isPageOf(value, isPublicTalent),
      ),
    subtitles: async (videoCvId: string): Promise<ApiResult<{ subtitles: Subtitles | null }>> =>
      expectShape(
        await client.get(`${base}/${id(videoCvId)}/subtitles`),
        (value: unknown): value is { subtitles: Subtitles | null } =>
          isRecord(value) && (value["subtitles"] === null || isSubtitles(value["subtitles"])),
      ),
    /** Lecture : streaming adaptatif (HLS) s'il existe, sinon fichier progressif. */
    playbackUrl: (talent: Pick<PublicTalent, "id" | "video">) =>
      client.baseUrl === undefined
        ? null
        : `${client.baseUrl}${base}/${id(talent.id)}/video${
            talent.video.hasStream ? "/stream.m3u8" : ""
          }`,
  };
}

export type TalentsApi = ReturnType<typeof createTalentsApi>;
