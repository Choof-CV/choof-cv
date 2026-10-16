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
import { I18nManager, Platform } from "react-native";
import { Loading } from "../components/index.ts";
import i18n from "../i18n/index.ts";
import { restoreLanguage, selectLanguage } from "../i18n/languageLifecycle.ts";
import { isRtlLanguage, type Language } from "../i18n/languages.ts";
import { loadLanguage, saveLanguage } from "../services/preferences.ts";

interface LanguageContextValue {
  language: Language;
  /** Persiste la langue ; un changement de sens peut nécessiter un redémarrage natif. */
  setLanguage: (language: Language) => Promise<void>;
  /** Le sens d'écriture affiché ne correspond pas encore à la langue : un redémarrage est nécessaire. */
  directionPending: boolean;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

const languageFlow = {
  loadLanguage,
  saveLanguage,
  changeLanguage: (language: Language) => i18n.changeLanguage(language),
  manager: I18nManager,
};

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web" || language === null) return;
    const root = (globalThis as { document?: { documentElement: { dir: string; lang: string } } })
      .document?.documentElement;
    if (root) {
      root.dir = isRtlLanguage(language) ? "rtl" : "ltr";
      root.lang = language;
    }
  }, [language]);

  useEffect(() => {
    let cancelled = false;
    void restoreLanguage(languageFlow).then(({ language: initial }) => {
      if (!cancelled) {
        setLanguageState(initial);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguage = useCallback(async (next: Language) => {
    const selected = await selectLanguage(next, languageFlow);
    setLanguageState(selected.language);
  }, []);

  const value = useMemo<LanguageContextValue | null>(
    () =>
      language === null
        ? null
        : {
            language,
            setLanguage,
            directionPending:
              Platform.OS !== "web" && I18nManager.isRTL !== isRtlLanguage(language),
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
