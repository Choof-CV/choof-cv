import { applyDirection } from "./direction.ts";
import { DEFAULT_LANGUAGE, type Language } from "./languages.ts";

interface LanguageLifecycle {
  loadLanguage: () => Promise<Language | null>;
  saveLanguage: (language: Language) => Promise<void>;
  changeLanguage: (language: Language) => Promise<unknown>;
  manager: Parameters<typeof applyDirection>[0];
}

/** Restores text and persisted native flags; a mismatch requires a full native restart. */
export async function restoreLanguage(flow: LanguageLifecycle) {
  const language = (await flow.loadLanguage()) ?? DEFAULT_LANGUAGE;
  await flow.changeLanguage(language);
  return { language, directionPending: applyDirection(flow.manager, language) };
}

/** Persist before applying changes, so a failed save cannot change the active language. */
export async function selectLanguage(language: Language, flow: LanguageLifecycle) {
  await flow.saveLanguage(language);
  await flow.changeLanguage(language);
  return { language, directionPending: applyDirection(flow.manager, language) };
}
