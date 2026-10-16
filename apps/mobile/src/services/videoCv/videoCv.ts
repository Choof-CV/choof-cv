import type { ApiError } from "../api/types.ts";
import type { PickedVideo, VideoCv, VideoCvSettings, VideoCvStatus } from "./types.ts";

/** Clés i18n des erreurs du CV vidéo (catalogue `videoCv.errors.*`). */
export type VideoCvErrorKey =
  | "videoCv.errors.publicListingBlocked"
  | "videoCv.errors.publicListingOutdated"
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
  | "videoCv.errors.pickerFailed"
  | "videoCv.errors.uploadInterrupted"
  | "videoCv.errors.unavailable"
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
      if (code === "public_listing_blocked") return view("videoCv.errors.publicListingBlocked");
      if (code === "text_version_outdated") return view("videoCv.errors.publicListingOutdated");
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
      // API indisponible (500, 502/504 d'un relais) : un nouvel essai a du sens.
      return view(error.status >= 500 ? "videoCv.errors.unavailable" : "videoCv.errors.unexpected");
  }
}

/**
 * Suite possible après un envoi échoué, affichée sous le message : renvoyer la même vidéo (conservée en aperçu),
 * la renvoyer plus tard, en choisir une autre (fichier refusé), ou se reconnecter.
 */
export type UploadRetry = "same" | "later" | "other" | "signIn";

export interface UploadErrorView extends VideoCvErrorView {
  retry: UploadRetry;
  /**
   * Issue inconnue : le serveur a pu recevoir la vidéo (coupure ou délai après l'envoi, réponse illisible, erreur
   * 5xx, conflit d'état) ; l'écran relit le CV vidéo avant de proposer un nouvel envoi.
   */
  uncertain: boolean;
}

/** Clé i18n de l'indication affichée pour chaque suite possible (`videoCv.retry.*`). */
export const UPLOAD_RETRY_HINTS = {
  same: "videoCv.retry.same",
  later: "videoCv.retry.later",
  other: "videoCv.retry.other",
  signIn: "videoCv.retry.signIn",
} as const satisfies Record<UploadRetry, string>;

/**
 * Erreur pendant l'envoi de la vidéo : une coupure réseau ou un délai dépassé est présenté comme un envoi
 * interrompu (l'aperçu est conservé pour réessayer) ; les autres erreurs comme pour tout appel, avec la suite
 * possible. Un envoi ne publie jamais : la vidéo reçue est en traitement, la publication reste une action distincte.
 */
export function describeUploadError(error: ApiError): UploadErrorView {
  if (error.kind === "network" || error.kind === "timeout") {
    return {
      key: "videoCv.errors.uploadInterrupted",
      sessionExpired: false,
      retry: "same",
      uncertain: true,
    };
  }
  const view = describeVideoCvError(error);
  const result = (retry: UploadRetry, uncertain: boolean): UploadErrorView => ({
    ...view,
    retry,
    uncertain,
  });
  if (error.kind === "parse") return result("same", true);
  if (error.kind === "config") return result("later", false);
  if (error.kind !== "http") return result("same", true);
  if (error.status === 401) return result("signIn", false);
  if (error.status === 503) return result("later", false);
  if (error.status >= 500) return result("same", true);
  // 404 (vidéo remplacée disparue), 409 (vidéo déjà créée, statut changé) : l'état a changé, relire.
  if (error.status === 404 || error.status === 409) return result("other", true);
  return result("other", false);
}

/**
 * Après un envoi à l'issue inconnue : la vidéo est-elle bien arrivée ? Création : un CV vidéo existe désormais ;
 * remplacement : le même CV vidéo a été modifié depuis l'envoi. Aucun statut n'est déduit : il est relu de l'API.
 */
export function uploadReceived(
  before: VideoCv | null,
  after: VideoCv | null,
  replaceId: string | null,
): boolean {
  if (after === null) return false;
  if (replaceId === null) return before === null || after.id !== before.id;
  return (
    before !== null &&
    after.id === replaceId &&
    before.id === replaceId &&
    after.updatedAt !== before.updatedAt
  );
}

const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/x-m4v", "application/octet-stream"];

/**
 * Contrôles avant envoi, d'après le sélecteur (l'API revérifie le contenu réel) : durée dans les limites
 * réglées par l'administration, taille, type et proportions dans les deux sens. L'orientation finale est
 * contrôlée par l'API : les dimensions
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
  // Selectors can expose stored dimensions before rotation; the API verifies display dimensions.
  if (
    video.width !== null &&
    video.height !== null &&
    (!Number.isInteger(video.width) ||
      !Number.isInteger(video.height) ||
      video.width <= 0 ||
      video.height <= 0 ||
      (video.width * 16 !== video.height * 9 && video.height * 16 !== video.width * 9))
  )
    return "videoCv.errors.landscape";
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
