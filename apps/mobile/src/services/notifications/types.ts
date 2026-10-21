// Contrat de `/v1/notifications` et `/v1/devices` (apps/api/src/notifications/notifications.schemas.ts, Lot 3.J).
import type { ApplicationStatus } from "../jobs/types.ts";
import type { InvitationKind, InvitationStatus } from "../messaging/types.ts";
import type { SpeedMeetingDecision } from "../speedMeetings/types.ts";

/** Événements du CDC §9.2 notifiés dans l'application. */
export const NOTIFICATION_TYPES = [
  "MESSAGE",
  "APPLICATION_RECEIVED",
  "APPLICATION_STATUS",
  "APPLICATION_WITHDRAWN",
  "INVITATION",
  "INVITATION_RESPONSE",
  // Décisions de l'administration (Lot 3.K) : entreprise, CV vidéo, signalement traité.
  "COMPANY_VERIFICATION",
  "VIDEO_CV_MODERATION",
  "REPORT_HANDLED",
  // Speed Meeting (Lot 9, §9.4) : alerte urgente, invitation, place, annulation, rappels, appel, décision.
  "SPEED_MEETING",
  // Lot 10 (§10) : communication de l'administration, offre retirée, décision sur une compétence proposée.
  "ANNOUNCEMENT",
  "JOB_OFFER_REMOVED",
  "SKILL_PROPOSAL",
  // Recruteur (D-074) : nouveaux CV vidéo compatibles avec ses offres ou son entreprise (« Nouveaux talents »).
  "TALENT_DIGEST",
] as const;
export const SPEED_MEETING_NOTIFICATION_KINDS = [
  "ALERT",
  "INVITATION",
  "PROMOTED",
  "CANCELLED",
  "REMINDER_EVENT",
  "REMINDER_SLOT",
  "CALLED",
  "DECISION",
  // Entreprise : événement retiré par la modération.
  "REMOVED",
] as const;
export type SpeedMeetingNotificationKind = (typeof SPEED_MEETING_NOTIFICATION_KINDS)[number];
/** Statuts des décisions de l'administration portés par une notification. */
export const DECISION_STATUSES = [
  "VERIFIED",
  "REJECTED",
  "RESTRICTED",
  "REFUSED",
  // CV vidéo retiré du fil public par la modération.
  "PUBLIC_LISTING_REMOVED",
  "RESOLVED",
  "DISMISSED",
] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface AppNotification {
  id: string;
  type: NotificationType;
  read: boolean;
  createdAt: string;
  /** Nouveaux messages regroupés par conversation ; nouveaux talents compatibles (TALENT_DIGEST). */
  count: number | null;
  /** Statut de la candidature (APPLICATION_STATUS) ou de l'invitation (INVITATION_RESPONSE). */
  status: ApplicationStatus | InvitationStatus | DecisionStatus | null;
  invitationKind: InvitationKind | null;
  target: {
    conversationId: string | null;
    applicationId: string | null;
    invitationId: string | null;
    videoCvId: string | null;
    reportId: string | null;
    speedMeetingId: string | null;
    jobOfferId: string | null;
  };
  jobTitle: string | null;
  companyName: string | null;
  candidateName: string | null;
  speedMeeting: {
    kind: SpeedMeetingNotificationKind;
    title: string;
    startsAt: string;
    urgent: boolean;
    decision: SpeedMeetingDecision | null;
  } | null;
  announcement: { title: string; body: string } | null;
  removalReason: string | null;
  skillProposal: {
    label: string;
    status: "APPROVED" | "REJECTED";
    addedToProfile: boolean;
    reason: string | null;
  } | null;
}

export interface UnreadCounts {
  unread: number;
  unreadMessages: number;
  /** Optional for compatibility with an API without the dedicated counter. */
  unreadSpeedMeetings?: number;
}

export const PUSH_PLATFORMS = ["IOS", "ANDROID"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];
