import { z } from "zod";
import { labelled } from "../candidate-profile/candidate-profile.schemas.js";
import { LANGUAGE_LEVELS } from "../candidate-profile/candidate-sections.schemas.js";
import { pageQuery } from "./pagination.js";

/** Statuts d'une offre (cycle de vie géré par le futur espace recruteur, §7.4). */
export const JOB_OFFER_STATUSES = ["DRAFT", "PUBLISHED", "PAUSED", "CLOSED", "ARCHIVED"] as const;

/**
 * Disponibilité d'une offre pour le candidat : OPEN (publiée, date limite non passée), PAUSED (en pause),
 * CLOSED (clôturée, archivée ou date limite passée). Seule une offre OPEN est listée et accepte des candidatures.
 */
export const JOB_AVAILABILITIES = ["OPEN", "PAUSED", "CLOSED"] as const;
export type JobAvailability = (typeof JOB_AVAILABILITIES)[number];

/** Statuts de candidature du CDC §6.4, exactement : envoyée, consultée, présélectionnée, entretien, retenue,
 * refusée, retirée. */
export const APPLICATION_STATUSES = [
  "SENT",
  "VIEWED",
  "SHORTLISTED",
  "INTERVIEW",
  "HIRED",
  "REJECTED",
  "WITHDRAWN",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/**
 * Statuts depuis lesquels le candidat peut retirer sa candidature (règle conservatrice, décision ouverte) :
 * tant qu'aucune décision finale n'est prise. Retenue (HIRED) et refusée (REJECTED) sont des décisions finales ;
 * une candidature déjà retirée le reste.
 */
export const WITHDRAWABLE_STATUSES: readonly ApplicationStatus[] = [
  "SENT",
  "VIEWED",
  "SHORTLISTED",
  "INTERVIEW",
];

export function canWithdraw(status: ApplicationStatus): boolean {
  return WITHDRAWABLE_STATUSES.includes(status);
}

const booleanParam = z.enum(["true", "false"]).transform((value) => value === "true");

/**
 * Recherche d'offres (chaîne de requête, objet strict : tout paramètre inconnu — dont un identifiant de
 * candidat — est refusé). Critères du CDC §6.4 : mot-clé, métier, ville, type de contrat, expérience ; région et
 * télétravail (§7.3) en plus. Nouveaux critères : un paramètre ici et une condition dans le dépôt.
 */
export const jobSearchQuerySchema = z.strictObject({
  q: z.string().trim().min(2).max(64).optional(),
  /** Métier, ou famille de métiers (inclut ses métiers). */
  occupationId: z.uuid().optional(),
  cityId: z.uuid().optional(),
  regionId: z.uuid().optional(),
  contractTypeId: z.uuid().optional(),
  /** Offres accessibles avec au plus N années d'expérience (0 : débutant) ; les offres sans exigence incluses. */
  maxExperienceYears: z.coerce.number().int().min(0).max(50).optional(),
  remote: booleanParam.optional(),
  ...pageQuery,
});
export type JobSearchQuery = z.output<typeof jobSearchQuerySchema>;

export const pageOnlyQuerySchema = z.strictObject(pageQuery);
export type PageQuery = z.output<typeof pageOnlyQuerySchema>;

/**
 * Candidature (corps strict) : l'offre, le CV vidéo choisi et, éventuellement, le CV PDF du candidat. Aucun
 * identifiant de candidat, de propriétaire, de fichier ou de clé de stockage n'est accepté : le propriétaire est
 * celui de la session et le CV PDF est celui du candidat connecté (un seul CV par candidat, Lot 3.D).
 */
export const applicationInputSchema = z.strictObject({
  jobOfferId: z.uuid(),
  videoCvId: z.uuid(),
  attachCv: z.boolean().default(false),
});
export type ApplicationInput = z.output<typeof applicationInputSchema>;

// Réponses (documentation OpenAPI).
const reference = z.object(labelled);
export const jobSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  company: z.object({ id: z.uuid(), name: z.string() }),
  city: z.object({ ...labelled, regionId: z.uuid() }).nullable(),
  contractType: reference.nullable(),
  minExperienceYears: z.int().nullable(),
  remotePossible: z.boolean(),
  requiresMobility: z.boolean(),
  publishedAt: z.string().nullable(),
  closesAt: z.string().nullable(),
  availability: z.enum(JOB_AVAILABILITIES),
  isFavorite: z.boolean(),
  /** Candidature du candidat connecté à cette offre, s'il y en a une. */
  application: z.object({ id: z.uuid(), status: z.enum(APPLICATION_STATUSES) }).nullable(),
});
export type JobSummary = z.infer<typeof jobSummarySchema>;

export const jobDetailSchema = jobSummarySchema.extend({
  description: z.string(),
  missions: z.string().nullable(),
  occupation: reference.nullable(),
  sector: reference.nullable(),
  /** Date de prise de poste (`AAAA-MM-JJ`) et niveau de formation minimal (critères du §8, Lot 8). */
  startDate: z.string().nullable(),
  educationLevel: reference.nullable(),
  skills: z.array(reference.extend({ required: z.boolean() })),
  languages: z.array(
    reference.extend({ minLevel: z.enum(LANGUAGE_LEVELS).nullable(), required: z.boolean() }),
  ),
});
export type JobDetail = z.infer<typeof jobDetailSchema>;

export const favoriteSchema = z.object({ job: jobSummarySchema, favoritedAt: z.string() });
export type FavoriteView = z.infer<typeof favoriteSchema>;

export const applicationSchema = z.object({
  id: z.uuid(),
  status: z.enum(APPLICATION_STATUSES),
  job: jobSummarySchema,
  /** CV vidéo envoyé (figé) ; `id` NULL si le CV vidéo d'origine a été supprimé depuis. */
  videoCv: z.object({ id: z.uuid().nullable(), title: z.string(), durationMs: z.int() }),
  /** CV PDF joint (figé), ou `null`. */
  cv: z.object({ filename: z.string(), sizeBytes: z.int() }).nullable(),
  canWithdraw: z.boolean(),
  statusChangedAt: z.string(),
  withdrawnAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ApplicationView = z.infer<typeof applicationSchema>;

export const applicationDetailSchema = applicationSchema.extend({
  history: z.array(
    z.object({
      from: z.enum(APPLICATION_STATUSES).nullable(),
      to: z.enum(APPLICATION_STATUSES),
      at: z.string(),
    }),
  ),
});
export type ApplicationDetailView = z.infer<typeof applicationDetailSchema>;
