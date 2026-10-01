/** Langues du MVP (CDC §6.1, §19) : français par défaut, arabe ; anglais prévu plus tard. */
export const LANGUAGES = ["fr", "ar"] as const;

export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = "fr";

/**
 * Nom de chaque langue dans sa propre écriture, affiché dans le sélecteur de langue.
 * Ce ne sont pas des traductions de l'interface : « العربية » désigne la langue arabe sans trancher O-015.
 */
export const LANGUAGE_ENDONYMS: Record<Language, string> = {
  fr: "Français",
  ar: "العربية",
};

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

/** Sens d'écriture de droite à gauche (CDC §12.2). */
export function isRtlLanguage(language: Language): boolean {
  return language === "ar";
}
