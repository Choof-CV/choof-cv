import { z } from "zod";
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
  jobSummarySchema,
} from "../candidate-jobs/candidate-jobs.schemas.js";
import { pageQuery } from "../candidate-jobs/pagination.js";
import { line } from "../candidate-profile/candidate-profile.schemas.js";
import { paragraph } from "../recruiter/company.schemas.js";

/**
 * Types d'invitation (CDC §7.2, §7.4) : inviter à postuler, inviter à un entretien, demander une information.
 * Invitation collective, à un événement (Speed Meeting) ou à un entretien vidéo : hors Lot 3.I.
 */
export const INVITATION_KINDS = ["APPLY", "INTERVIEW", "INFO_REQUEST"] as const;
export type InvitationKind = (typeof INVITATION_KINDS)[number];

/** Statuts : en attente, acceptée (demande d'information : répondue), refusée, annulée, expirée. */
export const INVITATION_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** Modalités d'entretien du Lot 3.I : présentiel, téléphone (entretien vidéo dans l'application : A2, hors lot). */
export const INTERVIEW_MODES = ["ON_SITE", "PHONE"] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

/**
 * Transitions (mêmes règles que le déclencheur `invitations_guard`) : seule une invitation en attente change de
 * statut ; tous les autres statuts sont définitifs. Une demande d'information n'est ni acceptée ni refusée : elle
 * est « répondue » (ACCEPTED, avec la réponse du candidat).
 */
export const INVITATION_TRANSITIONS: Readonly<
  Record<InvitationStatus, readonly InvitationStatus[]>
> = {
  PENDING: ["ACCEPTED", "DECLINED", "CANCELLED", "EXPIRED"],
  ACCEPTED: [],
  DECLINED: [],
  CANCELLED: [],
  EXPIRED: [],
};

export function canTransition(
  kind: InvitationKind,
  from: InvitationStatus,
  to: InvitationStatus,
): boolean {
  if (kind === "INFO_REQUEST" && to === "DECLINED") return false;
  return INVITATION_TRANSITIONS[from].includes(to);
}

/** Actions du candidat selon le type et le statut. */
export function candidateActions(
  kind: InvitationKind,
  status: InvitationStatus,
): { canAccept: boolean; canDecline: boolean; canAnswer: boolean } {
  const pending = status === "PENDING";
  return {
    canAccept: pending && kind !== "INFO_REQUEST",
    canDecline: pending && kind !== "INFO_REQUEST",
    canAnswer: pending && kind === "INFO_REQUEST",
  };
}

/** L'entreprise annule une invitation tant qu'elle est en attente. */
export function canCancel(status: InvitationStatus): boolean {
  return status === "PENDING";
}

/**
 * Statuts de candidature après lesquels aucune invitation à un entretien ni demande d'information n'est envoyée,
 * et après lesquels celles en attente expirent : décision finale (retenue, refusée) ou retrait du candidat.
 */
export const CLOSED_APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  "HIRED",
  "REJECTED",
  "WITHDRAWN",
];

/** Horizon maximal d'un entretien proposé (jours). */
export const INTERVIEW_HORIZON_DAYS = 365;

/** Date d'entretien proposée : dans le futur et dans l'horizon ; sinon code d'erreur. */
export function interviewScheduleIssue(at: Date, now: Date): "past" | "too_far" | null {
  if (at.getTime() <= now.getTime()) return "past";
  if (at.getTime() > now.getTime() + INTERVIEW_HORIZON_DAYS * 24 * 60 * 60 * 1000) return "too_far";
  return null;
}

/**
 * Invitation à postuler (corps strict) : le candidat du fil, désigné par l'identifiant de son CV vidéo publié
 * (comme dans le fil, Lot 3.H), une offre de l'entreprise du recruteur et un mot facultatif. Aucun identifiant de
 * compte, de candidat, d'entreprise ou de recruteur n'est accepté.
 */
export const applyInvitationInputSchema = z.strictObject({
  videoCvId: z.uuid(),
  jobOfferId: z.uuid(),
  message: paragraph(1000).optional(),
});
export type ApplyInvitationInput = z.output<typeof applyInvitationInputSchema>;

/**
 * Invitation à un entretien (corps strict) : modalité, date et heure proposées (avec fuseau), lieu (présentiel :
 * obligatoire) ou consigne courte (téléphone : facultative), mot facultatif.
 */
export const interviewInvitationInputSchema = z
  .strictObject({
    mode: z.enum(INTERVIEW_MODES),
    scheduledAt: z.iso.datetime({ offset: true }),
    details: line(200).optional(),
    message: paragraph(1000).optional(),
  })
  .refine((value) => value.mode !== "ON_SITE" || value.details !== undefined, {
    path: ["details"],
    message: "required",
  });
export type InterviewInvitationInput = z.output<typeof interviewInvitationInputSchema>;

/** Demande d'information (corps strict) : une question. */
export const infoRequestInputSchema = z.strictObject({ question: paragraph(1000) });
export type InfoRequestInput = z.output<typeof infoRequestInputSchema>;

/** Réponse unique du candidat à une demande d'information (corps strict). */
export const answerInputSchema = z.strictObject({ answer: paragraph(2000) });

export const recruiterInvitationsQuerySchema = z.strictObject({
  kind: z.enum(INVITATION_KINDS).optional(),
  status: z.enum(INVITATION_STATUSES).optional(),
  /** Invitations liées à une candidature reçue (entretien, demande d'information, ou candidature issue d'une invitation). */
  applicationId: z.uuid().optional(),
  ...pageQuery,
});
export type RecruiterInvitationsQuery = z.output<typeof recruiterInvitationsQuerySchema>;

export const candidateInvitationsQuerySchema = z.strictObject({
  status: z.enum(INVITATION_STATUSES).optional(),
  ...pageQuery,
});
export type CandidateInvitationsQuery = z.output<typeof candidateInvitationsQuerySchema>;

// Réponses (documentation OpenAPI). Jamais de coordonnées (A12, §7.1) ni d'identifiant de compte.

const interviewSchema = z
  .object({
    mode: z.enum(INTERVIEW_MODES),
    scheduledAt: z.string(),
    /** Lieu (présentiel) ou consigne (téléphone). */
    details: z.string().nullable(),
  })
  .nullable();

const datesSchema = {
  createdAt: z.string(),
  respondedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  expiredAt: z.string().nullable(),
};

/** Invitation vue par le candidat : offre (résumé du Lot 3.F, avec l'entreprise), contenu, actions possibles. */
export const candidateInvitationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(INVITATION_KINDS),
  status: z.enum(INVITATION_STATUSES),
  job: jobSummarySchema,
  /** Candidature d'origine (entretien, demande d'information) ou issue de l'invitation (postuler). */
  applicationId: z.uuid().nullable(),
  message: z.string().nullable(),
  interview: interviewSchema,
  answer: z.string().nullable(),
  canAccept: z.boolean(),
  canDecline: z.boolean(),
  canAnswer: z.boolean(),
  /** Invitation à postuler acceptée, offre ouverte, pas encore de candidature : « Postuler » (parcours 3.F). */
  canApply: z.boolean(),
  ...datesSchema,
});
export type CandidateInvitationView = z.infer<typeof candidateInvitationSchema>;

/**
 * Invitation vue par l'entreprise. Candidat : nom et titre seulement, et uniquement s'il est encore visible par
 * l'entreprise (fil, Lot 3.H) ou lié par une candidature non retirée ; `videoCvId` (profil du fil) seulement s'il
 * est visible dans le fil. Réponse du candidat masquée après le retrait de sa candidature (O-041).
 */
export const recruiterInvitationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(INVITATION_KINDS),
  status: z.enum(INVITATION_STATUSES),
  job: z.object({ id: z.uuid(), title: z.string() }),
  applicationId: z.uuid().nullable(),
  applicationStatus: z.enum(APPLICATION_STATUSES).nullable(),
  candidate: z
    .object({
      firstName: z.string(),
      lastName: z.string(),
      headline: z.string().nullable(),
      videoCvId: z.uuid().nullable(),
    })
    .nullable(),
  message: z.string().nullable(),
  interview: interviewSchema,
  answer: z.string().nullable(),
  canCancel: z.boolean(),
  ...datesSchema,
});
export type RecruiterInvitationView = z.infer<typeof recruiterInvitationSchema>;
