import type { ApiError } from "../api/types.ts";
import type {
  ApplyInvitationInput,
  InterviewForm,
  InterviewInvitationInput,
  InvitationKind,
  InvitationStatus,
} from "./types.ts";

/** Clés i18n des erreurs (catalogue `invitations.errors.*`). */
export type InvitationErrorKey =
  | "invitations.errors.notFound"
  | "invitations.errors.candidateUnavailable"
  | "invitations.errors.jobNotFound"
  | "invitations.errors.jobUnavailable"
  | "invitations.errors.alreadyApplied"
  | "invitations.errors.alreadyInvited"
  | "invitations.errors.applicationClosed"
  | "invitations.errors.notPending"
  | "invitations.errors.alreadyAnswered"
  | "invitations.errors.notApplicable"
  | "invitations.errors.dailyLimit"
  | "invitations.errors.pastDate"
  | "invitations.errors.tooFar"
  | "invitations.errors.invalidForm"
  | "invitations.errors.companyRequired"
  | "invitations.errors.sessionExpired"
  | "invitations.errors.network"
  | "invitations.errors.timeout"
  | "invitations.errors.config"
  | "invitations.errors.unexpected";

export interface InvitationErrorView {
  key: InvitationErrorKey;
  sessionExpired: boolean;
}

/** Erreur du client API → message (codes stables de l'API uniquement). */
export function describeInvitationError(error: ApiError): InvitationErrorView {
  const view = (key: InvitationErrorKey, sessionExpired = false): InvitationErrorView => ({
    key,
    sessionExpired,
  });
  switch (error.kind) {
    case "network":
      return view("invitations.errors.network");
    case "timeout":
      return view("invitations.errors.timeout");
    case "config":
      return view("invitations.errors.config");
    case "parse":
      return view("invitations.errors.unexpected");
    case "http":
      break;
  }
  const issues = error.problem?.errors ?? [];
  const has = (code: string, path?: string) =>
    issues.some((issue) => issue.code === code && (path === undefined || issue.path === path));
  switch (error.status) {
    case 401:
      return view("invitations.errors.sessionExpired", true);
    case 404:
      return view("invitations.errors.notFound");
    case 429:
      return view("invitations.errors.dailyLimit");
    case 409:
      if (has("required", "company")) return view("invitations.errors.companyRequired");
      if (has("job_unavailable")) return view("invitations.errors.jobUnavailable");
      if (has("already_applied")) return view("invitations.errors.alreadyApplied");
      if (has("already_invited")) return view("invitations.errors.alreadyInvited");
      if (has("application_closed")) return view("invitations.errors.applicationClosed");
      if (has("already_answered")) return view("invitations.errors.alreadyAnswered");
      if (has("not_applicable")) return view("invitations.errors.notApplicable");
      if (has("not_pending")) return view("invitations.errors.notPending");
      return view("invitations.errors.unexpected");
    case 400:
      if (has("not_found", "videoCvId")) return view("invitations.errors.candidateUnavailable");
      if (has("not_found", "jobOfferId")) return view("invitations.errors.jobNotFound");
      if (has("past", "scheduledAt")) return view("invitations.errors.pastDate");
      if (has("too_far", "scheduledAt")) return view("invitations.errors.tooFar");
      return view("invitations.errors.invalidForm");
    default:
      return view("invitations.errors.unexpected");
  }
}

/** Libellé du statut : une demande d'information acceptée est « répondue ». */
export function invitationStatusKey(
  kind: InvitationKind,
  status: InvitationStatus,
): `invitations.status.${InvitationStatus | "ANSWERED"}` {
  return kind === "INFO_REQUEST" && status === "ACCEPTED"
    ? "invitations.status.ANSWERED"
    : `invitations.status.${status}`;
}

/** Horizon maximal d'un entretien (mêmes règles que l'API). */
export const INTERVIEW_HORIZON_DAYS = 365;

export type InterviewFormError =
  | "invitations.form.dateInvalid"
  | "invitations.form.timeInvalid"
  | "invitations.form.past"
  | "invitations.form.tooFar"
  | "invitations.form.detailsRequired";

/**
 * Saisie → corps de l'invitation à un entretien. Date et heure LOCALES du téléphone, envoyées avec leur fuseau
 * (ISO 8601 UTC). Présentiel : lieu obligatoire. Textes facultatifs vides : omis.
 */
export function interviewInput(
  form: InterviewForm,
  now: Date = new Date(),
):
  | { ok: true; input: InterviewInvitationInput }
  | { ok: false; field: "date" | "time" | "details"; error: InterviewFormError } {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(form.date.trim());
  if (date === null) return { ok: false, field: "date", error: "invitations.form.dateInvalid" };
  const time = /^(\d{1,2}):(\d{2})$/.exec(form.time.trim());
  if (time === null) return { ok: false, field: "time", error: "invitations.form.timeInvalid" };
  const [year, month, day] = [Number(date[1]), Number(date[2]), Number(date[3])];
  const [hours, minutes] = [Number(time[1]), Number(time[2])];
  if (hours > 23 || minutes > 59) {
    return { ok: false, field: "time", error: "invitations.form.timeInvalid" };
  }
  const at = new Date(year, month - 1, day, hours, minutes);
  if (at.getFullYear() !== year || at.getMonth() !== month - 1 || at.getDate() !== day) {
    return { ok: false, field: "date", error: "invitations.form.dateInvalid" };
  }
  if (at.getTime() <= now.getTime()) {
    return { ok: false, field: "date", error: "invitations.form.past" };
  }
  if (at.getTime() > now.getTime() + INTERVIEW_HORIZON_DAYS * 24 * 3600 * 1000) {
    return { ok: false, field: "date", error: "invitations.form.tooFar" };
  }
  const details = form.details.trim();
  if (form.mode === "ON_SITE" && details === "") {
    return { ok: false, field: "details", error: "invitations.form.detailsRequired" };
  }
  const message = form.message.trim();
  return {
    ok: true,
    input: {
      mode: form.mode,
      scheduledAt: at.toISOString(),
      ...(details === "" ? {} : { details }),
      ...(message === "" ? {} : { message }),
    },
  };
}

/** Corps de l'invitation à postuler (mot facultatif : omis s'il est vide). */
export function applyInvitationInput(
  videoCvId: string,
  jobOfferId: string,
  message: string,
): ApplyInvitationInput {
  const text = message.trim();
  return { videoCvId, jobOfferId, ...(text === "" ? {} : { message: text }) };
}

/** Offres proposées pour une invitation à postuler : uniquement celles ouvertes aux candidatures. */
export function invitableJobs<T extends { open: boolean }>(jobs: readonly T[]): T[] {
  return jobs.filter((job) => job.open);
}

/** Date et heure locales lisibles (JJ/MM/AAAA HH:MM). */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${String(date.getFullYear())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** Invitations modifiées : les listes se rechargent au retour sur l'écran. */
let version = 0;
export function markInvitationsChanged(): void {
  version += 1;
}
export function invitationsChangeVersion(): number {
  return version;
}
