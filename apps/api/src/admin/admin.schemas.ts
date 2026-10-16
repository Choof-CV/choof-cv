import { z } from "zod";
import { ROLES } from "../auth/auth.constants.js";
import { pageQuery } from "../candidate-jobs/pagination.js";
import {
  subtitlesViewSchema,
  VIDEO_CV_STATUSES,
} from "../candidate-profile/candidate-video.schemas.js";
import {
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  REPORT_TARGETS,
} from "../messaging/messaging.schemas.js";
import { paragraph, VERIFICATION_STATUSES } from "../recruiter/company.schemas.js";

/** États d'un compte (§10 « suspendre, réactiver »). */
export const ACCOUNT_STATUSES = [
  "PENDING_VERIFICATION",
  "ACTIVE",
  "SUSPENDED",
  // Lot 10 : suppression du compte demandée (§11).
  "DELETION_PENDING",
] as const;
/** Urgence d'un signalement, déduite de sa catégorie (valeurs PROVISOIRES : O-048). */
export const REPORT_URGENCIES = ["LOW", "NORMAL", "HIGH"] as const;
export const REPORT_DECISIONS = ["ACTION_TAKEN", "NO_ACTION"] as const;
/** Journal (§10 « journal des décisions », §11) : objets et décisions. */
export const DECISION_OBJECTS = ["USER", "COMPANY", "REPORT", "VIDEO_CV"] as const;
export const DECISIONS = [
  "SUSPEND",
  "REINSTATE",
  "VERIFY",
  "REJECT",
  "RESTRICT",
  "REVIEW",
  "RESOLVE",
  "DISMISS",
  "APPROVE",
  "REMOVE",
] as const;
export type Decision = (typeof DECISIONS)[number];
export type DecisionObject = (typeof DECISION_OBJECTS)[number];

const search = z.string().trim().min(2).max(100).optional();

// Entrées : objets stricts (tout champ inconnu, dont un identifiant d'auteur, est refusé).

/** Motif obligatoire (décision qui pénalise : suspension, refus, restriction, retrait, traitement). */
export const reasonInputSchema = z.strictObject({ reason: paragraph(1000) });
/** Commentaire facultatif (réactivation, vérification, validation). */
export const optionalReasonSchema = z.strictObject({
  reason: paragraph(1000).nullable().default(null),
});
export const resolveInputSchema = z.strictObject({
  decision: z.enum(REPORT_DECISIONS),
  reason: paragraph(1000),
});

export const usersQuerySchema = z.strictObject({
  /** Adresse, téléphone, prénom, nom ou raison sociale (2 caractères au moins). */
  q: search,
  role: z.enum(ROLES).optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
  ...pageQuery,
});
export type UsersQuery = z.output<typeof usersQuerySchema>;

export const companiesQuerySchema = z.strictObject({
  q: search,
  verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
  ...pageQuery,
});
export type CompaniesQuery = z.output<typeof companiesQuerySchema>;

export const reportsQuerySchema = z.strictObject({
  /** `open` (par défaut) : à traiter (OPEN, IN_REVIEW) ; `closed` : traités ; `all`. */
  state: z.enum(["open", "closed", "all"]).default("open"),
  targetType: z.enum(REPORT_TARGETS).optional(),
  urgency: z.enum(REPORT_URGENCIES).optional(),
  ...pageQuery,
});
export type ReportsQuery = z.output<typeof reportsQuerySchema>;

export const videosQuerySchema = z.strictObject({
  /** `pending` (par défaut) : file de modération (nouvelles publications, vidéos signalées) ; `all`. */
  queue: z.enum(["pending", "all"]).default("pending"),
  status: z.enum(VIDEO_CV_STATUSES).optional(),
  ...pageQuery,
});
export type VideosQuery = z.output<typeof videosQuerySchema>;

// Réponses (documentation OpenAPI). Réservées aux comptes d'administration.

export const decisionSchema = z.object({
  id: z.uuid(),
  decision: z.enum(DECISIONS),
  reason: z.string().nullable(),
  moderatorRole: z.enum(["ADMIN", "MODERATOR"]),
  /** Auteur (compte d'administration) ; `null` si le compte a été supprimé. */
  moderatorId: z.uuid().nullable(),
  createdAt: z.string(),
});
export type DecisionView = z.infer<typeof decisionSchema>;

export const adminUserSchema = z.object({
  id: z.uuid(),
  role: z.enum(ROLES),
  status: z.enum(ACCOUNT_STATUSES),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  /** Prénom et nom (profil candidat ou représentant de l'entreprise) ; `null` si non renseignés. */
  name: z.string().nullable(),
  company: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  suspendedAt: z.string().nullable(),
  suspensionReason: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminUserView = z.infer<typeof adminUserSchema>;

export const adminUserDetailSchema = adminUserSchema.extend({
  activity: z.object({
    applications: z.int(),
    videoCvs: z.int(),
    reportsFiled: z.int(),
    /** Signalements visant ses messages, ses conversations ou son CV vidéo. */
    reportsReceived: z.int(),
  }),
  history: z.array(decisionSchema),
});
export type AdminUserDetailView = z.infer<typeof adminUserDetailSchema>;

const reference = z.object({ id: z.uuid(), labelFr: z.string() });
export const adminCompanySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  verificationReason: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  decidedAt: z.string().nullable(),
  sector: reference.nullable(),
  city: reference.nullable(),
  sizeRange: z.string().nullable(),
  description: z.string().nullable(),
  websiteUrl: z.string().nullable(),
  socialUrls: z.array(z.string()),
  /** Représentant (§7.1) : données de vérification. */
  representative: z
    .object({
      userId: z.uuid(),
      firstName: z.string().nullable(),
      lastName: z.string().nullable(),
      jobTitle: z.string().nullable(),
      professionalEmail: z.string().nullable(),
      professionalPhone: z.string().nullable(),
      accountStatus: z.enum(ACCOUNT_STATUSES),
    })
    .nullable(),
  offers: z.object({ published: z.int(), total: z.int() }),
  createdAt: z.string(),
});
export type AdminCompanyView = z.infer<typeof adminCompanySchema>;
export const adminCompanyDetailSchema = adminCompanySchema.extend({
  history: z.array(decisionSchema),
});
export type AdminCompanyDetailView = z.infer<typeof adminCompanyDetailSchema>;

export const adminReportSchema = z.object({
  id: z.uuid(),
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.uuid(),
  category: z.enum(REPORT_CATEGORIES),
  urgency: z.enum(REPORT_URGENCIES),
  status: z.enum(REPORT_STATUSES),
  description: z.string().nullable(),
  reporter: z
    .object({
      id: z.uuid(),
      role: z.enum(["CANDIDATE", "RECRUITER"]),
      email: z.string().nullable(),
    })
    .nullable(),
  decision: z.enum(REPORT_DECISIONS).nullable(),
  decisionReason: z.string().nullable(),
  handledAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminReportView = z.infer<typeof adminReportSchema>;
export const adminReportDetailSchema = adminReportSchema.extend({
  /** Preuve figée à la création du signalement (contenu signalé, messages). */
  evidence: z.record(z.string(), z.unknown()),
  /** Comptes concernés (d'après la preuve) : candidat, entreprise. */
  concerned: z.object({
    candidateUserId: z.uuid().nullable(),
    companyId: z.uuid().nullable(),
    videoCvId: z.uuid().nullable(),
  }),
  history: z.array(decisionSchema),
});
export type AdminReportDetailView = z.infer<typeof adminReportDetailSchema>;

export const adminVideoSchema = z.object({
  id: z.uuid(),
  status: z.enum(VIDEO_CV_STATUSES),
  title: z.string().nullable(),
  candidate: z.object({ userId: z.uuid(), firstName: z.string(), lastName: z.string() }),
  durationMs: z.int(),
  mimeType: z.string(),
  publishedAt: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  /** Dans la file : publiée sans validation depuis sa dernière publication, ou signalée. */
  pendingReview: z.boolean(),
  openReports: z.int(),
  refusalReason: z.enum(["PROCESSING_FAILED", "MODERATION"]).nullable(),
  moderationReason: z.string().nullable(),
  /** Fil public sans compte : partagée par le candidat (opt-in) ; `blockedReason` : retirée par la modération. */
  publicListing: z.object({ enabled: z.boolean(), blockedReason: z.string().nullable() }),
  createdAt: z.string(),
});
export type AdminVideoView = z.infer<typeof adminVideoSchema>;
export const adminVideoDetailSchema = adminVideoSchema.extend({
  /** Sous-titres saisis par le candidat (texte à modérer, §6.3, §10). */
  subtitles: subtitlesViewSchema,
  reports: z.array(adminReportSchema),
  history: z.array(decisionSchema),
});
export type AdminVideoDetailView = z.infer<typeof adminVideoDetailSchema>;
