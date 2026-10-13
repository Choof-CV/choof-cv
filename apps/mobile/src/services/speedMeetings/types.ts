// Contrat de `/v1/{candidate,recruiter}/speed-meetings` (apps/api/src/speed-meetings/*, Lot 9, CDC §9.4).
import type { LabelledRef } from "../candidateProfile/types.ts";

export const SPEED_MEETING_MODES = ["IN_PERSON", "REMOTE"] as const;
export type SpeedMeetingMode = (typeof SPEED_MEETING_MODES)[number];
/** Accès (§9.4) : public, sur inscription (critères vérifiés), réservé aux invités. */
export const SPEED_MEETING_ACCESS = ["PUBLIC", "REGISTRATION", "INVITATION"] as const;
export type SpeedMeetingAccess = (typeof SPEED_MEETING_ACCESS)[number];
/** Statuts : brouillon, publié, en cours, terminé, annulé (entreprise), retiré (modération). */
export const SPEED_MEETING_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "LIVE",
  "ENDED",
  "CANCELLED",
  "REMOVED",
] as const;
export type SpeedMeetingStatus = (typeof SPEED_MEETING_STATUSES)[number];
export const REGISTRATION_STATUSES = [
  "INVITED",
  "CONFIRMED",
  "WAITLISTED",
  "DECLINED",
  "CANCELLED",
] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];
export const ATTENDANCES = ["NONE", "CHECKED_IN", "IN_INTERVIEW", "DONE", "NO_SHOW"] as const;
export type Attendance = (typeof ATTENDANCES)[number];
/** Décisions (§9.4) : présélection, entretien complémentaire, retenu, refusé, à revoir. */
export const SPEED_MEETING_DECISIONS = [
  "SHORTLISTED",
  "FURTHER_INTERVIEW",
  "HIRED",
  "REJECTED",
  "TO_REVIEW",
] as const;
export type SpeedMeetingDecision = (typeof SPEED_MEETING_DECISIONS)[number];

type CityRef = LabelledRef & { regionId: string };

export interface SpeedMeetingCriteria {
  occupation: LabelledRef | null;
  region: LabelledRef | null;
  minExperienceYears: number | null;
  skills: LabelledRef[];
  availableByEvent: boolean;
}

interface SpeedMeetingBase {
  id: string;
  status: SpeedMeetingStatus;
  title: string;
  description: string | null;
  city: CityRef;
  mode: SpeedMeetingMode;
  address: string | null;
  access: SpeedMeetingAccess;
  urgent: boolean;
  /** Date et horaires à l'heure du Maroc ; instants UTC. */
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
  interviewMinutes: number;
  places: number;
  placesLeft: number;
  criteria: SpeedMeetingCriteria;
  cancelReason: string | null;
}

export interface Dashboard {
  confirmed: number;
  waitlisted: number;
  invited: number;
  declined: number;
  cancelled: number;
  /** Présents (arrivés, en entretien ou entretien terminé). */
  checkedIn: number;
  inInterview: number;
  done: number;
  noShow: number;
  decisions: Record<SpeedMeetingDecision, number>;
}

export interface RecruiterSpeedMeeting extends SpeedMeetingBase {
  jobOffer: { id: string; title: string } | null;
  visioUrl: string | null;
  alertReach: number | null;
  alert: { sentAt: string; count: number } | null;
  dashboard: Dashboard;
  /** Retrait par la modération : motif communiqué à l'entreprise. */
  removal: { reason: string; removedAt: string } | null;
  publishedAt: string | null;
  openedAt: string | null;
  closedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Slot {
  index: number;
  startsAt: string;
}

export interface RecruiterRegistration {
  id: string;
  status: RegistrationStatus;
  invited: boolean;
  slot: Slot | null;
  waitlistPosition: number | null;
  attendance: Attendance;
  decision: SpeedMeetingDecision | null;
  candidate: {
    firstName: string;
    lastName: string;
    headline: string | null;
    city: LabelledRef | null;
    experienceYears: number;
    /** CV vidéo publié, si visible par l'entreprise (profil du fil des talents). */
    videoCvId: string | null;
  };
  checkedInAt: string | null;
  calledAt: string | null;
  finishedAt: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface CandidateRegistration {
  status: RegistrationStatus;
  invited: boolean;
  slot: Slot | null;
  waitlistPosition: number | null;
  attendance: Attendance;
  decision: SpeedMeetingDecision | null;
  /** Salle d'attente : rang parmi les présents, entretien en cours. */
  queue: { position: number; present: number; interviewInProgress: boolean } | null;
  /** C'est votre tour : lien de visio de l'entreprise, visio intégrée (D-013 / O-004). */
  session: {
    visioUrl: string | null;
    live: {
      available: boolean;
      provider: string | null;
      room: { id: string; token: string; url: string } | null;
    };
  } | null;
}

export interface CandidateSpeedMeeting extends SpeedMeetingBase {
  company: { id: string; name: string };
  eligible: boolean;
  registration: CandidateRegistration | null;
}

/** Événement envoyé (création, modification) : ni entreprise, ni statut. */
export interface SpeedMeetingInput {
  title: string;
  description: string | null;
  jobOfferId: string | null;
  cityId: string;
  mode: SpeedMeetingMode;
  address: string | null;
  visioUrl: string | null;
  access: SpeedMeetingAccess;
  urgent: boolean;
  date: string;
  startTime: string;
  endTime: string;
  interviewMinutes: number;
  places: number;
  criteria: {
    occupationId: string | null;
    regionId: string | null;
    minExperienceYears: number | null;
    skillIds: string[];
    availableByEvent: boolean;
  };
  alertReach: number | null;
}

export type CandidateAction = "register" | "decline" | "unregister" | "check-in";
export type AttendanceAction = "check-in" | "call" | "finish" | "no-show";
export type MeetingTransition = "publish" | "alert" | "open" | "close";
