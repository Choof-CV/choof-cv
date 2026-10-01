import type { ReferentialItem } from "./types.ts";

// Mêmes règles que la recherche serveur des référentiels (apps/api/src/referentials/search-normalization.ts,
// Lot 3.A.2), pour les petites listes filtrées sur l'appareil (ex. langues, lues en entier).
const FRENCH_ACCENTED = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿ";
const FRENCH_PLAIN = "aaaaaaceeeeiiiinooooouuuuyy";
const ARABIC_VARIANTS = "أإآٱىة";
const ARABIC_BASE = "اااايه";
const ARABIC_DIACRITICS = /[ً-ْٰـ]/g;

/**
 * Texte normalisé pour la recherche : minuscules, accents français retirés, ligatures œ/æ développées,
 * variantes arabes d'alif, alif maqsura et ta marbuta ramenées à leur forme de base, diacritiques retirés.
 */
export function normalizeSearch(value: string): string {
  let text = value.toLowerCase();
  let mapped = "";
  for (const char of text) {
    const french = FRENCH_ACCENTED.indexOf(char);
    const arabic = ARABIC_VARIANTS.indexOf(char);
    mapped += french >= 0 ? FRENCH_PLAIN[french] : arabic >= 0 ? ARABIC_BASE[arabic] : char;
  }
  text = mapped.replaceAll("œ", "oe").replaceAll("æ", "ae");
  return text.replace(ARABIC_DIACRITICS, "");
}

/** Éléments dont le libellé français ou arabe contient le terme (normalisés tous deux). */
export function filterReferentials<T extends Pick<ReferentialItem, "labelFr" | "labelAr">>(
  items: readonly T[],
  term: string,
): T[] {
  const needle = normalizeSearch(term.trim());
  if (needle === "") return [...items];
  return items.filter(
    (item) =>
      normalizeSearch(item.labelFr).includes(needle) ||
      normalizeSearch(item.labelAr).includes(needle),
  );
}
