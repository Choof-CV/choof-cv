/** Signature réduite de la traduction (évite une instanciation de types trop profonde). */
type T = (
  key:
    | "discovery.beginner"
    | "discovery.oneYear"
    | "discovery.years"
    | "discovery.availableNow"
    | "discovery.availableFrom",
  options?: { count?: number; date?: string },
) => string;

/** Expérience déclarée du candidat, en clair (somme des expériences, en années). */
export function candidateExperience(t: T, years: number): string {
  if (years === 0) return t("discovery.beginner");
  if (years === 1) return t("discovery.oneYear");
  return t("discovery.years", { count: years });
}

/** Disponibilité du candidat, en clair. */
export function candidateAvailability(
  t: T,
  availability: "IMMEDIATE" | "FROM_DATE" | null,
  availableFrom: string | null,
): string | null {
  if (availability === null) return null;
  return availability === "IMMEDIATE"
    ? t("discovery.availableNow")
    : t("discovery.availableFrom", { date: availableFrom ?? "" });
}
