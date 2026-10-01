import type { ApiError } from "../api/types.ts";
import type { PickedVideo, VideoCv, VideoCvSettings, VideoCvStatus } from "./types.ts";

/** Clés i18n des erreurs du CV vidéo (catalogue `videoCv.errors.*`). */
export type VideoCvErrorKey =
  | "videoCv.errors.permissionDenied"
  | "videoCv.errors.tooShort"
  | "videoCv.errors.tooLong"
  | "videoCv.errors.duration"
  | "videoCv.errors.landscape"
  | "videoCv.errors.tooLarge"
  | "videoCv.errors.unsupportedFormat"
  | "videoCv.errors.typeMismatch"
  | "videoCv.errors.invalidFile"
  | "videoCv.errors.thumbnailFailed"
  | "videoCv.errors.empty"
  | "videoCv.errors.profileRequired"
  | "videoCv.errors.alreadyExists"
  | "videoCv.errors.invalidStatus"
  | "videoCv.errors.incomplete"
  | "videoCv.errors.referenceUnavailable"
  | "videoCv.errors.notFound"
  | "videoCv.errors.storageUnavailable"
  | "videoCv.errors.sessionExpired"
  | "videoCv.errors.network"
  | "videoCv.errors.timeout"
  | "videoCv.errors.config"
  | "videoCv.errors.unexpected";

export interface VideoCvErrorView {
  key: VideoCvErrorKey;
  sessionExpired: boolean;
}

/** Erreur du client API → message (codes stables de l'API uniquement). */
export function describeVideoCvError(error: ApiError): VideoCvErrorView {
  const view = (key: VideoCvErrorKey, sessionExpired = false): VideoCvErrorView => ({
    key,
    sessionExpired,
  });
  switch (error.kind) {
    case "network":
      return view("videoCv.errors.network");
    case "timeout":
      return view("videoCv.errors.timeout");
    case "config":
      return view("videoCv.errors.config");
    case "parse":
      return view("videoCv.errors.unexpected");
    case "http":
      break;
  }
  const issues = error.problem?.errors ?? [];
  const code = issues[0]?.code;
  const path = issues[0]?.path;
  switch (error.status) {
    case 401:
      return view("videoCv.errors.sessionExpired", true);
    case 404:
      return view("videoCv.errors.notFound");
    case 409:
      if (path === "profile") return view("videoCv.errors.profileRequired");
      if (code === "video_exists") return view("videoCv.errors.alreadyExists");
      if (code === "invalid_status") return view("videoCv.errors.invalidStatus");
      if (code === "required") return view("videoCv.errors.incomplete");
      return view("videoCv.errors.unexpected");
    case 413:
      return view("videoCv.errors.tooLarge");
    case 415:
      return view("videoCv.errors.unsupportedFormat");
    case 422:
      if (code === "duration") return view("videoCv.errors.duration");
      if (code === "orientation") return view("videoCv.errors.landscape");
      if (code === "type_mismatch") return view("videoCv.errors.typeMismatch");
      if (path === "thumbnail") return view("videoCv.errors.thumbnailFailed");
      return view("videoCv.errors.invalidFile");
    case 400:
      if (code === "empty") return view("videoCv.errors.empty");
      if (code === "unknown_or_inactive") return view("videoCv.errors.referenceUnavailable");
      return view("videoCv.errors.invalidFile");
    case 503:
      return view("videoCv.errors.storageUnavailable");
    default:
      return view("videoCv.errors.unexpected");
  }
}

const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/x-m4v", "application/octet-stream"];

/**
 * Contrôles avant envoi, d'après le sélecteur (l'API revérifie le contenu réel) : durée dans les limites
 * réglées par l'administration, taille, type. L'orientation n'est contrôlée que par l'API : les dimensions
 * annoncées par certains sélecteurs ne tiennent pas compte de la rotation de la vidéo.
 */
export function checkVideo(
  video: PickedVideo,
  settings: VideoCvSettings,
): VideoCvErrorKey | undefined {
  if (video.size === 0) return "videoCv.errors.empty";
  if (video.size !== null && video.size > settings.maxSizeBytes) return "videoCv.errors.tooLarge";
  const type = video.mimeType.toLowerCase();
  if (!VIDEO_TYPES.includes(type) && !/\.(mp4|mov|m4v)$/i.test(video.name)) {
    return "videoCv.errors.unsupportedFormat";
  }
  if (video.durationMs !== null) {
    if (video.durationMs < settings.minDurationSeconds * 1000) return "videoCv.errors.tooShort";
    if (video.durationMs > settings.maxDurationSeconds * 1000 + 1000)
      return "videoCv.errors.tooLong";
  }
  return undefined;
}

/** CV vidéo en cours (non archivé), s'il existe. */
export function currentVideoCv(items: readonly VideoCv[]): VideoCv | null {
  return items.find((item) => item.status !== "ARCHIVED") ?? null;
}

/** Actions permises selon le statut (mêmes règles que l'API). */
export function videoCvActions(videoCv: VideoCv) {
  const status: VideoCvStatus = videoCv.status;
  return {
    canEditMetadata: status !== "ARCHIVED",
    canPublish: status === "DRAFT" && videoCv.missingForPublication.length === 0,
    canReplace: status === "DRAFT" || status === "PUBLISHED" || status === "REFUSED",
    canArchive: status === "DRAFT" || status === "PUBLISHED" || status === "REFUSED",
    canDelete: true,
    canPlay: status === "DRAFT" || status === "PUBLISHED" || status === "ARCHIVED",
  };
}

/** Suivi du traitement : interroger tant que la vidéo est en traitement, dans la limite du délai. */
export function shouldPoll(
  videoCv: VideoCv | null,
  elapsedMs: number,
  maxMs = 10 * 60_000,
): boolean {
  return videoCv?.status === "PROCESSING" && elapsedMs < maxMs;
}

/** Durée lisible : « 0:45 », « 1:30 ». */
export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${String(Math.floor(total / 60))}:${String(total % 60).padStart(2, "0")}`;
}

/** Résultat d'un sélecteur Expo (vidéo) → vidéo choisie ou annulation. */
export function pickVideoOutcome(result: {
  canceled: boolean;
  assets?:
    | {
        uri: string;
        fileName?: string | null;
        mimeType?: string | null;
        fileSize?: number | null;
        duration?: number | null;
        width?: number;
        height?: number;
      }[]
    | null;
}): { status: "picked"; video: PickedVideo } | { status: "canceled" } {
  const asset = result.assets?.[0];
  if (result.canceled || asset === undefined) return { status: "canceled" };
  return {
    status: "picked",
    video: {
      uri: asset.uri,
      name: asset.fileName ?? (asset.mimeType === "video/quicktime" ? "video.mov" : "video.mp4"),
      mimeType: asset.mimeType ?? "video/mp4",
      size: asset.fileSize ?? null,
      durationMs: asset.duration ?? null,
      width: asset.width ?? null,
      height: asset.height ?? null,
    },
  };
}
