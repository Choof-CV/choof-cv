/** Délai maximal d'une requête : réseau mobile moyen (CDC §5), écrans courants < 2 s hors vidéo (§12.2). */
export const DEFAULT_TIMEOUT_MS = 10_000;

export type BaseUrlResult = { ok: true; baseUrl: string } | { ok: false; reason: string };

// Validation par expression régulière : l'objet URL de React Native n'implémente pas tous les accesseurs.
const BASE_URL_PATTERN = /^https?:\/\/[^\s/?#@]+(\/[^\s?#]*)?$/i;

/**
 * Valide l'adresse de l'API fournie par l'environnement (`EXPO_PUBLIC_API_URL`).
 * Aucune adresse par défaut : sans configuration, l'app l'indique au lieu d'appeler un hôte supposé.
 */
export function resolveBaseUrl(raw: string | undefined): BaseUrlResult {
  const value = raw?.trim() ?? "";
  if (value === "") {
    return { ok: false, reason: "EXPO_PUBLIC_API_URL non définie" };
  }
  if (!BASE_URL_PATTERN.test(value)) {
    return {
      ok: false,
      reason: `adresse invalide « ${value} » (attendu : http(s)://hôte[:port][/chemin], sans paramètres)`,
    };
  }
  return { ok: true, baseUrl: value.replace(/\/+$/, "") };
}
