import type { ApplicationStatus, JobSummary } from "../jobs/types.ts";

// Contrat : OpenAPI de apps/api, routes `/v1/recruiter/invitations*`, `/v1/recruiter/applications/{id}/…` et
// `/v1/candidate/invitations*` (Lot 3.I).

/** Inviter à postuler, inviter à un entretien, demander une information (CDC §7.2, §7.4). */
export const INVITATION_KINDS = ["APPLY", "INTERVIEW", "INFO_REQUEST"] as const;
export type InvitationKind = (typeof INVITATION_KINDS)[number];

/** En attente, acceptée (demande d'information : répondue), refusée, annulée, expirée. */
export const INVITATION_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** Présentiel ou téléphone (entretien vidéo dans l'application : hors Lot 3.I, A2). */
export const INTERVIEW_MODES = ["ON_SITE", "PHONE", "VIDEO"] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

export interface InvitationInterview {
  mode: InterviewMode;
  scheduledAt: string;
  /** Lieu (présentiel) ou consigne (téléphone). */
  details: string | null;
}

interface InvitationBase {
  id: string;
  kind: InvitationKind;
  status: InvitationStatus;
  applicationId: string | null;
  message: string | null;
  interview: InvitationInterview | null;
  answer: string | null;
  createdAt: string;
  respondedAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
}

/** Invitation reçue par le candidat : offre (résumé du fil des offres), actions possibles. */
export interface CandidateInvitation extends InvitationBase {
  job: JobSummary;
  canAccept: boolean;
  canDecline: boolean;
  canAnswer: boolean;
  /** Invitation à postuler acceptée, offre ouverte, sans candidature : « Postuler » (parcours du Lot 3.F). */
  canApply: boolean;
}

/** Invitation envoyée par l'entreprise. Candidat : nom seulement, s'il est encore visible ; aucune coordonnée. */
export interface RecruiterInvitation extends InvitationBase {
  job: { id: string; title: string };
  applicationStatus: ApplicationStatus | null;
  candidate: {
    firstName: string;
    lastName: string;
    headline: string | null;
    videoCvId: string | null;
  } | null;
  canCancel: boolean;
}

/** Corps de l'invitation à postuler : candidat désigné par son CV vidéo publié (comme dans le fil). */
export interface ApplyInvitationInput {
  videoCvId: string;
  jobOfferId: string;
  message?: string;
}

export interface InterviewInvitationInput {
  mode: InterviewMode;
  scheduledAt: string;
  details?: string;
  message?: string;
}

/** Saisie d'une invitation à un entretien : date (AAAA-MM-JJ) et heure (HH:MM) locales. */
export interface InterviewForm {
  mode: InterviewMode;
  date: string;
  time: string;
  details: string;
  message: string;
}
