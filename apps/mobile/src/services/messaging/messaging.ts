import type { ApiError } from "../api/types.ts";
import type { PickedFile } from "../candidateMedia/types.ts";
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  type ClosedReason,
  type Message,
  MESSAGE_MAX_LENGTH,
} from "./types.ts";

/**
 * Temps réel par actualisation périodique (choix d'Omar du 04/10/2026 ; WebSocket D-005 : lot ultérieur) :
 * conversation ouverte relue toutes les 5 s, liste des conversations et compteurs toutes les 20 s.
 */
export const CONVERSATION_POLL_MS = 5_000;
export const LIST_POLL_MS = 20_000;

/** Clés i18n des erreurs de la messagerie (catalogue `messaging.errors.*`). */
export type MessagingErrorKey =
  | "messaging.errors.notFound"
  | "messaging.errors.companyRequired"
  | "messaging.errors.blocked"
  | "messaging.errors.unavailable"
  | "messaging.errors.withdrawn"
  | "messaging.errors.invitationClosed"
  | "messaging.errors.awaitingReply"
  | "messaging.errors.alreadyOpen"
  | "messaging.errors.alreadyReported"
  | "messaging.errors.notReportable"
  | "messaging.errors.invalidForm"
  | "messaging.errors.tooManyMessages"
  | "messaging.errors.tooManyConversations"
  | "messaging.errors.tooManyReports"
  | "messaging.errors.tooLarge"
  | "messaging.errors.unsupportedFile"
  | "messaging.errors.invalidFile"
  | "messaging.errors.emptyFile"
  | "messaging.errors.storageUnavailable"
  | "messaging.errors.uploadInterrupted"
  | "messaging.errors.pickerFailed"
  | "messaging.errors.forbidden"
  | "messaging.errors.companyRestricted"
  | "messaging.errors.serviceUnavailable"
  | "messaging.errors.sessionExpired"
  | "messaging.errors.network"
  | "messaging.errors.timeout"
  | "messaging.errors.config"
  | "messaging.errors.unexpected";

export interface MessagingErrorView {
  key: MessagingErrorKey;
  /** Délai d'attente (limites anti-spam), en secondes. */
  params: Record<string, number>;
  sessionExpired: boolean;
}

const CONFLICTS: Record<string, MessagingErrorKey> = {
  blocked: "messaging.errors.blocked",
  unavailable: "messaging.errors.unavailable",
  application_withdrawn: "messaging.errors.withdrawn",
  invitation_closed: "messaging.errors.invitationClosed",
  awaiting_reply: "messaging.errors.awaitingReply",
  already_open: "messaging.errors.alreadyOpen",
  already_reported: "messaging.errors.alreadyReported",
};
const LIMITS: Record<string, MessagingErrorKey> = {
  message_rate_limit: "messaging.errors.tooManyMessages",
  conversation_daily_limit: "messaging.errors.tooManyConversations",
  report_daily_limit: "messaging.errors.tooManyReports",
};

/** Erreur du client API → message (codes stables de l'API uniquement, jamais son texte). */
export function describeMessagingError(error: ApiError): MessagingErrorView {
  const view = (
    key: MessagingErrorKey,
    params: Record<string, number> = {},
    sessionExpired = false,
  ) => ({
    key,
    params,
    sessionExpired,
  });
  switch (error.kind) {
    case "network":
      return view("messaging.errors.network");
    case "timeout":
      return view("messaging.errors.timeout");
    case "config":
      return view("messaging.errors.config");
    case "parse":
      return view("messaging.errors.unexpected");
    case "http":
      break;
  }
  const issues = error.problem?.errors ?? [];
  const codes = issues.map((issue) => issue.code);
  switch (error.status) {
    case 401:
      return view("messaging.errors.sessionExpired", {}, true);
    case 403:
      // Entreprise refusée ou restreinte par l'administration (Lot 3.K) : plus d'ouverture ni d'envoi.
      return view(
        issues.some((issue) => issue.path === "company" && issue.code === "restricted")
          ? "messaging.errors.companyRestricted"
          : "messaging.errors.forbidden",
      );
    case 404:
      return view("messaging.errors.notFound");
    case 409: {
      if (issues.some((issue) => issue.path === "company" && issue.code === "required")) {
        return view("messaging.errors.companyRequired");
      }
      const known = codes.map((code) => CONFLICTS[code]).find((key) => key !== undefined);
      return view(known ?? "messaging.errors.unexpected");
    }
    case 429: {
      const seconds = error.problem?.["retryAfterSeconds"];
      const known = codes.map((code) => LIMITS[code]).find((key) => key !== undefined);
      return view(known ?? "messaging.errors.tooManyMessages", {
        seconds: typeof seconds === "number" ? seconds : 60,
      });
    }
    case 400:
      if (codes.includes("not_reportable") || codes.includes("not_allowed")) {
        return view("messaging.errors.notReportable");
      }
      if (codes.includes("empty") || codes.includes("required")) {
        return view(
          issues.some((issue) => issue.path === "file")
            ? "messaging.errors.emptyFile"
            : "messaging.errors.invalidForm",
        );
      }
      return view("messaging.errors.invalidForm");
    case 413:
      return view("messaging.errors.tooLarge");
    case 415:
      return view("messaging.errors.unsupportedFile");
    case 422:
      return view("messaging.errors.invalidFile");
    case 503:
      return view(
        codes.includes("storage_unavailable")
          ? "messaging.errors.storageUnavailable"
          : "messaging.errors.serviceUnavailable",
      );
    default:
      return view(
        error.status >= 500 ? "messaging.errors.serviceUnavailable" : "messaging.errors.unexpected",
      );
  }
}

/** Envoi d'une pièce jointe interrompu (coupure réseau, délai) : message distinct, le fichier reste choisi. */
export function describeUploadError(error: ApiError): MessagingErrorView {
  if (error.kind === "network" || error.kind === "timeout") {
    return { key: "messaging.errors.uploadInterrupted", params: {}, sessionExpired: false };
  }
  return describeMessagingError(error);
}

/** Contrôle avant envoi d'une pièce jointe (l'API vérifie le contenu réel) : type et taille annoncés. */
export function checkAttachment(file: PickedFile): MessagingErrorKey | undefined {
  if (file.size === 0) return "messaging.errors.emptyFile";
  if (file.size !== null && file.size > ATTACHMENT_MAX_BYTES) return "messaging.errors.tooLarge";
  const type =
    file.mimeType.toLowerCase() === "image/jpg" ? "image/jpeg" : file.mimeType.toLowerCase();
  const pdfByName = /\.pdf$/i.test(file.name);
  if (!(ATTACHMENT_TYPES as readonly string[]).includes(type) && !pdfByName) {
    return "messaging.errors.unsupportedFile";
  }
  return undefined;
}

/** Texte prêt à envoyer : espaces de bord retirés, non vide, 2000 caractères au plus. */
export function messageText(draft: string): string | null {
  const text = draft.trim();
  return text === "" || [...text].length > MESSAGE_MAX_LENGTH ? null : text;
}

/** Fusion d'une page relue (actualisation) avec les messages déjà affichés : sans doublon, du plus récent au plus ancien. */
export function mergeMessages(
  current: readonly Message[],
  incoming: readonly Message[],
): Message[] {
  const byId = new Map<string, Message>();
  for (const message of [...current, ...incoming]) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) =>
    a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1,
  );
}

/** Raison de fermeture → clé du bandeau affiché à la place de la zone de saisie. */
export const CLOSED_NOTICES: Record<ClosedReason, `messaging.closed.${ClosedReason}`> = {
  BLOCKED: "messaging.closed.BLOCKED",
  UNAVAILABLE: "messaging.closed.UNAVAILABLE",
  WITHDRAWN: "messaging.closed.WITHDRAWN",
  INVITATION_CLOSED: "messaging.closed.INVITATION_CLOSED",
};

/** Taille lisible d'une pièce jointe : « 240 Ko », « 1,2 Mo ». */
export function formatSize(bytes: number): { value: string; unit: "KB" | "MB" } {
  if (bytes < 1024 * 1024)
    return { value: String(Math.max(1, Math.round(bytes / 1024))), unit: "KB" };
  return { value: (bytes / (1024 * 1024)).toFixed(1).replace(".", ","), unit: "MB" };
}

/** Heure locale « 14:05 » d'un message (la date est portée par le séparateur de jour). */
export function hourLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Jour local d'un message (« 2026-10-18 »), pour regrouper la conversation par jour. */
export function dayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Séparateur de jour : « today », « yesterday » (à traduire), ou la date « 18/10/2026 ». */
export function dayKind(iso: string, now: Date = new Date()): string {
  const key = dayKey(iso);
  if (key === dayKey(now.toISOString())) return "today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (key === dayKey(yesterday.toISOString())) return "yesterday";
  const [year, month, day] = key.split("-");
  return `${day ?? ""}/${month ?? ""}/${year ?? ""}`;
}
