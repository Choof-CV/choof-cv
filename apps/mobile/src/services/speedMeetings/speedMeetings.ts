import type { ApiError } from "../api/types.ts";
import type { LabelledRef } from "../candidateProfile/types.ts";
import type {
  AttendanceAction,
  CandidateSpeedMeeting,
  RecruiterRegistration,
  RecruiterSpeedMeeting,
  SpeedMeetingAccess,
  SpeedMeetingInput,
  SpeedMeetingMode,
} from "./types.ts";

// Règles d'affichage et de formulaire du Speed Meeting (Lot 9, CDC §9.4). L'API revérifie tout.

export type SpeedMeetingErrorKey =
  | "speedMeetings.errors.sessionExpired"
  | "speedMeetings.errors.companyRequired"
  | "speedMeetings.errors.companyRestricted"
  | "speedMeetings.errors.notVerified"
  | "speedMeetings.errors.invitationOnly"
  | "speedMeetings.errors.notFound"
  | "speedMeetings.errors.profileRequired"
  | "speedMeetings.errors.notEligible"
  | "speedMeetings.errors.tooEarly"
  | "speedMeetings.errors.past"
  | "speedMeetings.errors.hasRegistrations"
  | "speedMeetings.errors.belowConfirmed"
  | "speedMeetings.errors.interviewInProgress"
  | "speedMeetings.errors.notInterviewed"
  | "speedMeetings.errors.alreadyInterviewed"
  | "speedMeetings.errors.inPerson"
  | "speedMeetings.errors.notLive"
  | "speedMeetings.errors.notUrgent"
  | "speedMeetings.errors.invalidStatus"
  | "speedMeetings.errors.invalidForm"
  | "speedMeetings.errors.referenceUnavailable"
  | "speedMeetings.errors.listOutdated"
  | "speedMeetings.errors.tooManyRequests"
  | "speedMeetings.errors.unavailable"
  | "speedMeetings.errors.network"
  | "speedMeetings.errors.timeout"
  | "speedMeetings.errors.config"
  | "speedMeetings.errors.unexpected";

export interface SpeedMeetingErrorView {
  key: SpeedMeetingErrorKey;
  sessionExpired: boolean;
}

const CONFLICTS: Readonly<Record<string, SpeedMeetingErrorKey>> = {
  not_eligible: "speedMeetings.errors.notEligible",
  too_early: "speedMeetings.errors.tooEarly",
  past: "speedMeetings.errors.past",
  has_registrations: "speedMeetings.errors.hasRegistrations",
  below_confirmed: "speedMeetings.errors.belowConfirmed",
  interview_in_progress: "speedMeetings.errors.interviewInProgress",
  not_interviewed: "speedMeetings.errors.notInterviewed",
  already_interviewed: "speedMeetings.errors.alreadyInterviewed",
  in_person: "speedMeetings.errors.inPerson",
  not_live: "speedMeetings.errors.notLive",
  not_urgent: "speedMeetings.errors.notUrgent",
};

/** Erreur du client API → message (codes stables de l'API uniquement). */
export function describeSpeedMeetingError(error: ApiError): SpeedMeetingErrorView {
  const view = (key: SpeedMeetingErrorKey, sessionExpired = false) => ({ key, sessionExpired });
  switch (error.kind) {
    case "network":
      return view("speedMeetings.errors.network");
    case "timeout":
      return view("speedMeetings.errors.timeout");
    case "config":
      return view("speedMeetings.errors.config");
    case "parse":
      return view("speedMeetings.errors.unexpected");
    case "http":
      break;
  }
  const issues = error.problem?.errors ?? [];
  const has = (path: string, code: string) =>
    issues.some((issue) => issue.path === path && issue.code === code);
  switch (error.status) {
    case 401:
      return view("speedMeetings.errors.sessionExpired", true);
    case 403:
      if (has("company", "restricted")) return view("speedMeetings.errors.companyRestricted");
      if (has("company", "not_verified")) return view("speedMeetings.errors.notVerified");
      if (has("speedMeeting", "invitation_required")) {
        return view("speedMeetings.errors.invitationOnly");
      }
      return view("speedMeetings.errors.unexpected");
    case 404:
      return view("speedMeetings.errors.notFound");
    case 409: {
      if (has("company", "required")) return view("speedMeetings.errors.companyRequired");
      if (has("profile", "required")) return view("speedMeetings.errors.profileRequired");
      const known = issues.map((issue) => CONFLICTS[issue.code]).find((key) => key !== undefined);
      return view(known ?? "speedMeetings.errors.invalidStatus");
    }
    case 400:
      if (issues.some((issue) => issue.code === "unknown_or_inactive")) {
        return view("speedMeetings.errors.referenceUnavailable");
      }
      if (issues.some((issue) => issue.path === "cursor")) {
        return view("speedMeetings.errors.listOutdated");
      }
      return view("speedMeetings.errors.invalidForm");
    case 429:
      return view("speedMeetings.errors.tooManyRequests");
    default:
      return view(
        error.status >= 500
          ? "speedMeetings.errors.unavailable"
          : "speedMeetings.errors.unexpected",
      );
  }
}

/** Heure locale `HH:MM` d'un instant ISO (créneau). */
export function clockOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Actions du candidat selon l'événement et son inscription (mêmes règles que l'API). */
export function candidateActions(meeting: CandidateSpeedMeeting) {
  const open = meeting.status === "PUBLISHED" || meeting.status === "LIVE";
  const registration = meeting.registration;
  const status = registration?.status ?? null;
  const attendance = registration?.attendance ?? "NONE";
  const registered = status === "CONFIRMED" || status === "WAITLISTED";
  const invitedOnly = meeting.access === "INVITATION" && registration?.invited !== true;
  return {
    /** Inscription en un clic (ou confirmation d'une invitation). */
    canRegister:
      open && !registered && !invitedOnly && (meeting.eligible || registration?.invited === true),
    confirmsInvitation: status === "INVITED",
    canDecline: open && status === "INVITED",
    canUnregister: open && registered && (attendance === "NONE" || attendance === "CHECKED_IN"),
    canCheckIn:
      meeting.status === "LIVE" &&
      meeting.mode === "REMOTE" &&
      status === "CONFIRMED" &&
      attendance === "NONE",
    /** Salle d'attente : actualisation périodique tant que l'événement est en cours. */
    waiting:
      meeting.status === "LIVE" &&
      status === "CONFIRMED" &&
      (attendance === "CHECKED_IN" || attendance === "IN_INTERVIEW"),
  };
}

/** Actions de l'entreprise selon le statut de l'événement. */
export function meetingActions(
  meeting: Pick<RecruiterSpeedMeeting, "status" | "urgent" | "access">,
) {
  const { status } = meeting;
  return {
    canEdit: status === "DRAFT" || status === "PUBLISHED",
    canPublish: status === "DRAFT",
    canAlert:
      (status === "PUBLISHED" || status === "LIVE") &&
      meeting.urgent &&
      meeting.access !== "INVITATION",
    canInvite: status === "PUBLISHED" || status === "LIVE",
    canOpen: status === "PUBLISHED",
    canClose: status === "LIVE",
    canCancel: status === "DRAFT" || status === "PUBLISHED",
  };
}

/** Déroulement : actions permises sur une inscription (événement en cours ; absence aussi après la clôture). */
export function attendanceActions(
  registration: Pick<RecruiterRegistration, "status" | "attendance">,
  meetingStatus: RecruiterSpeedMeeting["status"],
): AttendanceAction[] {
  if (registration.status !== "CONFIRMED") return [];
  const live = meetingStatus === "LIVE";
  switch (registration.attendance) {
    case "NONE":
      return live ? ["check-in", "no-show"] : meetingStatus === "ENDED" ? ["no-show"] : [];
    case "CHECKED_IN":
      return live ? ["call", "no-show"] : meetingStatus === "ENDED" ? ["no-show"] : [];
    case "IN_INTERVIEW":
      return live ? ["finish"] : [];
    default:
      return [];
  }
}

/** Décision possible après l'entretien (ou une absence). */
export function canDecide(registration: Pick<RecruiterRegistration, "attendance">): boolean {
  return registration.attendance === "DONE" || registration.attendance === "NO_SHOW";
}

// Formulaire de l'entreprise.

export interface SpeedMeetingForm {
  title: string;
  description: string;
  city: (LabelledRef & { regionId: string }) | null;
  mode: SpeedMeetingMode;
  address: string;
  visioUrl: string;
  access: SpeedMeetingAccess;
  urgent: boolean;
  /** `AAAA-MM-JJ` et `HH:MM`, heure du Maroc. */
  date: string;
  startTime: string;
  endTime: string;
  interviewMinutes: string;
  places: string;
  occupation: LabelledRef | null;
  regionId: string | null;
  minExperienceYears: string;
  skills: LabelledRef[];
  availableByEvent: boolean;
  /** Portée de l'alerte : nombre maximal de candidats ; vide : tous les éligibles. */
  alertReach: string;
}
export type SpeedMeetingField = keyof SpeedMeetingForm;
export type SpeedMeetingFormError =
  | "speedMeetings.form.required"
  | "speedMeetings.form.tooLong"
  | "speedMeetings.form.date"
  | "speedMeetings.form.pastDate"
  | "speedMeetings.form.time"
  | "speedMeetings.form.endBeforeStart"
  | "speedMeetings.form.number"
  | "speedMeetings.form.exceedsSlots"
  | "speedMeetings.form.httpsUrl";

export function speedMeetingFormFrom(meeting: RecruiterSpeedMeeting | null): SpeedMeetingForm {
  return {
    title: meeting?.title ?? "",
    description: meeting?.description ?? "",
    city: meeting?.city ?? null,
    mode: meeting?.mode ?? "REMOTE",
    address: meeting?.address ?? "",
    visioUrl: meeting?.visioUrl ?? "",
    access: meeting?.access ?? "REGISTRATION",
    urgent: meeting?.urgent ?? false,
    date: meeting?.date ?? "",
    startTime: meeting?.startTime ?? "",
    endTime: meeting?.endTime ?? "",
    interviewMinutes: meeting === null ? "10" : String(meeting.interviewMinutes),
    places: meeting === null ? "" : String(meeting.places),
    occupation: meeting?.criteria.occupation ?? null,
    regionId: meeting?.criteria.region?.id ?? null,
    minExperienceYears:
      meeting?.criteria.minExperienceYears == null
        ? ""
        : String(meeting.criteria.minExperienceYears),
    skills: meeting?.criteria.skills ?? [],
    availableByEvent: meeting?.criteria.availableByEvent ?? false,
    alertReach: meeting?.alertReach == null ? "" : String(meeting.alertReach),
  };
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const integer = (value: string, min: number, max: number) =>
  /^\d{1,4}$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

/** Créneaux de l'événement : durée ÷ durée d'un entretien (une place par créneau). */
export function slotCount(
  form: Pick<SpeedMeetingForm, "startTime" | "endTime" | "interviewMinutes">,
): number {
  if (
    !TIME.test(form.startTime) ||
    !TIME.test(form.endTime) ||
    !integer(form.interviewMinutes, 5, 60)
  ) {
    return 0;
  }
  const duration = minutesOf(form.endTime) - minutesOf(form.startTime);
  return duration <= 0 ? 0 : Math.floor(duration / Number(form.interviewMinutes));
}

/** Contrôles avant envoi ; `today` : date locale `AAAA-MM-JJ`. */
export function validateSpeedMeetingForm(
  form: SpeedMeetingForm,
  today: string,
): Partial<Record<SpeedMeetingField, SpeedMeetingFormError>> {
  const errors: Partial<Record<SpeedMeetingField, SpeedMeetingFormError>> = {};
  if (form.title.trim() === "") errors.title = "speedMeetings.form.required";
  else if (form.title.trim().length > 120) errors.title = "speedMeetings.form.tooLong";
  if (form.description.trim().length > 3000) errors.description = "speedMeetings.form.tooLong";
  if (form.city === null) errors.city = "speedMeetings.form.required";
  if (!validDate(form.date.trim())) errors.date = "speedMeetings.form.date";
  else if (form.date.trim() < today) errors.date = "speedMeetings.form.pastDate";
  if (!TIME.test(form.startTime.trim())) errors.startTime = "speedMeetings.form.time";
  if (!TIME.test(form.endTime.trim())) errors.endTime = "speedMeetings.form.time";
  else if (errors.startTime === undefined && minutesOf(form.endTime) <= minutesOf(form.startTime)) {
    errors.endTime = "speedMeetings.form.endBeforeStart";
  }
  if (!integer(form.interviewMinutes, 5, 60)) errors.interviewMinutes = "speedMeetings.form.number";
  if (!integer(form.places, 1, 500)) errors.places = "speedMeetings.form.number";
  else if (errors.endTime === undefined && Number(form.places) > slotCount(form)) {
    errors.places = "speedMeetings.form.exceedsSlots";
  }
  if (form.minExperienceYears.trim() !== "" && !integer(form.minExperienceYears, 0, 50)) {
    errors.minExperienceYears = "speedMeetings.form.number";
  }
  if (form.alertReach.trim() !== "" && !integer(form.alertReach, 1, 5000)) {
    errors.alertReach = "speedMeetings.form.number";
  }
  if (
    form.mode === "REMOTE" &&
    form.visioUrl.trim() !== "" &&
    !/^https:\/\/\S+$/.test(form.visioUrl.trim())
  ) {
    errors.visioUrl = "speedMeetings.form.httpsUrl";
  }
  if (form.address.trim().length > 200) errors.address = "speedMeetings.form.tooLong";
  return errors;
}

export function toSpeedMeetingInput(form: SpeedMeetingForm): SpeedMeetingInput {
  const optional = (value: string) => (value.trim() === "" ? null : value.trim());
  const count = (value: string) => (value.trim() === "" ? null : Number(value.trim()));
  return {
    title: form.title.trim(),
    description: optional(form.description),
    jobOfferId: null,
    cityId: form.city?.id ?? "",
    mode: form.mode,
    address: optional(form.address),
    visioUrl: form.mode === "REMOTE" ? optional(form.visioUrl) : null,
    access: form.access,
    urgent: form.urgent,
    date: form.date.trim(),
    startTime: form.startTime.trim(),
    endTime: form.endTime.trim(),
    interviewMinutes: Number(form.interviewMinutes),
    places: Number(form.places),
    criteria: {
      occupationId: form.occupation?.id ?? null,
      regionId: form.regionId,
      minExperienceYears: count(form.minExperienceYears),
      skillIds: form.skills.map((skill) => skill.id),
      availableByEvent: form.availableByEvent,
    },
    alertReach: count(form.alertReach),
  };
}

/** Changements faits depuis un écran (inscription, décision…) : les listes se rechargent au retour. */
let changes = 0;
export function markSpeedMeetingsChanged(): void {
  changes += 1;
}
export function speedMeetingsChangeVersion(): number {
  return changes;
}
