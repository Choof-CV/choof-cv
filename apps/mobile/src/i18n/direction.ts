import { isRtlLanguage, type Language } from "./languages.ts";

/** Réglages natifs à demander à `I18nManager` pour afficher une langue. */
export interface DirectionRequest {
  allowRTL: boolean;
  forceRTL: boolean;
}

/**
 * Règle de sens d'écriture (pure, testée) : arabe → RTL autorisé et forcé ; français → RTL interdit et
 * non forcé (le LTR s'impose même si le téléphone est réglé en arabe). Renvoie `null` si le sens
 * actuellement affiché convient déjà : aucun changement ni rechargement n'est alors demandé.
 */
export function directionRequest(
  currentIsRtl: boolean,
  language: Language,
): DirectionRequest | null {
  const rtl = isRtlLanguage(language);
  return currentIsRtl === rtl ? null : { allowRTL: rtl, forceRTL: rtl };
}

/** Réapplique aussi les préférences en attente, même si le sens affiché convient déjà. */
export function applyDirection(
  manager: {
    isRTL: boolean;
    allowRTL: (value: boolean) => void;
    forceRTL: (value: boolean) => void;
  },
  language: Language,
): boolean {
  const rtl = isRtlLanguage(language);
  manager.allowRTL(rtl);
  manager.forceRTL(rtl);
  return directionRequest(manager.isRTL, language) !== null;
}
