import { z } from "zod";
import { APPLICATION_STATUSES } from "../candidate-jobs/candidate-jobs.schemas.js";
import { pageQuery } from "../candidate-jobs/pagination.js";
import { INVITATION_KINDS, INVITATION_STATUSES } from "../invitations/invitations.schemas.js";

/**
 * Notifications dans l'application (CDC §9.2) : nouveau message, candidature reçue ou retirée (entreprise),
 * changement de statut dont « consultée » (candidat), invitation (candidat), réponse à une invitation (entreprise).
 * Modération : lot administration.
 */
export const NOTIFICATION_TYPES = [
  "MESSAGE",
  "APPLICATION_RECEIVED",
  "APPLICATION_STATUS",
  "APPLICATION_WITHDRAWN",
  "INVITATION",
  "INVITATION_RESPONSE",
  // Décisions de l'administration (Lot 3.K, §10 « décision et notification »).
  "COMPANY_VERIFICATION",
  "VIDEO_CV_MODERATION",
  "REPORT_HANDLED",
  // Speed Meeting (Lot 9, §9.4) : alerte urgente, invitation, place obtenue, annulation, rappels, appel, décision.
  "SPEED_MEETING",
  // Lot 10 (§10) : communication de l'administration, offre retirée, décision sur une compétence proposée.
  "ANNOUNCEMENT",
  "JOB_OFFER_REMOVED",
  "SKILL_PROPOSAL",
  // Recruteur (D-074) : nouveaux CV vidéo compatibles avec ses offres ou son entreprise, à la fréquence choisie.
  "TALENT_DIGEST",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Événement d'une notification de Speed Meeting (`data.kind`). */
export const SPEED_MEETING_NOTIFICATION_KINDS = [
  "ALERT",
  "INVITATION",
  "PROMOTED",
  "CANCELLED",
  "REMINDER_EVENT",
  "REMINDER_SLOT",
  "CALLED",
  "DECISION",
  // Entreprise : événement retiré par la modération (SM-10).
  "REMOVED",
] as const;
export type SpeedMeetingNotificationKind = (typeof SPEED_MEETING_NOTIFICATION_KINDS)[number];
export const SPEED_MEETING_DECISIONS = [
  "SHORTLISTED",
  "FURTHER_INTERVIEW",
  "HIRED",
  "REJECTED",
  "TO_REVIEW",
] as const;

/** Notifications envoyées aussi en push (§9.2 : nouveau message, invitation à entretien). */
export const PUSH_PLATFORMS = ["IOS", "ANDROID"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

const booleanParam = z.enum(["true", "false"]).transform((value) => value === "true");
export const notificationsQuerySchema = z.strictObject({
  unreadOnly: booleanParam.default(false),
  ...pageQuery,
});
export type NotificationsQuery = z.output<typeof notificationsQuerySchema>;

/** Jeton natif de l'appareil (APNs ou FCM, D-015 à valider) : jamais journalisé en entier. */
export const deviceInputSchema = z.strictObject({
  platform: z.enum(PUSH_PLATFORMS),
  token: z.string().regex(/^[A-Za-z0-9:_.-]{16,4096}$/),
});
export type DeviceInput = z.output<typeof deviceInputSchema>;
export const deviceRemovalSchema = z.strictObject({ token: deviceInputSchema.shape.token });

// Réponses (documentation OpenAPI). Aucun identifiant de compte ; nom du candidat pour l'entreprise seulement.

export const notificationSchema = z.object({
  id: z.uuid(),
  type: z.enum(NOTIFICATION_TYPES),
  read: z.boolean(),
  createdAt: z.string(),
  /** Nouveaux messages regroupés par conversation (MESSAGE) ; nouveaux talents compatibles (TALENT_DIGEST). */
  count: z.int().nullable(),
  /** Statut de la candidature (APPLICATION_STATUS) ou de l'invitation (INVITATION_RESPONSE). */
  status: z
    .enum([
      ...APPLICATION_STATUSES,
      ...INVITATION_STATUSES,
      // Entreprise (COMPANY_VERIFICATION), CV vidéo (VIDEO_CV_MODERATION), signalement (REPORT_HANDLED).
      "VERIFIED",
      "REJECTED",
      "RESTRICTED",
      "REFUSED",
      // CV vidéo retiré du fil public par la modération (VIDEO_CV_MODERATION).
      "PUBLIC_LISTING_REMOVED",
      "RESOLVED",
      "DISMISSED",
    ])
    .nullable(),
  invitationKind: z.enum(INVITATION_KINDS).nullable(),
  target: z.object({
    conversationId: z.uuid().nullable(),
    applicationId: z.uuid().nullable(),
    invitationId: z.uuid().nullable(),
    videoCvId: z.uuid().nullable(),
    reportId: z.uuid().nullable(),
    speedMeetingId: z.uuid().nullable(),
    jobOfferId: z.uuid().nullable(),
  }),
  jobTitle: z.string().nullable(),
  /** Entreprise (vue candidat). */
  companyName: z.string().nullable(),
  /** Candidat (vue entreprise) ; `null` après un retrait de candidature (O-041). */
  candidateName: z.string().nullable(),
  /** Speed Meeting (SPEED_MEETING) : événement de la notification, intitulé, début, décision éventuelle. */
  speedMeeting: z
    .object({
      kind: z.enum(SPEED_MEETING_NOTIFICATION_KINDS),
      title: z.string(),
      startsAt: z.string(),
      urgent: z.boolean(),
      decision: z.enum(SPEED_MEETING_DECISIONS).nullable(),
    })
    .nullable(),
  /** Communication de l'administration (ANNOUNCEMENT). */
  announcement: z.object({ title: z.string(), body: z.string() }).nullable(),
  /** Offre retirée par l'administration (JOB_OFFER_REMOVED) : motif. */
  removalReason: z.string().nullable(),
  /** Compétence proposée (SKILL_PROPOSAL) : libellé, décision, ajout au profil, motif d'un refus. */
  skillProposal: z
    .object({
      label: z.string(),
      status: z.enum(["APPROVED", "REJECTED"]),
      addedToProfile: z.boolean(),
      reason: z.string().nullable(),
    })
    .nullable(),
});
export type NotificationView = z.infer<typeof notificationSchema>;

export const unreadSchema = z.object({
  unread: z.int(),
  unreadMessages: z.int(),
  unreadSpeedMeetings: z.int(),
});
export type UnreadView = z.infer<typeof unreadSchema>;
