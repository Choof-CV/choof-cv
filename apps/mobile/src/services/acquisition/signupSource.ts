// Origine des inscriptions (CDC §14 « Acquisition : origine », arbitrage A14) : le code de source d'un lien
// d'inscription (ex. choofcv://inscription?source=salon-casablanca) est mémorisé sur l'appareil, puis envoyé avec
// l'inscription. Ce n'est qu'un code de campagne : aucune donnée personnelle, effacé après l'inscription.

export const SIGNUP_SOURCE_KEY = "choofcv.acquisition.signupSource";
/** Un lien ouvert il y a plus de 30 jours n'est plus attribué à l'inscription. */
export const SIGNUP_SOURCE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SOURCE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const PARAMS = ["source", "utm_source"];

/** Code de source d'une adresse (`source` ou `utm_source`), normalisé ; absent ou non conforme : null. */
export function sourceFromUrl(url: string | null | undefined): string | null {
  const query = url?.split("#")[0]?.split("?")[1];
  if (query === undefined) return null;
  const params = new Map<string, string>();
  for (const pair of query.split("&")) {
    const [rawKey = "", rawValue = ""] = pair.split("=");
    try {
      params.set(
        decodeURIComponent(rawKey.replace(/\+/g, " ")),
        decodeURIComponent(rawValue.replace(/\+/g, " ")),
      );
    } catch {
      // Encodage invalide : paramètre ignoré.
    }
  }
  for (const name of PARAMS) {
    const code = params.get(name)?.trim().toLowerCase();
    if (code !== undefined && SOURCE.test(code)) return code;
  }
  return null;
}

interface Storage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

/** Adaptateur testable du stockage local ; une erreur de stockage n'empêche jamais l'inscription. */
export function createSignupSourceStore(storage: Storage, now: () => number = Date.now) {
  return {
    /** Mémorise la source du dernier lien ouvert ; une adresse sans source ne remplace rien. */
    async capture(url: string | null | undefined): Promise<void> {
      const source = sourceFromUrl(url);
      if (source === null) return;
      try {
        await storage.setItem(SIGNUP_SOURCE_KEY, JSON.stringify({ source, at: now() }));
      } catch {
        // Stockage indisponible : l'inscription se fera sans source.
      }
    },
    /** Source à envoyer avec l'inscription, si le lien date de moins de 30 jours. */
    async pending(): Promise<string | null> {
      try {
        const raw = await storage.getItem(SIGNUP_SOURCE_KEY);
        if (raw === null) return null;
        const value = JSON.parse(raw) as { source?: unknown; at?: unknown };
        const fresh = typeof value.at === "number" && now() - value.at <= SIGNUP_SOURCE_MAX_AGE_MS;
        return fresh && typeof value.source === "string" && SOURCE.test(value.source)
          ? value.source
          : null;
      } catch {
        return null;
      }
    },
    async clear(): Promise<void> {
      try {
        await storage.removeItem(SIGNUP_SOURCE_KEY);
      } catch {
        // Sans effet : la source expire d'elle-même.
      }
    },
  };
}
