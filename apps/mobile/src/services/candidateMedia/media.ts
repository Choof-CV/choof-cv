import type { ApiError } from "../api/types.ts";
import { MEDIA_LIMITS, PHOTO_TYPES, type PickedFile, type PickOutcome } from "./types.ts";

/** Clés i18n des erreurs des fichiers (catalogue `media.errors.*`). */
export type MediaErrorKey =
  | "media.errors.permissionDenied"
  | "media.errors.tooLarge"
  | "media.errors.unsupportedFormat"
  | "media.errors.typeMismatch"
  | "media.errors.invalidFile"
  | "media.errors.dimensions"
  | "media.errors.empty"
  | "media.errors.profileRequired"
  | "media.errors.notFound"
  | "media.errors.storageUnavailable"
  | "media.errors.openFailed"
  | "media.errors.sessionExpired"
  | "media.errors.network"
  | "media.errors.timeout"
  | "media.errors.config"
  | "media.errors.unexpected";

export interface MediaErrorView {
  key: MediaErrorKey;
  /** La session n'est plus valide : l'application doit ramener à la connexion. */
  sessionExpired: boolean;
}

/** Erreur du client API → message (codes stables de l'API uniquement, jamais son texte). */
export function describeMediaError(error: ApiError): MediaErrorView {
  const view = (key: MediaErrorKey, sessionExpired = false): MediaErrorView => ({
    key,
    sessionExpired,
  });
  switch (error.kind) {
    case "network":
      return view("media.errors.network");
    case "timeout":
      return view("media.errors.timeout");
    case "config":
      return view("media.errors.config");
    case "parse":
      return view("media.errors.unexpected");
    case "http":
      break;
  }
  const issue = error.problem?.errors?.[0]?.code;
  switch (error.status) {
    case 401:
      return view("media.errors.sessionExpired", true);
    case 404:
      return view("media.errors.notFound");
    case 409:
      return view(
        issue === "required" ? "media.errors.profileRequired" : "media.errors.unexpected",
      );
    case 413:
      return view("media.errors.tooLarge");
    case 415:
      return view("media.errors.unsupportedFormat");
    case 422:
      if (issue === "type_mismatch") return view("media.errors.typeMismatch");
      if (issue === "dimensions") return view("media.errors.dimensions");
      return view("media.errors.invalidFile");
    case 400:
      return view(issue === "empty" ? "media.errors.empty" : "media.errors.invalidFile");
    case 503:
      return view("media.errors.storageUnavailable");
    default:
      return view("media.errors.unexpected");
  }
}

/** Contrôle avant envoi d'une photo (l'API vérifie le contenu réel) : type et taille annoncés. */
export function checkPhoto(file: PickedFile): MediaErrorKey | undefined {
  if (file.size === 0) return "media.errors.empty";
  if (file.size !== null && file.size > MEDIA_LIMITS.photoMaxBytes) return "media.errors.tooLarge";
  const type = file.mimeType.toLowerCase();
  if (!(PHOTO_TYPES as readonly string[]).includes(type === "image/jpg" ? "image/jpeg" : type)) {
    return "media.errors.unsupportedFormat";
  }
  return undefined;
}

/** Contrôle avant envoi d'un CV : PDF annoncé et taille ; le contenu est vérifié par l'API. */
export function checkCv(file: PickedFile): MediaErrorKey | undefined {
  if (file.size === 0) return "media.errors.empty";
  if (file.size !== null && file.size > MEDIA_LIMITS.cvMaxBytes) return "media.errors.tooLarge";
  const isPdf = file.mimeType.toLowerCase() === "application/pdf" || /\.pdf$/i.test(file.name);
  return isPdf ? undefined : "media.errors.unsupportedFormat";
}

/** Résultat d'un sélecteur Expo (image ou document) → fichier choisi, annulation ou refus. */
export function pickOutcome(
  result: {
    canceled: boolean;
    assets?:
      | {
          uri: string;
          fileName?: string | null;
          name?: string;
          mimeType?: string | null;
          fileSize?: number | null;
          size?: number | null;
        }[]
      | null;
  },
  fallback: { name: string; mimeType: string },
): PickOutcome {
  const asset = result.assets?.[0];
  if (result.canceled || asset === undefined) return { status: "canceled" };
  return {
    status: "picked",
    file: {
      uri: asset.uri,
      name: asset.fileName ?? asset.name ?? fallback.name,
      mimeType: asset.mimeType ?? fallback.mimeType,
      size: asset.fileSize ?? asset.size ?? null,
    },
  };
}

/** Taille lisible : « 245 Ko », « 1,2 Mo » (unités françaises, repli O-015 pour l'arabe). */
export function formatFileSize(bytes: number): {
  key: "media.size.kb" | "media.size.mb";
  value: string;
} {
  if (bytes < 1024 * 1024) {
    return { key: "media.size.kb", value: String(Math.max(1, Math.round(bytes / 1024))) };
  }
  const mb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return { key: "media.size.mb", value: String(mb).replace(".", ",") };
}

/**
 * Appareil photo : l'autorisation est demandée au moment de l'action ; refusée, l'appareil photo n'est pas
 * ouvert et le refus est signalé (le candidat peut choisir une photo dans la galerie).
 */
export async function withCameraPermission<T extends { status: string } = PickOutcome>(
  requestPermission: () => Promise<{ granted: boolean }>,
  launch: () => Promise<T>,
): Promise<T | { status: "denied" }> {
  const permission = await requestPermission();
  return permission.granted ? launch() : { status: "denied" };
}
