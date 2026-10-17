import { z } from "zod";
import { pageQuery } from "../candidate-jobs/pagination.js";
import { labelled, line } from "../candidate-profile/candidate-profile.schemas.js";
import { matchSchema } from "../matching/matching.schemas.js";
import { SPEED_MEETING_DECISIONS } from "../notifications/notifications.schemas.js";
import { paragraph } from "../recruiter/company.schemas.js";
import { calendarDate } from "../recruiter/recruiter-discovery.schemas.js";

// Speed Meeting et recrutement urgent (Lot 9, CDC §9.4, §15).

export const SPEED_MEETING_MODES = ["IN_PERSON", "REMOTE"] as const;
/** Accès (§9.4) : public, sur inscription (critères vérifiés), réservé aux candidats invités. */
export const SPEED_MEETING_ACCESS = ["PUBLIC", "REGISTRATION", "INVITATION"] as const;
/** Statuts : brouillon, publié, en cours, terminé, annulé (entreprise), retiré (modération, SM-10). */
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
export { SPEED_MEETING_DECISIONS };
export type SpeedMeetingDecision = (typeof SPEED_MEETING_DECISIONS)[number];

/** Fuseau des horaires saisis (marché initial : Maroc). */
export const SPEED_MEETING_TIME_ZONE = "Africa/Casablanca";
export const MAX_SKILL_CRITERIA = 10;
export const MAX_INVITATIONS_PER_CALL = 50;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "invalid_time" });
const minutesOf = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .regex(/^https:\/\/\S+$/, { message: "https_url" });

export const criteriaInputSchema = z.strictObject({
  /** Métier, ou famille de métiers (inclut ses métiers) : catégorie du CV vidéo publié. */
  occupationId: z.uuid().nullable().default(null),
  /** Région de la ville du candidat ou de sa zone de mobilité. */
  regionId: z.uuid().nullable().default(null),
  minExperienceYears: z.int().min(0).max(50).nullable().default(null),
  /** Compétences exigées (toutes) : profil ou CV vidéo publié. */
  skillIds: z
    .array(z.uuid())
    .max(MAX_SKILL_CRITERIA)
    .default([])
    .refine((ids) => new Set(ids).size === ids.length, { message: "duplicates" }),
  /** Disponible au plus tard le jour de l'événement. */
  availableByEvent: z.boolean().default(false),
});

/**
 * Événement (§9.4 « Création ») : poste, ville, mode présentiel ou distant, date, horaires (heure du Maroc), durée
 * des entretiens, places et critères. Objet strict : aucun identifiant d'entreprise (celle de la session).
 */
export const speedMeetingInputSchema = z
  .strictObject({
    title: line(120),
    description: paragraph(3000).nullable().default(null),
    /** Offre de l'entreprise liée (facultative). */
    jobOfferId: z.uuid().nullable().default(null),
    cityId: z.uuid(),
    mode: z.enum(SPEED_MEETING_MODES),
    /** Lieu (présentiel). */
    address: line(200).nullable().default(null),
    /** Lien de visio (distant), révélé au candidat appelé seulement. */
    visioUrl: httpsUrl.nullable().default(null),
    access: z.enum(SPEED_MEETING_ACCESS),
    urgent: z.boolean().default(false),
    date: calendarDate,
    startTime: time,
    endTime: time,
    interviewMinutes: z.int().min(5).max(60),
    places: z.int().min(1).max(500),
    criteria: criteriaInputSchema.default({
      occupationId: null,
      regionId: null,
      minExperienceYears: null,
      skillIds: [],
      availableByEvent: false,
    }),
    /** Portée de l'alerte urgente : nombre maximal de candidats notifiés ; `null` : tous les candidats éligibles. */
    alertReach: z.int().min(1).max(5000).nullable().default(null),
  })
  .superRefine((input, context) => {
    const duration = minutesOf(input.endTime) - minutesOf(input.startTime);
    if (duration <= 0) {
      context.addIssue({ code: "custom", path: ["endTime"], message: "before_start" });
      return;
    }
    // Une place par créneau : jamais plus de places que de créneaux (aucun surbooking).
    if (input.places * input.interviewMinutes > duration) {
      context.addIssue({ code: "custom", path: ["places"], message: "exceeds_slots" });
    }
    if (input.mode === "IN_PERSON" && input.visioUrl !== null) {
      context.addIssue({ code: "custom", path: ["visioUrl"], message: "remote_only" });
    }
  });
export type SpeedMeetingInput = z.output<typeof speedMeetingInputSchema>;

export const cancelInputSchema = z.strictObject({ reason: paragraph(1000) });
/** Retrait par la modération (SM-10) : motif obligatoire, consigné dans le journal. */
export const removalInputSchema = z.strictObject({ reason: paragraph(1000) });

/** Curseur des inscriptions (SM-9) : rang (statut), clé (créneau ou date, exacte), identifiant. */
export interface RegistrationCursor {
  rank: number;
  key: string;
  id: string;
}
const registrationCursorShape = z.strictObject({
  r: z.int().min(0).max(3),
  k: z.string().regex(/^-?\d{1,20}(\.\d{1,12})?$/),
  id: z.uuid(),
});
export function encodeRegistrationCursor(cursor: RegistrationCursor): string {
  return Buffer.from(
    JSON.stringify({ r: cursor.rank, k: cursor.key, id: cursor.id }),
    "utf8",
  ).toString("base64url");
}
export function decodeRegistrationCursor(raw: string): RegistrationCursor | null {
  if (!/^[A-Za-z0-9_-]{1,512}$/.test(raw)) return null;
  try {
    const parsed = registrationCursorShape.safeParse(
      JSON.parse(Buffer.from(raw, "base64url").toString("utf8")),
    );
    return parsed.success ? { rank: parsed.data.r, key: parsed.data.k, id: parsed.data.id } : null;
  } catch {
    return null;
  }
}
export const registrationsQuerySchema = z.strictObject({
  status: z.enum(REGISTRATION_STATUSES).optional(),
  cursor: z
    .string()
    .transform((value, context) => {
      const cursor = decodeRegistrationCursor(value);
      if (cursor === null) {
        context.addIssue({ code: "custom", message: "invalid_cursor" });
        return z.NEVER;
      }
      return cursor;
    })
    .optional(),
  limit: pageQuery.limit,
});
export type RegistrationsQuery = z.output<typeof registrationsQuerySchema>;
export const decisionInputSchema = z.strictObject({ decision: z.enum(SPEED_MEETING_DECISIONS) });
export const invitationsInputSchema = z.strictObject({
  /** Candidats désignés par leur CV vidéo publié (fil des talents) ; invitation collective jusqu'à 50. */
  videoCvIds: z
    .array(z.uuid())
    .min(1)
    .max(MAX_INVITATIONS_PER_CALL)
    .refine((ids) => new Set(ids).size === ids.length, { message: "duplicates" }),
});
export const alertsConsentSchema = z.strictObject({ enabled: z.boolean() });

const booleanParam = z.enum(["true", "false"]).transform((value) => value === "true");
export const recruiterListQuerySchema = z.strictObject({
  status: z.enum(SPEED_MEETING_STATUSES).optional(),
  ...pageQuery,
});
export type RecruiterListQuery = z.output<typeof recruiterListQuerySchema>;
export const candidateListQuerySchema = z.strictObject({
  /** Événements d'une entreprise (espace de l'entreprise). */
  companyId: z.uuid().optional(),
  /** Mes inscriptions seulement (passées comprises). */
  mine: booleanParam.default(false),
  ...pageQuery,
});
export type CandidateListQuery = z.output<typeof candidateListQuerySchema>;

// Réponses (documentation OpenAPI). Le candidat est désigné auprès de l'entreprise par son nom et, s'il est visible
// par elle, par son CV vidéo publié ; jamais de coordonnées.

const reference = z.object(labelled);
const counts = z.object({
  confirmed: z.int(),
  waitlisted: z.int(),
  invited: z.int(),
  declined: z.int(),
  cancelled: z.int(),
  checkedIn: z.int(),
  inInterview: z.int(),
  done: z.int(),
  noShow: z.int(),
  decisions: z.record(z.enum(SPEED_MEETING_DECISIONS), z.int()),
});
const schedule = {
  date: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  interviewMinutes: z.int(),
  places: z.int(),
  /** Places encore libres. */
  placesLeft: z.int(),
};
const criteria = z.object({
  occupation: reference.nullable(),
  region: reference.nullable(),
  minExperienceYears: z.int().nullable(),
  skills: z.array(reference),
  availableByEvent: z.boolean(),
});
const common = {
  id: z.uuid(),
  status: z.enum(SPEED_MEETING_STATUSES),
  title: z.string(),
  description: z.string().nullable(),
  city: z.object({ ...labelled, regionId: z.uuid() }),
  mode: z.enum(SPEED_MEETING_MODES),
  address: z.string().nullable(),
  access: z.enum(SPEED_MEETING_ACCESS),
  urgent: z.boolean(),
  ...schedule,
  criteria,
  cancelReason: z.string().nullable(),
};
const removal = z.object({ reason: z.string(), removedAt: z.string() }).nullable();

export const recruiterSpeedMeetingSchema = z.object({
  ...common,
  jobOffer: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  visioUrl: z.string().nullable(),
  alertReach: z.int().nullable(),
  /** Alerte urgente envoyée (date, nombre de candidats notifiés). */
  alert: z.object({ sentAt: z.string(), count: z.int() }).nullable(),
  /** Tableau de bord (§9.4 « Suivi ») : inscrits, présents, entretiens réalisés et résultats. */
  dashboard: counts,
  /** Retrait par la modération : motif communiqué à l'entreprise. */
  removal,
  publishedAt: z.string().nullable(),
  openedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RecruiterSpeedMeetingView = z.infer<typeof recruiterSpeedMeetingSchema>;

const slot = z.object({ index: z.int(), startsAt: z.string() }).nullable();
export const recruiterRegistrationSchema = z.object({
  id: z.uuid(),
  status: z.enum(REGISTRATION_STATUSES),
  invited: z.boolean(),
  slot,
  waitlistPosition: z.int().nullable(),
  attendance: z.enum(ATTENDANCES),
  decision: z.enum(SPEED_MEETING_DECISIONS).nullable(),
  candidate: z.object({
    firstName: z.string(),
    lastName: z.string(),
    headline: z.string().nullable(),
    city: reference.nullable(),
    experienceYears: z.int(),
    /** CV vidéo publié, si le candidat est visible par l'entreprise (profil du fil des talents). */
    videoCvId: z.uuid().nullable(),
  }),
  checkedInAt: z.string().nullable(),
  calledAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type RecruiterRegistrationView = z.infer<typeof recruiterRegistrationSchema>;

export const liveSchema = z.object({
  /** Visio intégrée : fournisseur (D-013 / O-004) ; indisponible tant qu'il n'est pas choisi. */
  available: z.boolean(),
  provider: z.string().nullable(),
  /** Salle de l'entretien : identifiant, jeton court du participant, adresse du serveur (wss://…). */
  room: z.object({ id: z.string(), token: z.string(), url: z.string() }).nullable(),
});
export type LiveView = z.infer<typeof liveSchema>;

export const candidateRegistrationSchema = z.object({
  status: z.enum(REGISTRATION_STATUSES),
  invited: z.boolean(),
  slot,
  waitlistPosition: z.int().nullable(),
  attendance: z.enum(ATTENDANCES),
  decision: z.enum(SPEED_MEETING_DECISIONS).nullable(),
  /** Salle d'attente (distanciel) : rang de passage parmi les présents, entretien en cours. */
  queue: z
    .object({ position: z.int(), present: z.int(), interviewInProgress: z.boolean() })
    .nullable(),
  /** Entretien en cours (c'est votre tour) : lien de visio et visio intégrée. */
  session: z.object({ visioUrl: z.string().nullable(), live: liveSchema }).nullable(),
});

export const candidateSpeedMeetingSchema = z.object({
  ...common,
  company: z.object({ id: z.uuid(), name: z.string() }),
  /** Critères satisfaits (accès sur inscription) ; toujours vrai pour un accès public ou une invitation. */
  eligible: z.boolean(),
  registration: candidateRegistrationSchema.nullable(),
});
export type CandidateSpeedMeetingView = z.infer<typeof candidateSpeedMeetingSchema>;

/** Speed Meeting recommandé au candidat : compatibilité avec son CV structuré et explication (moteur du §8). */
export const recommendedSpeedMeetingSchema = z.object({
  speedMeeting: candidateSpeedMeetingSchema,
  match: matchSchema,
});
export type RecommendedSpeedMeetingView = z.infer<typeof recommendedSpeedMeetingSchema>;

/** Événement vu par l'administration (SM-10) : entreprise, statut, signalements en cours, journal. */
export const adminSpeedMeetingSchema = recruiterSpeedMeetingSchema.extend({
  company: z.object({ id: z.uuid(), name: z.string(), verificationStatus: z.string() }),
  openReports: z.int(),
  history: z.array(
    z.object({
      decision: z.string(),
      reason: z.string().nullable(),
      moderatorRole: z.string(),
      createdAt: z.string(),
    }),
  ),
});
export type AdminSpeedMeetingView = z.infer<typeof adminSpeedMeetingSchema>;
