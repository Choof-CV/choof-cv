import { isLanguage, type Language } from "../i18n/languages.ts";

export const LANGUAGE_KEY = "choofcv.preferences.language";

/** Adaptateur testable du stockage local existant, sans dépendance native dans les tests. */
export function createLanguagePreferences(storage: {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}) {
  return {
    async loadLanguage(): Promise<Language | null> {
      try {
        const value = await storage.getItem(LANGUAGE_KEY);
        return isLanguage(value) ? value : null;
      } catch {
        return null;
      }
    },
    async saveLanguage(language: Language): Promise<void> {
      await storage.setItem(LANGUAGE_KEY, language);
    },
  };
}
