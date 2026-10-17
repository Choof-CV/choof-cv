import { z } from "zod";
import { pageQuery } from "../candidate-jobs/pagination.js";
import { paragraph } from "../recruiter/company.schemas.js";

// Administration de la plateforme (Lot 10, CDC §10) : statistiques, paramètres, référentiels, compétences proposées,
// gestion des offres, contenus (FAQ, règles, aide, textes légaux, bannières, communications).

// Paramètres (§10 « durée vidéo, limites, pondérations du matching et versions minimales » ; pondérations : Lot 8).

const version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/, { message: "invalid_version" });
const positive = z.int().min(1).max(100_000);

/** Remplacement complet ; `null` : aucune limite (ou aucune version minimale). */
export const settingsInputSchema = z
  .strictObject({
    videoCv: z.strictObject({
      minDurationSeconds: z.int().min(1).max(600),
      maxDurationSeconds: z.int().min(1).max(600),
    }),
    messaging: z.strictObject({
      maxMessagesPerMinute: positive.nullable(),
      maxUnansweredMessages: positive.nullable(),
      maxNewConversationsPerDay: positive.nullable(),
      maxReportsPerDay: positive.nullable(),
    }),
    recruiter: z.strictObject({
      unverifiedMaxOpenOffers: positive.nullable(),
      dailyInvitationLimit: positive.nullable(),
    }),
    app: z.strictObject({
      minVersionIos: version.nullable(),
      minVersionAndroid: version.nullable(),
    }),
  })
  .superRefine((input, context) => {
    if (input.videoCv.maxDurationSeconds < input.videoCv.minDurationSeconds) {
      context.addIssue({
        code: "custom",
        path: ["videoCv", "maxDurationSeconds"],
        message: "below_min",
      });
    }
  });
export type SettingsInput = z.output<typeof settingsInputSchema>;
export const settingsSchema = z.object({
  videoCv: z.object({ minDurationSeconds: z.int(), maxDurationSeconds: z.int() }),
  messaging: z.object({
    maxMessagesPerMinute: z.int().nullable(),
    maxUnansweredMessages: z.int().nullable(),
    maxNewConversationsPerDay: z.int().nullable(),
    maxReportsPerDay: z.int().nullable(),
  }),
  recruiter: z.object({
    unverifiedMaxOpenOffers: z.int().nullable(),
    dailyInvitationLimit: z.int().nullable(),
  }),
  app: z.object({ minVersionIos: z.string().nullable(), minVersionAndroid: z.string().nullable() }),
});
export type SettingsView = z.infer<typeof settingsSchema>;

/** Configuration publique de l'application (versions minimales) : lue sans session, au démarrage. */
export const appConfigSchema = z.object({
  minVersion: z.object({ ios: z.string().nullable(), android: z.string().nullable() }),
});

// Référentiels (§10 « métiers, secteurs, villes, compétences, contrats, langues »).

export const REFERENTIAL_TYPES = [
  "regions",
  "cities",
  "sectors",
  "occupations",
  "skills",
  "contract-types",
  "languages",
  "education-levels",
  "responsibility-levels",
  "education-domains",
] as const;
export type ReferentialType = (typeof REFERENTIAL_TYPES)[number];
export const TABLE_OF: Readonly<Record<ReferentialType, string>> = {
  regions: "regions",
  cities: "cities",
  sectors: "sectors",
  occupations: "occupations",
  skills: "skills",
  "contract-types": "contract_types",
  languages: "languages",
  "education-levels": "education_levels",
  "responsibility-levels": "responsibility_levels",
  "education-domains": "education_domains",
};
/** Synonymes : métiers et compétences seulement. */
export const WITH_SYNONYMS: readonly ReferentialType[] = ["occupations", "skills"];

const label = z.string().trim().min(1).max(200);
const synonyms = z
  .array(z.string().trim().min(1).max(200))
  .max(50)
  .refine((items) => new Set(items).size === items.length, { message: "duplicates" });

/** Champs modifiables ; le code est stable (jamais modifié) et chaque type a ses champs propres. */
export const referentialUpdateSchema = z.strictObject({
  labelFr: label,
  labelAr: label,
  sortOrder: z.int().min(0).max(100_000).default(0),
  isActive: z.boolean().default(true),
  synonymsFr: synonyms.optional(),
  synonymsAr: synonyms.optional(),
  /** Villes. */
  regionId: z.uuid().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  /** Métiers : famille parente (un métier) ; absente : famille. */
  parentId: z.uuid().nullable().optional(),
  /** Compétences. */
  status: z.enum(["APPROVED", "PENDING", "REJECTED"]).optional(),
});
export type ReferentialUpdate = z.output<typeof referentialUpdateSchema>;
export const referentialCreateSchema = referentialUpdateSchema.extend({
  code: z.string().trim().min(1).max(64),
});
export type ReferentialCreate = z.output<typeof referentialCreateSchema>;

/** Lignes au plus par import (taille des requêtes de l'API : 100 Ko) ; un fichier plus long est découpé. */
export const REFERENTIAL_IMPORT_MAX = 500;
const importCode = z.string().trim().min(1).max(64);

/**
 * Ligne d'un import de référentiel (fichier rempli par Choof CV, demande du 17/10/2026) : la valeur est désignée par
 * son CODE stable (créée si absente, mise à jour sinon), ses rattachements par le code de la région (villes) ou de
 * la famille (métiers ; absent : famille). Ordre et état facultatifs (valeur existante conservée, sinon 0 et actif).
 */
export const referentialImportRowSchema = z.strictObject({
  code: importCode,
  labelFr: label,
  labelAr: label,
  sortOrder: z.int().min(0).max(100_000).optional(),
  isActive: z.boolean().optional(),
  synonymsFr: synonyms.optional(),
  synonymsAr: synonyms.optional(),
  regionCode: importCode.optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  parentCode: importCode.optional(),
  status: z.enum(["APPROVED", "PENDING", "REJECTED"]).optional(),
});
export type ReferentialImportRow = z.output<typeof referentialImportRowSchema>;

/** `dryRun` (par défaut) : vérification seule, rien n'est enregistré ; sinon import complet ou rien. */
export const referentialImportSchema = z.strictObject({
  rows: z.array(referentialImportRowSchema).min(1).max(REFERENTIAL_IMPORT_MAX),
  dryRun: z.boolean().default(true),
});
export type ReferentialImport = z.output<typeof referentialImportSchema>;

/**
 * Bilan d'un import : valeurs créées, modifiées, inchangées et erreurs par ligne (`row` : rang dans `rows`, à partir
 * de 0). `applied` : enregistré (jamais en vérification seule, jamais avec une erreur).
 */
export const referentialImportReportSchema = z.object({
  applied: z.boolean(),
  created: z.int(),
  updated: z.int(),
  unchanged: z.int(),
  errors: z.array(z.object({ row: z.int(), path: z.string(), code: z.string() })),
});
export type ReferentialImportReport = z.infer<typeof referentialImportReportSchema>;

export const referentialsQuerySchema = z.strictObject({
  q: z.string().trim().min(1).max(64).optional(),
  active: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const adminReferentialSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  labelFr: z.string(),
  labelAr: z.string(),
  sortOrder: z.int(),
  isActive: z.boolean(),
  synonymsFr: z.array(z.string()).nullable(),
  synonymsAr: z.array(z.string()).nullable(),
  regionId: z.uuid().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  kind: z.string().nullable(),
  parentId: z.uuid().nullable(),
  status: z.string().nullable(),
  updatedAt: z.string(),
});
export type AdminReferentialView = z.infer<typeof adminReferentialSchema>;

// Compétences proposées par les candidats (§6.2 « ajout manuel contrôlé »).

export const skillProposalsQuerySchema = z.strictObject({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).default("PENDING"),
  ...pageQuery,
});
/** Validation : rattachement à une compétence existante, ou création de la compétence (libellés FR et AR). */
export const approveProposalSchema = z.union([
  z.strictObject({ skillId: z.uuid() }),
  z.strictObject({
    skill: z.strictObject({
      code: z.string().trim().min(1).max(64),
      labelFr: label,
      labelAr: label,
    }),
  }),
]);
export type ApproveProposal = z.output<typeof approveProposalSchema>;
export const rejectProposalSchema = z.strictObject({ reason: paragraph(1000) });
export const skillProposalSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]),
  candidate: z.object({ userId: z.uuid(), firstName: z.string(), lastName: z.string() }),
  createdAt: z.string(),
});
export type SkillProposalView = z.infer<typeof skillProposalSchema>;

// Offres (§10 « Entreprises : … gestion des offres »).

export const JOB_STATUSES = ["DRAFT", "PUBLISHED", "PAUSED", "CLOSED", "ARCHIVED"] as const;
export const adminJobsQuerySchema = z.strictObject({
  companyId: z.uuid().optional(),
  status: z.enum(JOB_STATUSES).optional(),
  q: z.string().trim().min(2).max(64).optional(),
  ...pageQuery,
});
export const removeJobSchema = z.strictObject({ reason: paragraph(1000) });
export const adminJobSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.enum(JOB_STATUSES),
  company: z.object({ id: z.uuid(), name: z.string(), verificationStatus: z.string() }),
  publishedAt: z.string().nullable(),
  applications: z.int(),
  removal: z.object({ reason: z.string(), removedAt: z.string() }).nullable(),
  createdAt: z.string(),
});
export type AdminJobView = z.infer<typeof adminJobSchema>;

// Contenus.

export const CONTENT_KINDS = [
  "FAQ",
  "RULES",
  "HELP",
  "TERMS",
  "PRIVACY",
  "DATA_PROCESSING",
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];
export const CONTENT_LANGUAGES = ["fr", "ar"] as const;
export const AUDIENCES = ["ALL", "CANDIDATE", "RECRUITER"] as const;

export const contentPageInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(100_000),
  published: z.boolean(),
});
export const contentPageSchema = z.object({
  kind: z.enum(CONTENT_KINDS),
  language: z.enum(CONTENT_LANGUAGES),
  title: z.string(),
  body: z.string(),
  version: z.int(),
  published: z.boolean(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type ContentPageView = z.infer<typeof contentPageSchema>;

/** Version publiée figée d'une page (Lot 10.B) : ce qu'un utilisateur a pu lire et accepter. */
export const contentVersionSchema = z.object({
  id: z.uuid(),
  kind: z.enum(CONTENT_KINDS),
  language: z.enum(CONTENT_LANGUAGES),
  version: z.int(),
  title: z.string(),
  publishedAt: z.string(),
  bodySha256: z.string(),
  /** Consentements qui désignent cette version. */
  acceptedCount: z.int(),
});
export type ContentVersionView = z.infer<typeof contentVersionSchema>;
export const contentVersionDetailSchema = contentVersionSchema.extend({ body: z.string() });
export type ContentVersionDetailView = z.infer<typeof contentVersionDetailSchema>;
export const contentVersionsQuerySchema = z.strictObject({
  kind: z.enum(CONTENT_KINDS).optional(),
  language: z.enum(CONTENT_LANGUAGES).optional(),
});

/** Consentement d'un compte (§11 « preuve de consentement ») : type, version acceptée, date, document lié. */
export const userConsentSchema = z.object({
  consentType: z.enum(["TERMS", "PRIVACY", "DATA_PROCESSING"]),
  /** `fr-v3` si un texte publié a été accepté ; sinon la version provisoire (aucun texte publié à l'inscription). */
  documentVersion: z.string(),
  documentLanguage: z.enum(CONTENT_LANGUAGES).nullable(),
  acceptedAt: z.string(),
  document: z
    .object({
      id: z.uuid(),
      version: z.int(),
      publishedAt: z.string(),
      bodySha256: z.string(),
    })
    .nullable(),
});
export type UserConsentView = z.infer<typeof userConsentSchema>;
export const publicPageQuerySchema = z.strictObject({
  language: z.enum(CONTENT_LANGUAGES).default("fr"),
});

const instant = z.iso.datetime({ offset: true });
export const bannerInputSchema = z
  .strictObject({
    audience: z.enum(AUDIENCES),
    language: z.enum(CONTENT_LANGUAGES),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(500).nullable().default(null),
    startsAt: instant,
    endsAt: instant,
    isActive: z.boolean().default(true),
  })
  .superRefine((input, context) => {
    if (new Date(input.endsAt).getTime() <= new Date(input.startsAt).getTime()) {
      context.addIssue({ code: "custom", path: ["endsAt"], message: "before_start" });
    }
  });
export type BannerInput = z.output<typeof bannerInputSchema>;
export const bannerSchema = z.object({
  id: z.uuid(),
  audience: z.enum(AUDIENCES),
  language: z.enum(CONTENT_LANGUAGES),
  title: z.string(),
  body: z.string().nullable(),
  startsAt: z.string(),
  endsAt: z.string(),
  isActive: z.boolean(),
});
export type BannerView = z.infer<typeof bannerSchema>;
export const bannersQuerySchema = z.strictObject({
  language: z.enum(CONTENT_LANGUAGES).default("fr"),
});

/** Communication de l'administration (§10 « notifications ») : dans l'application, push facultatif. */
export const announcementInputSchema = z.strictObject({
  audience: z.enum(AUDIENCES),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(1000),
  push: z.boolean().default(false),
});
export type AnnouncementInput = z.output<typeof announcementInputSchema>;

// Statistiques (§10 « comptes actifs, vidéos, offres, candidatures, conversion et modération » ; §14).

const counts = z.record(z.string(), z.int());
export const statsSchema = z.object({
  generatedAt: z.string(),
  accounts: z.object({
    byRoleAndStatus: z.record(z.string(), counts),
    registeredLast30Days: z.int(),
    verificationRate: z.number().nullable(),
    /**
     * §14 « origine » (A14) : inscriptions des 30 derniers jours par plateforme de l'application et par code de
     * source du lien d'inscription (20 premières sources). Le coût par inscription est calculé hors application.
     */
    originLast30Days: z.object({
      byPlatform: z.object({ ios: z.int(), android: z.int(), unknown: z.int() }),
      bySource: z.array(
        z.object({ source: z.string(), registrations: z.int(), verified: z.int() }),
      ),
    }),
  }),
  activation: z.object({
    candidatesWithProfile: z.int(),
    candidatesWithPublishedVideo: z.int(),
    candidatesWithApplication: z.int(),
    recruitersWithCompany: z.int(),
    companiesVerified: z.int(),
    companiesWithPublishedOffer: z.int(),
    recruitersWithSavedProfile: z.int(),
    /** CV vidéo publiés partagés dans le fil public visible sans compte (opt-in). */
    videosPubliclyListed: z.int(),
  }),
  videos: counts,
  offers: counts,
  applications: counts,
  recruitment: z.object({
    applicationsViewed: z.int(),
    shortlisted: z.int(),
    interviews: z.int(),
    hired: z.int(),
    speedMeetingDecisions: counts,
  }),
  engagement: z.object({
    messagesLast30Days: z.int(),
    jobFavorites: z.int(),
    candidateFavorites: z.int(),
    videoViewsLast30Days: z.int(),
    /** Recherches avec mot-clé ou filtre (événements analytiques, Lot V1). */
    searchesLast30Days: z.int(),
    /** Comptes (pseudonymes) actifs sur 7 jours, et ceux déjà actifs la semaine précédente. */
    activeUsersLast7Days: z.int(),
    returningUsersLast7Days: z.int(),
  }),
  moderation: z.object({
    reports: counts,
    averageHandlingHours: z.number().nullable(),
    videosRefused: z.int(),
    accountsSuspended: z.int(),
    deletionRequestsPending: z.int(),
    offersRemoved: z.int(),
    speedMeetingsRemoved: z.int(),
    /** CV vidéo retirés du fil public par la modération. */
    videosRemovedFromPublicFeed: z.int(),
  }),
  /** §14 « Technique » : erreurs de l'API et de l'application, échecs du traitement vidéo. */
  technical: z.object({
    apiErrorsLast7Days: z.int(),
    mobileErrorsLast7Days: z.int(),
    videoProcessingFailures: z.int(),
    videoFailureRate: z.number().nullable(),
    /**
     * §12.2 et §14 « délais » : requêtes des 7 derniers jours mesurées par l'API (de l'arrivée de la requête au
     * début de la réponse). Centiles estimés par tranches de durée ; envois de fichiers comptés à part.
     */
    responseTimes: z.object({
      requestsLast7Days: z.int(),
      medianMs: z.int().nullable(),
      p95Ms: z.int().nullable(),
      over2sRate: z.number().nullable(),
      serverErrorRate: z.number().nullable(),
      uploadsLast7Days: z.int(),
      uploadP95Ms: z.int().nullable(),
      slowestOperations: z.array(
        z.object({
          operation: z.string(),
          requests: z.int(),
          averageMs: z.int(),
          p95Ms: z.int(),
          over2sRate: z.number(),
        }),
      ),
    }),
    /**
     * §14 « disponibilité » observée par l'API : part des minutes des 7 derniers jours (depuis la première mesure)
     * où un processus de l'API tournait. Une panne du réseau ou de l'hébergeur n'y apparaît pas.
     */
    availability: z.object({
      last7Days: z.number().nullable(),
      observedSince: z.string().nullable(),
    }),
  }),
});
export type StatsView = z.infer<typeof statsSchema>;
