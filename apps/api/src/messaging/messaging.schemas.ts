import { z } from "zod";
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
} from "../candidate-jobs/candidate-jobs.schemas.js";
import { pageQuery } from "../candidate-jobs/pagination.js";
import { paragraph } from "../recruiter/company.schemas.js";
import {
  INVITATION_KINDS,
  INVITATION_STATUSES,
  type InvitationStatus,
} from "../invitations/invitations.schemas.js";

/** Partie d'une conversation : le candidat, ou l'entreprise (représentée par ses membres). */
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

/** Pièce jointe (choix d'Omar du 04/10/2026) : une par message, PDF ou image, 5 Mio au plus. */
export const ATTACHMENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_FILENAME_MAX_LENGTH = 150;
export const MESSAGE_MAX_LENGTH = 2000;

/** Signalement (§9.1, §10) : objets signalables, catégories PROVISOIRES (O-047). */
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
export const REPORT_CATEGORIES = ["SPAM", "HARASSMENT", "INAPPROPRIATE", "FRAUD", "OTHER"] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export const REPORT_STATUSES = ["OPEN", "IN_REVIEW", "RESOLVED", "DISMISSED"] as const;

/**
 * Conversation fermée à l'envoi (les messages restent lisibles) :
 * - BLOCKED : la partie connectée a bloqué l'autre ;
 * - UNAVAILABLE : l'autre partie l'a bloquée (sans le dire, pour ne pas exposer son choix) ;
 * - WITHDRAWN : candidature retirée (règle prudente, O-041) ;
 * - INVITATION_CLOSED : sans candidature, invitation refusée, annulée ou expirée.
 */
export const CLOSED_REASONS = ["BLOCKED", "UNAVAILABLE", "WITHDRAWN", "INVITATION_CLOSED"] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

/**
 * Règle d'ouverture et d'envoi, une seule définition : une relation légitime existe (§9.1 « après candidature,
 * invitation ou action autorisée ») et personne n'a bloqué l'autre.
 */
export function closedReason(state: {
  blockedByMe: boolean;
  blockedByOther: boolean;
  applicationStatus: ApplicationStatus | null;
  invitationStatus: InvitationStatus | null;
}): ClosedReason | null {
  if (state.blockedByMe) return "BLOCKED";
  if (state.blockedByOther) return "UNAVAILABLE";
  if (state.applicationStatus !== null) {
    return state.applicationStatus === "WITHDRAWN" ? "WITHDRAWN" : null;
  }
  return state.invitationStatus === "PENDING" || state.invitationStatus === "ACCEPTED"
    ? null
    : "INVITATION_CLOSED";
}

// Entrées.

/** Ouverture par le candidat : sur SA candidature uniquement. */
export const candidateOpenSchema = z.strictObject({ applicationId: z.uuid() });

/** Ouverture par l'entreprise : sur une candidature reçue OU une invitation qu'elle a envoyée. */
export const recruiterOpenSchema = z.union([
  z.strictObject({ applicationId: z.uuid() }),
  z.strictObject({ invitationId: z.uuid() }),
]);
export type RecruiterOpenInput = z.output<typeof recruiterOpenSchema>;

export const messageInputSchema = z.strictObject({ body: paragraph(MESSAGE_MAX_LENGTH) });

const booleanParam = z.enum(["true", "false"]).transform((value) => value === "true");
export const conversationsQuerySchema = z.strictObject({
  /** Conversations archivées (true) ou actives (false, par défaut). */
  archived: booleanParam.default(false),
  ...pageQuery,
});
export type ConversationsQuery = z.output<typeof conversationsQuerySchema>;
export const messagesQuerySchema = z.strictObject({ ...pageQuery });
export type MessagesQuery = z.output<typeof messagesQuerySchema>;

export const reportInputSchema = z
  .strictObject({
    targetType: z.enum(REPORT_TARGETS),
    targetId: z.uuid(),
    category: z.enum(REPORT_CATEGORIES),
    description: paragraph(1000).nullable().default(null),
  })
  .superRefine((input, context) => {
    if (input.category === "OTHER" && input.description === null) {
      context.addIssue({ code: "custom", path: ["description"], message: "required" });
    }
  });
export type ReportInput = z.output<typeof reportInputSchema>;

// Réponses (documentation OpenAPI). Jamais d'identifiant de compte ni de coordonnées.

const lastMessageSchema = z.object({
  kind: z.enum(MESSAGE_KINDS),
  mine: z.boolean(),
  /** Extrait (140 caractères au plus) d'un message texte. */
  excerpt: z.string().nullable(),
  attachmentFilename: z.string().nullable(),
  systemEvent: z.enum(SYSTEM_EVENTS).nullable(),
  createdAt: z.string(),
});

export const conversationSchema = z.object({
  id: z.uuid(),
  job: z.object({ id: z.uuid(), title: z.string() }),
  /** Autre partie : l'entreprise (vue candidat) ou le candidat (vue entreprise). */
  counterpart: z.object({
    side: z.enum(SIDES),
    /** `null` côté entreprise après un retrait de candidature (règle prudente O-041). */
    name: z.string().nullable(),
    headline: z.string().nullable(),
  }),
  applicationId: z.uuid().nullable(),
  applicationStatus: z.enum(APPLICATION_STATUSES).nullable(),
  invitationId: z.uuid().nullable(),
  openedBy: z.enum(SIDES),
  lastMessage: lastMessageSchema.nullable(),
  unreadCount: z.int(),
  archived: z.boolean(),
  blockedByMe: z.boolean(),
  canSend: z.boolean(),
  closedReason: z.enum(CLOSED_REASONS).nullable(),
  lastActivityAt: z.string(),
  createdAt: z.string(),
});
export type ConversationView = z.infer<typeof conversationSchema>;

export const messageSchema = z.object({
  id: z.uuid(),
  kind: z.enum(MESSAGE_KINDS),
  /** Partie auteur ; `null` pour un message système. */
  senderSide: z.enum(SIDES).nullable(),
  mine: z.boolean(),
  body: z.string().nullable(),
  system: z
    .object({
      event: z.enum(SYSTEM_EVENTS),
      status: z.enum(APPLICATION_STATUSES).nullable(),
      invitationKind: z.enum(INVITATION_KINDS).nullable(),
      invitationStatus: z.enum(INVITATION_STATUSES).nullable(),
    })
    .nullable(),
  attachment: z
    .object({
      filename: z.string(),
      mimeType: z.enum(ATTACHMENT_TYPES),
      sizeBytes: z.int(),
    })
    .nullable(),
  createdAt: z.string(),
});
export type MessageView = z.infer<typeof messageSchema>;

export const reportSchema = z.object({
  id: z.uuid(),
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.uuid(),
  category: z.enum(REPORT_CATEGORIES),
  status: z.enum(REPORT_STATUSES),
  createdAt: z.string(),
});
export type ReportView = z.infer<typeof reportSchema>;
