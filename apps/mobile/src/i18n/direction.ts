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
