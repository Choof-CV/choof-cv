import AsyncStorage from "@react-native-async-storage/async-storage";
import { isLanguage, type Language } from "../i18n/languages.ts";

// Préférences locales non sensibles. Les futurs jetons de session iront dans un stockage sécurisé (LOT 10).
const LANGUAGE_KEY = "choofcv.preferences.language";

/** Langue enregistrée, ou `null` si aucune (ou illisible) : la langue par défaut s'applique alors. */
export async function loadLanguage(): Promise<Language | null> {
  try {
    const value = await AsyncStorage.getItem(LANGUAGE_KEY);
    return isLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

export async function saveLanguage(language: Language): Promise<void> {
  await AsyncStorage.setItem(LANGUAGE_KEY, language);
}
