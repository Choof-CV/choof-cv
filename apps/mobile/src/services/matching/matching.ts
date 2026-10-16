import type { Match, MatchComponent, MatchCriterion, MatchReason } from "./types.ts";

// Présentation du score calculé par l'API (CDC §8 « score explicable ») : aucune règle de calcul ici.

/** Raisons connues (moteur du Lot 8, version 1) ; une raison inconnue (règles plus récentes) reste affichable. */
export const MATCH_CODES = [
  "OCCUPATION_SECTOR",
  "NOT_SPECIFIED",
  "PROFILE_INCOMPLETE",
  "SKILLS_ALL",
  "SKILLS_SOME",
  "SKILLS_NONE",
  "OCCUPATION_SAME",
  "OCCUPATION_SAME_FAMILY",
  "OCCUPATION_DIFFERENT",
  "REMOTE_POSSIBLE",
  "SAME_CITY",
  "NEARBY",
  "MOBILITY_REGION",
  "SAME_REGION",
  "COMMUTE_DISTANCE",
  "FAR",
  "BEGINNER_ACCEPTED",
  "EXPERIENCE_ENOUGH",
  "EXPERIENCE_PARTIAL",
  "EXPERIENCE_NONE",
  "AVAILABLE_IMMEDIATELY",
  "AVAILABLE_IN_TIME",
  "AVAILABLE_SOON",
  "AVAILABLE_LATE",
  "LANGUAGES_EDUCATION_MET",
  "LANGUAGES_EDUCATION_PARTIAL",
  "LANGUAGES_EDUCATION_UNMET",
] as const;
export type MatchCode = (typeof MATCH_CODES)[number] | "UNKNOWN";

export function matchCode(code: string): MatchCode {
  return (MATCH_CODES as readonly string[]).includes(code) ? (code as MatchCode) : "UNKNOWN";
}

/** Couleur du score (toujours accompagnée du nombre : le sens ne repose jamais sur la couleur seule). */
export function scoreTone(score: number): "success" | "primary" | "warning" | "neutral" {
  if (score >= 75) return "success";
  if (score >= 50) return "primary";
  if (score >= 25) return "warning";
  return "neutral";
}

/** Points arrondis au dixième, sans zéro inutile (« 7,5 », « 12 », « 3,3 ») ; virgule décimale (français). */
export function formatPoints(points: number): string {
  return String(Math.round(points * 10) / 10).replace(".", ",");
}

/**
 * Raisons principales à afficher sur une carte : 2 points forts puis 1 écart au plus (ordre de l'API : du plus
 * grand apport, ou de la plus grande perte, au plus petit).
 */
export function mainReasons(match: Pick<Match, "reasons">, strengths = 2, gaps = 1): MatchReason[] {
  return [
    ...match.reasons.filter((reason) => reason.kind === "STRENGTH").slice(0, strengths),
    ...match.reasons.filter((reason) => reason.kind === "GAP").slice(0, gaps),
  ];
}

/** Composante d'un critère. */
export function componentOf(
  match: Pick<Match, "components">,
  criterion: MatchCriterion,
): MatchComponent | undefined {
  return match.components.find((item) => item.criterion === criterion);
}

/**
 * Note de la règle des données manquantes (décision du 04/10/2026) : critère non précisé par l'offre → moitié des
 * points ; absent du profil → 0 point ; jamais de redistribution des pondérations.
 */
export function missingDataNote(
  component: Pick<MatchComponent, "status">,
): "matching.missing.offer" | "matching.missing.profile" | null {
  if (component.status === "NOT_SPECIFIED") return "matching.missing.offer";
  if (component.status === "PROFILE_INCOMPLETE") return "matching.missing.profile";
  return null;
}

const count = (value: unknown) => (typeof value === "number" ? value : undefined);

/** Valeurs d'une raison pour son texte (distance, années, compétences, retard), lues dans les précisions. */
export function reasonParams(
  component: Pick<MatchComponent, "details"> | undefined,
): Record<string, number> {
  const details = component?.details ?? {};
  const params: Record<string, number | undefined> = {
    distanceKm: count(details["distanceKm"]),
    years: count(details["years"]),
    required: count(details["required"]),
    matched: count(details["matched"]),
    total: count(details["total"]),
    late: count(details["late"]),
  };
  return Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, number] => entry[1] !== undefined),
  );
}
