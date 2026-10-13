import { z } from "zod";
import { line } from "../candidate-profile/candidate-profile.schemas.js";
import { paragraph } from "../recruiter/company.schemas.js";
import { liveSchema } from "../speed-meetings/speed-meetings.schemas.js";

/**
 * Directs (CDC §9.3) : événement emploi présenté par une entreprise vérifiée (public : candidats) et pitch présenté
 * par un candidat (public : entreprises vérifiées seulement). Aucun enregistrement vidéo.
 */
export const LIVE_EVENT_KINDS = ["EVENT", "PITCH"] as const;
export const LIVE_EVENT_STATUSES = ["SCHEDULED", "LIVE", "ENDED", "CANCELLED", "REMOVED"] as const;
export type LiveEventStatus = (typeof LIVE_EVENT_STATUSES)[number];

/** Délai de programmation : de maintenant à 90 jours ; démarrage possible 15 minutes avant l'heure prévue. */
export const LIVE_EVENT_HORIZON_DAYS = 90;
export const LIVE_EVENT_EARLY_START_MS = 15 * 60 * 1000;
/** Une question toutes les 3 secondes au plus, par participant. */
export const LIVE_CHAT_INTERVAL_MS = 3000;

export const liveEventInputSchema = z.strictObject({
  title: line(120).refine((value) => value.length >= 3, { message: "too_short" }),
  description: paragraph(2000).nullable().default(null),
  scheduledAt: z.iso.datetime({ offset: true }),
});
export type LiveEventInput = z.output<typeof liveEventInputSchema>;

export const liveMessageInputSchema = z.strictObject({ body: paragraph(500) });

export const liveMessagesQuerySchema = z.object({
  /** Messages après cet instant (ISO), pour le rafraîchissement du chat. */
  after: z.iso.datetime({ offset: true }).optional(),
});

export const liveEventSchema = z.object({
  id: z.uuid(),
  kind: z.enum(LIVE_EVENT_KINDS),
  title: z.string(),
  description: z.string().nullable(),
  scheduledAt: z.string(),
  status: z.enum(LIVE_EVENT_STATUSES),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  /** Entreprise (événement) ou candidat (pitch : prénom, initiale du nom, titre professionnel). */
  host: z.object({
    companyId: z.uuid().nullable(),
    name: z.string(),
    headline: z.string().nullable(),
  }),
  isHost: z.boolean(),
  banned: z.boolean(),
});
export type LiveEventView = z.infer<typeof liveEventSchema>;

export const liveMessageSchema = z.object({
  id: z.uuid(),
  author: z.string(),
  fromHost: z.boolean(),
  body: z.string(),
  createdAt: z.string(),
  /** Masqué par le présentateur (visible par lui seul, conservé pour les signalements). */
  hidden: z.boolean(),
});
export type LiveMessageView = z.infer<typeof liveMessageSchema>;

export const adminLiveEventSchema = liveEventSchema.extend({
  removalReason: z.string().nullable(),
  openReports: z.int(),
  messages: z.int(),
});
export type AdminLiveEventView = z.infer<typeof adminLiveEventSchema>;

export const liveEventsQuerySchema = z.object({
  status: z.enum(LIVE_EVENT_STATUSES).optional(),
});

export { liveSchema };
