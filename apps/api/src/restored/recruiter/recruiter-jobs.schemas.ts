import { z } from "zod";
import {
  APPLICATION_STATUSES,
  JOB_OFFER_STATUSES,
} from "../candidate-jobs/candidate-jobs.schemas.js";
import { pageQuery } from "../candidate-jobs/pagination.js";
import { labelled, line } from "../candidate-profile/candidate-profile.schemas.js";
import { LANGUAGE_LEVELS } from "../candidate-profile/candidate-sections.schemas.js";
import { paragraph } from "./company.schemas.js";
import { calendarDate } from "./recruiter-discovery.schemas.js";

export type JobOfferStatus = (typeof JOB_OFFER_STATUSES)[number];

/** Critères par offre (§7.4 « obligatoires et souhaités ») : listes lisibles et bornées. */
export const JOB_MAX_SKILLS = 20;
export const JOB_MAX_LANGUAGES = 10;

/**
 * Offre (création : POST ; modification : PUT, remplacement complet). Objet strict : aucun identifiant
 * d'entreprise, de recruteur ou de statut n'est accepté (l'entreprise est celle du compte de la session, le
 * statut change par les actions dédiées). Seuls l'intitulé et la description sont exigés pour un brouillon ; la
 * publication exige aussi métier, ville et type de contrat (section « publication » du service).
 */
export const jobOfferInputSchema = z.strictObject({
  title: line(120),
  description: paragraph(5000),
  missions: paragraph(5000).nullable().default(null),
  occupationId: z.uuid().nullable().default(null),
  sectorId: z.uuid().nullable().default(null),
  cityId: z.uuid().nullable().default(null),
  contractTypeId: z.uuid().nullable().default(null),
  minExperienceYears: z.int().min(0).max(50).nullable().default(null),
  remotePossible: z.boolean().default(false),
  requiresMobility: z.boolean().default(false),
  /** Date limite de candidature (§6.4) : instant ISO 8601 ; doit être future pour une offre publiée. */
  closesAt: z.iso.datetime({ offset: true }).nullable().default(null),
  /**
   * Critères du matching (§8, Lot 8) : date de prise de poste (`AAAA-MM-JJ`) et niveau de formation minimal.
   * Facultatifs ; ABSENTS d'une modification (PUT) : valeurs actuelles conservées (clients antérieurs au Lot 8).
   */
  startDate: calendarDate.nullable().optional(),
  educationLevelId: z.uuid().nullable().optional(),
  skills: z
    .array(z.strictObject({ skillId: z.uuid(), required: z.boolean() }))
    .max(JOB_MAX_SKILLS)
    .default([])
    .refine((items) => new Set(items.map((item) => item.skillId)).size === items.length, {
      message: "duplicates",
    }),
  languages: z
    .array(
      z.strictObject({
        languageId: z.uuid(),
        minLevel: z.enum(LANGUAGE_LEVELS).nullable().default(null),
        required: z.boolean(),
      }),
    )
    .max(JOB_MAX_LANGUAGES)
    .default([])
    .refine((items) => new Set(items.map((item) => item.languageId)).size === items.length, {
      message: "duplicates",
    }),
});
export type JobOfferInput = z.output<typeof jobOfferInputSchema>;

export const recruiterJobsQuerySchema = z.strictObject({
  status: z.enum(JOB_OFFER_STATUSES).optional(),
  ...pageQuery,
});
export type RecruiterJobsQuery = z.output<typeof recruiterJobsQuerySchema>;

// Réponses (documentation OpenAPI).
const reference = z.object(labelled);
export const recruiterJobSchema = z.object({
  id: z.uuid(),
  status: z.enum(JOB_OFFER_STATUSES),
  /** Offre visible des candidats : publiée et date limite non passée. */
  open: z.boolean(),
  title: z.string(),
  description: z.string(),
  missions: z.string().nullable(),
  occupation: reference.nullable(),
  sector: reference.nullable(),
  city: z.object({ ...labelled, regionId: z.uuid() }).nullable(),
  contractType: reference.nullable(),
  minExperienceYears: z.int().nullable(),
  remotePossible: z.boolean(),
  requiresMobility: z.boolean(),
  closesAt: z.string().nullable(),
  /** Date de prise de poste (`AAAA-MM-JJ`, §8 « Disponibilité »). */
  startDate: z.string().nullable(),
  /** Niveau de formation minimal (§8 « Langues et formation »). */
  educationLevel: reference.nullable(),
  skills: z.array(reference.extend({ required: z.boolean() })),
  languages: z.array(
    reference.extend({ minLevel: z.enum(LANGUAGE_LEVELS).nullable(), required: z.boolean() }),
  ),
  /** Conditions de publication encore manquantes. */
  missingForPublication: z.array(z.enum(["occupation", "city", "contractType"])),
  applications: z.object({
    total: z.int(),
    byStatus: z.record(z.enum(APPLICATION_STATUSES), z.int()),
  }),
  publishedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  /** Retrait par l'administration (Lot 10, §10) : offre clôturée, non republiable, motif. */
  removal: z.object({ reason: z.string(), removedAt: z.string() }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RecruiterJobView = z.infer<typeof recruiterJobSchema>;
