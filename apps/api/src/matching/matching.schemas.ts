import { z } from "zod";
import { jobSummarySchema } from "../candidate-jobs/candidate-jobs.schemas.js";
import { PAGE_DEFAULT, PAGE_MAX } from "../candidate-jobs/pagination.js";
import {
  discoveryCandidateSchema,
  discoveryFilterShape,
  refineDiscoveryFilters,
} from "../recruiter/recruiter-discovery.schemas.js";
import { paragraph } from "../recruiter/company.schemas.js";
import { CRITERIA } from "./matching.engine.js";

/**
 * Curseur des listes triées par pertinence : (score, identifiant), décroissant, ordre total. Opaque pour le client
 * (base64url) ; distinct du curseur par date des autres listes.
 */
export interface MatchCursor {
  score: number;
  id: string;
}
const cursorShape = z.strictObject({ s: z.int().min(0).max(100), id: z.uuid() });

export function encodeMatchCursor(cursor: MatchCursor): string {
  return Buffer.from(JSON.stringify({ s: cursor.score, id: cursor.id }), "utf8").toString(
    "base64url",
  );
}

export function decodeMatchCursor(raw: string): MatchCursor | null {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(raw)) return null;
  try {
    const parsed = cursorShape.safeParse(
      JSON.parse(Buffer.from(raw, "base64url").toString("utf8")),
    );
    return parsed.success ? { score: parsed.data.s, id: parsed.data.id } : null;
  } catch {
    return null;
  }
}

/** Pagination par pertinence ; curseur illisible → 400 `invalid_cursor`. */
const matchPage = {
  cursor: z
    .string()
    .transform((value, context) => {
      const cursor = decodeMatchCursor(value);
      if (cursor === null) {
        context.addIssue({ code: "custom", message: "invalid_cursor" });
        return z.NEVER;
      }
      return cursor;
    })
    .optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_MAX).default(PAGE_DEFAULT),
};

/**
 * Recommandations du candidat (§8) : offres disponibles classées par score. Score minimal : 1 par défaut (une offre
 * sans aucun point commun n'est pas « recommandée », O-049) ; 0 pour tout lister.
 */
export const recommendationsQuerySchema = z.strictObject({
  minScore: z.coerce.number().int().min(0).max(100).default(1),
  ...matchPage,
});
export type RecommendationsQuery = z.output<typeof recommendationsQuerySchema>;

/**
 * Tri par pertinence de l'entreprise pour une de ses offres (§8 « sans masquer totalement les autres profils ») :
 * TOUS les candidats visibles du fil, mêmes filtres facultatifs, du score le plus élevé au plus faible.
 */
export const relevanceQuerySchema = z
  .strictObject({ ...discoveryFilterShape, ...matchPage })
  .superRefine(refineDiscoveryFilters);
export type RelevanceQuery = z.output<typeof relevanceQuerySchema>;

/** Pondérations (§8, §10 « Paramètres ») : 6 entiers de 0 à 100, de somme 100 (sinon 422), motif obligatoire. */
const weight = z.int().min(0).max(100);
export const weightsInputSchema = z.strictObject({
  skills: weight,
  occupation: weight,
  location: weight,
  experience: weight,
  availability: weight,
  languagesEducation: weight,
  reason: paragraph(1000),
});
export type WeightsInput = z.output<typeof weightsInputSchema>;

/** Audit des scores conservés (administrateur) : par offre ou par candidat. */
export const scoresQuerySchema = z
  .strictObject({
    jobOfferId: z.uuid().optional(),
    candidateUserId: z.uuid().optional(),
    ...matchPage,
  })
  .refine((query) => query.jobOfferId !== undefined || query.candidateUserId !== undefined, {
    path: ["jobOfferId"],
    message: "required",
  });
export type ScoresQuery = z.output<typeof scoresQuerySchema>;

// Réponses (documentation OpenAPI).

const criterion = z.enum(CRITERIA);
export const matchSchema = z.object({
  /** Score total, de 0 à 100. */
  score: z.int(),
  /** Les 6 critères du §8 : pondération, part obtenue, points, statut, raison stable et précisions. */
  components: z.array(
    z.object({
      criterion,
      weight: z.int(),
      ratio: z.number(),
      points: z.number(),
      status: z.enum(["MATCH", "PARTIAL", "NO_MATCH", "NOT_SPECIFIED", "PROFILE_INCOMPLETE"]),
      code: z.string(),
      details: z.record(z.string(), z.unknown()),
    }),
  ),
  /** Raisons principales : 3 points forts et 2 écarts au plus. */
  reasons: z.array(
    z.object({
      kind: z.enum(["STRENGTH", "GAP"]),
      criterion,
      code: z.string(),
      points: z.number(),
      lost: z.number(),
    }),
  ),
  weightsVersion: z.int(),
  engineVersion: z.int(),
  computedAt: z.string(),
});
export type MatchView = z.infer<typeof matchSchema>;

export const recommendationSchema = z.object({ job: jobSummarySchema, match: matchSchema });
export type RecommendationView = z.infer<typeof recommendationSchema>;

export const relevantCandidateSchema = z.object({
  candidate: discoveryCandidateSchema,
  match: matchSchema,
});
export type RelevantCandidateView = z.infer<typeof relevantCandidateSchema>;

/**
 * Fil classé par meilleure correspondance : le candidat, son meilleur score et l'offre pour laquelle il est proposé
 * (« Proposé pour : … ») ; `null` quand le classement suit le profil de l'entreprise.
 */
export const bestCandidateSchema = z.object({
  candidate: discoveryCandidateSchema,
  match: matchSchema,
  offer: z.object({ id: z.uuid(), title: z.string() }).nullable(),
});
export type BestCandidateView = z.infer<typeof bestCandidateSchema>;

/**
 * `OPEN_OFFERS` : classement par les offres ouvertes ; `COMPANY_PROFILE` : aucune offre ouverte, classement par le
 * profil de l'entreprise (secteur, ville, métiers et compétences de ses offres) ; `NO_OPEN_OFFER` : rien de connu
 * sur l'entreprise, page vide (le client revient au fil par date).
 */
export const bestCandidatesPageSchema = z.object({
  basis: z.enum(["OPEN_OFFERS", "COMPANY_PROFILE", "NO_OPEN_OFFER"]),
  items: z.array(bestCandidateSchema),
  nextCursor: z.string().nullable(),
});
export type BestCandidatesPage = z.infer<typeof bestCandidatesPageSchema>;

/**
 * « Nouveaux talents pour vous » (D-074) : fréquence de la notification des nouveaux CV vidéo compatibles, choisie
 * par le recruteur (§5) ; chaque semaine par défaut.
 */
export const TALENT_DIGEST_FREQUENCIES = ["WEEKLY", "DAILY", "OFF"] as const;
export type TalentDigestFrequency = (typeof TALENT_DIGEST_FREQUENCIES)[number];
export const talentDigestSchema = z.strictObject({ frequency: z.enum(TALENT_DIGEST_FREQUENCIES) });
export type TalentDigestSettings = z.output<typeof talentDigestSchema>;

export const weightsSchema = z.object({
  version: z.int(),
  skills: z.int(),
  occupation: z.int(),
  location: z.int(),
  experience: z.int(),
  availability: z.int(),
  languagesEducation: z.int(),
  reason: z.string().nullable(),
  createdByUserId: z.uuid().nullable(),
  createdAt: z.string(),
});
export type WeightsView = z.infer<typeof weightsSchema>;

export const auditScoreSchema = z.object({
  candidateUserId: z.uuid(),
  jobOfferId: z.uuid(),
  match: matchSchema,
});
export type AuditScoreView = z.infer<typeof auditScoreSchema>;
