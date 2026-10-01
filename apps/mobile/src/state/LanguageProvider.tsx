import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { DevSettings, I18nManager } from "react-native";
import { Loading } from "../components/index.ts";
import i18n from "../i18n/index.ts";
import { directionRequest } from "../i18n/direction.ts";
import { DEFAULT_LANGUAGE, isRtlLanguage, type Language } from "../i18n/languages.ts";
import { loadLanguage, saveLanguage } from "../services/preferences.ts";

interface LanguageContextValue {
  language: Language;
  /** Change la langue ; si le sens d'écriture change, l'app se recharge (RTL natif, cadrage J). */
  setLanguage: (language: Language) => Promise<void>;
  /** Le sens d'écriture affiché ne correspond pas encore à la langue : un redémarrage est nécessaire. */
  directionPending: boolean;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

/**
 * Prépare le sens d'écriture natif pour la langue. `I18nManager.isRTL` n'est relu qu'au démarrage :
 * le changement prend effet au prochain chargement du JavaScript. Renvoie `true` si un changement est en attente.
 *
 * Limite d'Expo Go (SDK 57, vérifiée dans son code natif) : Expo Go réécrit les réglages RTL de React Native
 * à partir du manifeste (`extra.supportsRTL` / `extra.forcesRTL`) à chaque chargement du projet et à chaque
 * retour au premier plan ; le RTL y suit donc la langue du téléphone, pas ce choix. Voir apps/mobile/README.md.
 */
function prepareDirection(language: Language): boolean {
  const request = directionRequest(I18nManager.isRTL, language);
  if (request === null) {
    return false;
  }
  I18nManager.allowRTL(request.allowRTL);
  I18nManager.forceRTL(request.forceRTL);
  return true;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadLanguage().then(async (saved) => {
      const initial = saved ?? DEFAULT_LANGUAGE;
      await i18n.changeLanguage(initial);
      // Au démarrage, jamais de rechargement automatique (pas de boucle) : un écart est seulement signalé.
      prepareDirection(initial);
      if (!cancelled) {
        setLanguageState(initial);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguage = useCallback(async (next: Language) => {
    await saveLanguage(next);
    await i18n.changeLanguage(next);
    setLanguageState(next);
    if (prepareDirection(next) && __DEV__) {
      // En développement (Expo Go), rechargement immédiat du JavaScript. En production, sans module
      // de mise à jour, l'écran Paramètres demande de redémarrer (directionPending).
      DevSettings.reload("Changement du sens d'écriture");
    }
  }, []);

  const value = useMemo<LanguageContextValue | null>(
    () =>
      language === null
        ? null
        : {
            language,
            setLanguage,
            directionPending: I18nManager.isRTL !== isRtlLanguage(language),
          },
    [language, setLanguage],
  );

  if (value === null) {
    return <StartupLoading />;
  }
  return <LanguageContext value={value}>{children}</LanguageContext>;
}

function StartupLoading() {
  const { t } = useTranslation();
  return <Loading fullScreen label={t("common.loading")} />;
}

export function useLanguage(): LanguageContextValue {
  const context = use(LanguageContext);
  if (context === null) {
    throw new Error("useLanguage doit être utilisé sous LanguageProvider");
  }
  return context;
}
