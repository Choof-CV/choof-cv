// Contrat de `/v1/{candidate,recruiter}/conversations` et `/v1/{candidate,recruiter}/reports`
// (apps/api/src/messaging/messaging.schemas.ts, Lot 3.J).
import type { ApplicationStatus } from "../jobs/types.ts";

/** Partie d'une conversation : le candidat, ou l'entreprise. */
export const SIDES = ["CANDIDATE", "COMPANY"] as const;
export type Side = (typeof SIDES)[number];

export const MESSAGE_KINDS = ["TEXT", "ATTACHMENT", "SYSTEM"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
export const SYSTEM_EVENTS = [
  "APPLICATION_STATUS",
  "INVITATION_SENT",
  "INVITATION_RESPONSE",
] as const;
export type SystemEvent = (typeof SYSTEM_EVENTS)[number];

export const INVITATION_KINDS = ["APPLY", "INTERVIEW", "INFO_REQUEST"] as const;
export type InvitationKind = (typeof INVITATION_KINDS)[number];
export const INVITATION_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** Pièce jointe (choix d'Omar du 04/10/2026) : une par message, PDF ou image, 5 Mo au plus. */
export const ATTACHMENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];
export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const MESSAGE_MAX_LENGTH = 2000;

/** Conversation fermée à l'envoi : blocage par soi, par l'autre (sans le dire), retrait, invitation close. */
export const CLOSED_REASONS = ["BLOCKED", "UNAVAILABLE", "WITHDRAWN", "INVITATION_CLOSED"] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

export const REPORT_TARGETS = [
  "CONVERSATION",
  "MESSAGE",
  "VIDEO_CV",
  "SPEED_MEETING",
  "JOB_OFFER",
  "COMPANY",
  "CAMPAIGN",
  "LIVE_EVENT",
] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];
/** Catégories PROVISOIRES (décision ouverte O-047). */
export const REPORT_CATEGORIES = ["SPAM", "HARASSMENT", "INAPPROPRIATE", "FRAUD", "OTHER"] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export const REPORT_STATUSES = ["OPEN", "IN_REVIEW", "RESOLVED", "DISMISSED"] as const;

export interface Conversation {
  id: string;
  job: { id: string; title: string };
  /** Autre partie : l'entreprise (vue candidat) ou le candidat (vue entreprise ; nom `null` après retrait). */
  counterpart: { side: Side; name: string | null; headline: string | null };
  applicationId: string | null;
  applicationStatus: ApplicationStatus | null;
  invitationId: string | null;
  openedBy: Side;
  lastMessage: {
    kind: MessageKind;
    mine: boolean;
    excerpt: string | null;
    attachmentFilename: string | null;
    systemEvent: SystemEvent | null;
    createdAt: string;
  } | null;
  unreadCount: number;
  archived: boolean;
  blockedByMe: boolean;
  canSend: boolean;
  closedReason: ClosedReason | null;
  lastActivityAt: string;
  createdAt: string;
}

export interface Message {
  id: string;
  kind: MessageKind;
  senderSide: Side | null;
  mine: boolean;
  body: string | null;
  system: {
    event: SystemEvent;
    status: ApplicationStatus | null;
    invitationKind: InvitationKind | null;
    invitationStatus: InvitationStatus | null;
  } | null;
  attachment: { filename: string; mimeType: AttachmentType; sizeBytes: number } | null;
  createdAt: string;
}

export interface Report {
  id: string;
  targetType: ReportTarget;
  targetId: string;
  category: ReportCategory;
  status: (typeof REPORT_STATUSES)[number];
  createdAt: string;
}

/** Ouverture : le candidat sur sa candidature ; l'entreprise sur une candidature reçue ou une invitation. */
export type OpenInput = { applicationId: string } | { invitationId: string };

export interface ReportInput {
  targetType: ReportTarget;
  targetId: string;
  category: ReportCategory;
  description: string | null;
}
