import AsyncStorage from "@react-native-async-storage/async-storage";
import { createLanguagePreferences } from "./languagePreferences.ts";

// Préférence locale non sensible. Même clé AsyncStorage, réappliquée par LanguageProvider.
export const { loadLanguage, saveLanguage } = createLanguagePreferences(AsyncStorage);
