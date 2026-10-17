// Contrat du matching (CDC §8, Lot 8) : apps/api/src/matching/matching.schemas.ts.
import type { DiscoveryCandidate } from "../discovery/types.ts";
import type { JobSummary } from "../jobs/types.ts";

/** Critères du §8, dans l'ordre du CDC (pondération initiale 30 / 20 / 15 / 15 / 10 / 10). */
export const MATCH_CRITERIA = [
  "skills",
  "occupation",
  "location",
  "experience",
  "availability",
  "languagesEducation",
] as const;
export type MatchCriterion = (typeof MATCH_CRITERIA)[number];

/**
 * Statut d'un critère calculé par l'API. Règle des données manquantes (décision du 04/10/2026, O-049) : critère
 * non précisé par l'offre → `NOT_SPECIFIED`, moitié des points ; précisé mais absent du profil →
 * `PROFILE_INCOMPLETE`, 0 point ; pondérations jamais redistribuées.
 */
export const MATCH_STATUSES = [
  "MATCH",
  "PARTIAL",
  "NO_MATCH",
  "NOT_SPECIFIED",
  "PROFILE_INCOMPLETE",
] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export interface MatchComponent {
  criterion: MatchCriterion;
  /** Pondération appliquée (points). */
  weight: number;
  /** Part obtenue (0 à 1). */
  ratio: number;
  /** Points obtenus (pondération × part). */
  points: number;
  status: MatchStatus;
  /** Raison stable, traduite par l'application (`matching.codes.*`). */
  code: string;
  details: Record<string, unknown>;
}

export interface MatchReason {
  kind: "STRENGTH" | "GAP";
  criterion: MatchCriterion;
  code: string;
  points: number;
  lost: number;
}

/** Score de correspondance (0 à 100), ses 6 composantes et ses raisons principales. */
export interface Match {
  score: number;
  components: MatchComponent[];
  reasons: MatchReason[];
  weightsVersion: number;
  engineVersion: number;
  computedAt: string;
}

export interface Recommendation {
  job: JobSummary;
  match: Match;
}

export interface RelevantCandidate {
  candidate: DiscoveryCandidate;
  match: Match;
}

/**
 * Candidat du fil classé par meilleure correspondance : l'offre de l'entreprise pour laquelle il est proposé ;
 * `null` quand le classement suit le profil de l'entreprise.
 */
export interface BestCandidate extends RelevantCandidate {
  offer: { id: string; title: string } | null;
}

/** Base du classement : offres ouvertes, profil de l'entreprise, ou rien de connu (fil par date). */
export const BEST_BASES = ["OPEN_OFFERS", "COMPANY_PROFILE", "NO_OPEN_OFFER"] as const;

/**
 * Page du classement par meilleure correspondance. `COMPANY_PROFILE` : aucune offre ouverte, classement par le
 * profil de l'entreprise (secteur, ville, métiers et compétences de ses offres). `NO_OPEN_OFFER` : rien de connu
 * sur l'entreprise (page vide) ; l'application revient alors au fil par date.
 */
export interface BestCandidatesPage {
  basis: (typeof BEST_BASES)[number];
  items: BestCandidate[];
  nextCursor: string | null;
}
