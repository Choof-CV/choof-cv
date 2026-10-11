import { z } from "zod";
import { pageQuery } from "../candidate-jobs/pagination.js";
import {
  AVAILABILITIES,
  labelled,
  WORK_TYPES,
} from "../candidate-profile/candidate-profile.schemas.js";
import {
  educationSchema,
  experienceSchema,
  LANGUAGE_LEVELS,
} from "../candidate-profile/candidate-sections.schemas.js";

const booleanParam = z.enum(["true", "false"]).transform((value) => value === "true");

/** Date calendaire `AAAA-MM-JJ` réelle. */
export const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) => {
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    },
    { message: "invalid_date" },
  );

/** Liste d'identifiants dans la chaîne de requête : `skillIds=a,b` (5 au plus, sans doublon). */
const uuidList = z
  .string()
  .transform((value) => value.split(",").filter((item) => item !== ""))
  .pipe(
    z
      .array(z.uuid())
      .min(1)
      .max(5)
      .refine((ids) => new Set(ids).size === ids.length, { message: "duplicates" }),
  );

/**
 * Recherche dans le fil (chaîne de requête, objet strict : tout paramètre inconnu — dont un identifiant de
 * candidat ou d'entreprise — est refusé). Critères du CDC §7.3 disponibles dans le profil candidat : métier,
 * compétences, ville, région ou zone de mobilité, expérience, disponibilité, type de poste, langue et niveau,
 * niveau de formation. Nouveaux critères : un paramètre ici et une condition dans le dépôt. Filtres partagés avec
 * le tri par pertinence du matching (Lot 8).
 */
export const discoveryFilterShape = {
  q: z.string().trim().min(2).max(64).optional(),
  /** Métier, ou famille de métiers (inclut ses métiers) : catégorie du CV vidéo. */
  occupationId: z.uuid().optional(),
  /** Compétences exigées (toutes) : profil ou CV vidéo. */
  skillIds: uuidList.optional(),
  cityId: z.uuid().optional(),
  /** Région de la ville du candidat OU de sa zone de mobilité. */
  regionId: z.uuid().optional(),
  minExperienceYears: z.coerce.number().int().min(0).max(50).optional(),
  maxExperienceYears: z.coerce.number().int().min(0).max(50).optional(),
  /** Disponible immédiatement uniquement. */
  immediateOnly: booleanParam.optional(),
  /** Disponible au plus tard à cette date (immédiatement, ou à partir d'une date antérieure ou égale). */
  availableBy: calendarDate.optional(),
  workType: z.enum(WORK_TYPES).optional(),
  languageId: z.uuid().optional(),
  languageMinLevel: z.enum(LANGUAGE_LEVELS).optional(),
  /** Niveau d'études minimum (ordre de l'échelle du référentiel). */
  educationLevelId: z.uuid().optional(),
  sectorId: z.uuid().optional(),
  responsibilityLevelId: z.uuid().optional(),
  educationDomainId: z.uuid().optional(),
  remoteWork: booleanParam.optional(),
  contractTypeId: z.uuid().optional(),
  /** Search declared degree/certification titles; no invented domain taxonomy. */
  educationQuery: z.string().trim().min(2).max(64).optional(),
  certificationQuery: z.string().trim().min(2).max(64).optional(),
};

/** Cohérence des filtres : plage d'expérience, niveau de langue avec sa langue. */
export const refineDiscoveryFilters = (
  query: {
    minExperienceYears?: number;
    maxExperienceYears?: number;
    languageMinLevel?: string;
    languageId?: string;
  },
  context: z.RefinementCtx,
) => {
  if (
    query.minExperienceYears !== undefined &&
    query.maxExperienceYears !== undefined &&
    query.minExperienceYears > query.maxExperienceYears
  ) {
    context.addIssue({ code: "custom", path: ["maxExperienceYears"], message: "range" });
  }
  if (query.languageMinLevel !== undefined && query.languageId === undefined) {
    context.addIssue({
      code: "custom",
      path: ["languageMinLevel"],
      message: "language_required",
    });
  }
};

/**
 * Anti-répétition (§7.2 « éviter de reproposer excessivement les mêmes profils », Lot 10) : un CV vidéo vu au moins
 * `REPEAT_MAX_VIEWS` fois par le recruteur pendant `REPEAT_WINDOW` sort de son fil par défaut. Valeurs PROVISOIRES
 * (O-051). `includeSeen=true` : tous les profils (recherche ciblée).
 */
export const REPEAT_MAX_VIEWS = 3;
export const REPEAT_WINDOW = "7 days";

export const discoveryQuerySchema = z
  .strictObject({
    ...discoveryFilterShape,
    includeSeen: booleanParam.optional(),
    ...pageQuery,
  })
  .superRefine(refineDiscoveryFilters);
export type DiscoveryQuery = z.output<typeof discoveryQuerySchema>;
export type DiscoveryFilters = Omit<DiscoveryQuery, "cursor" | "limit">;

// Réponses (documentation OpenAPI). Jamais de coordonnées (A12, §7.1) ni d'identifiant de compte : le candidat est
// désigné par l'identifiant de son CV vidéo publié.
const reference = z.object(labelled);
export const discoveryCandidateSchema = z.object({
  /** Identifiant du CV vidéo publié : désigne le candidat dans l'espace recruteur. */
  id: z.uuid(),
  video: z.object({
    title: z.string(),
    durationMs: z.int(),
    width: z.int(),
    height: z.int(),
    /** Streaming adaptatif disponible (`…/video/stream.m3u8`) ; sinon lecture progressive (`…/video`). */
    hasStream: z.boolean(),
    /** Sous-titres saisis par le candidat (`…/subtitles`). */
    hasSubtitles: z.boolean(),
    occupation: reference.nullable(),
    skills: z.array(reference),
    publishedAt: z.string(),
  }),
  candidate: z.object({
    firstName: z.string(),
    lastName: z.string(),
    headline: z.string().nullable(),
    city: z.object({ ...labelled, regionId: z.uuid() }).nullable(),
    mobilityRegions: z.array(reference),
    availability: z.enum(AVAILABILITIES).nullable(),
    availableFrom: z.string().nullable(),
    workTypes: z.array(z.enum(WORK_TYPES)),
    /** Années d'expérience déclarées (somme des expériences, arrondie à l'année inférieure). */
    experienceYears: z.int(),
    skills: z.array(reference),
    languages: z.array(z.object({ language: reference, level: z.enum(LANGUAGE_LEVELS) })),
    hasPhoto: z.boolean(),
  }),
  isFavorite: z.boolean(),
});
export type DiscoveryCandidateView = z.infer<typeof discoveryCandidateSchema>;

export const discoveryCandidateDetailSchema = discoveryCandidateSchema.extend({
  experiences: z.array(experienceSchema.omit({ id: true, createdAt: true, updatedAt: true })),
  educations: z.array(educationSchema.omit({ id: true, createdAt: true, updatedAt: true })),
});
export type DiscoveryCandidateDetailView = z.infer<typeof discoveryCandidateDetailSchema>;

export const candidateFavoriteSchema = z.object({
  candidate: discoveryCandidateSchema,
  favoritedAt: z.string(),
});
export type CandidateFavoriteView = z.infer<typeof candidateFavoriteSchema>;
