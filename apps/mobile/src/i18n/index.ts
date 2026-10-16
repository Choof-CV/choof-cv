import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { DEFAULT_LANGUAGE } from "./languages.ts";
import { ar } from "./resources/ar.ts";
import { fr } from "./resources/fr.ts";

// i18next (D-021, volet client) : catalogues embarqués, initialisation synchrone avant le premier rendu.
// La langue enregistrée est appliquée ensuite par LanguageProvider.
void i18n.use(initReactI18next).init({
  resources: {
    fr: { translation: fr },
    ar: { translation: ar },
  },
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  initAsync: false,
  interpolation: {
    // React échappe déjà le texte rendu.
    escapeValue: false,
  },
  returnNull: false,
});

export default i18n;
