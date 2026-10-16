/**
 * Normalisation de recherche des référentiels, appliquée en SQL aux libellés ET au terme recherché
 * (une seule définition), sans extension PostgreSQL (pas de `pg_trgm` ni `unaccent` : décision LOT 08).
 *
 * - Français : minuscules, accents retirés (« fes » trouve « Fès »), ligatures œ → oe, æ → ae.
 * - Arabe : variantes d'alif (أ إ آ ٱ → ا), alif maqsura → ya (ى → ي), ta marbuta → ha (ة → ه),
 *   diacritiques retirés (tanwin, harakat, shadda, soukoun, alif suscrit, tatweel).
 */
export const FRENCH_ACCENTED = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿ";
export const FRENCH_PLAIN = "aaaaaaceeeeiiiinooooouuuuyy";
export const ARABIC_VARIANTS = "أإآٱىة";
export const ARABIC_BASE = "اااايه";
/** Diacritiques arabes U+064B à U+0652, alif suscrit U+0670, tatweel U+0640 (classe d'expression régulière PostgreSQL). */
export const ARABIC_DIACRITICS_CLASS = "[\\u064B-\\u0652\\u0670\\u0640]";

/** Expression SQL normalisée d'une expression texte (colonne ou paramètre). */
export function normalizedSql(expression: string): string {
  const translated = `translate(lower(${expression}), '${FRENCH_ACCENTED}${ARABIC_VARIANTS}', '${FRENCH_PLAIN}${ARABIC_BASE}')`;
  const ligatures = `replace(replace(${translated}, 'œ', 'oe'), 'æ', 'ae')`;
  return `regexp_replace(${ligatures}, '${ARABIC_DIACRITICS_CLASS}', '', 'g')`;
}

/**
 * Condition SQL : le terme normalisé (paramètre `$n`) apparaît dans l'un des libellés ou des synonymes.
 * `strpos` : aucun caractère joker à échapper dans la saisie de l'utilisateur.
 */
export function searchCondition(
  alias: string,
  parameter: string,
  options: { synonyms: boolean },
): string {
  const term = normalizedSql(parameter);
  const labels = [
    `strpos(${normalizedSql(`${alias}.label_fr`)}, ${term}) > 0`,
    `strpos(${normalizedSql(`${alias}.label_ar`)}, ${term}) > 0`,
  ];
  if (options.synonyms) {
    labels.push(
      `EXISTS (SELECT 1 FROM unnest(${alias}.synonyms_fr || ${alias}.synonyms_ar) AS synonym(value)
               WHERE strpos(${normalizedSql("synonym.value")}, ${term}) > 0)`,
    );
  }
  return `(${labels.join(" OR ")})`;
}
