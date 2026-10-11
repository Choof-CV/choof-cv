import type { ApiResult } from "../api/types.ts";

/**
 * Liens de fichiers privés à durée limitée (CDC §11) : l'application demande, par lots, un lien signé par fichier
 * pour sa session, le garde en mémoire jusqu'à 5 minutes avant son expiration, puis affiche l'image sans en-tête
 * de session (mise en cache possible par le lecteur d'images). Les droits restent vérifiés par l'API à chaque
 * lecture. Échec : `null`, l'écran garde la lecture avec la session.
 */

export interface IssuedLink {
  path: string;
  url: string;
  expiresAt: string;
}

export interface MediaLinksDeps {
  baseUrl: string | undefined;
  request: (token: string, paths: string[]) => Promise<ApiResult<{ links: IssuedLink[] }>>;
  now?: () => number;
  /** Regroupe les demandes d'un même instant (remplaçable dans les tests). */
  schedule?: (flush: () => void) => void;
}

export const MEDIA_LINK_BATCH = 50;
const REFRESH_BEFORE_MS = 5 * 60_000;

interface Pending {
  path: string;
  resolve: (url: string | null) => void;
}

export function createMediaLinks(deps: MediaLinksDeps) {
  const now = deps.now ?? Date.now;
  const schedule = deps.schedule ?? ((flush: () => void) => setTimeout(flush, 0));
  const cache = new Map<string, { url: string; expiresAtMs: number }>();
  const queues = new Map<string, Pending[]>();

  const flush = async (token: string) => {
    const pending = queues.get(token) ?? [];
    queues.delete(token);
    for (let start = 0; start < pending.length; start += MEDIA_LINK_BATCH) {
      const batch = pending.slice(start, start + MEDIA_LINK_BATCH);
      const paths = [...new Set(batch.map((item) => item.path))];
      const result = await deps.request(token, paths);
      const issued = new Map(result.ok ? result.data.links.map((link) => [link.path, link]) : []);
      for (const item of batch) {
        const link = issued.get(item.path);
        if (link === undefined || deps.baseUrl === undefined) {
          item.resolve(null);
          continue;
        }
        const url = `${deps.baseUrl}${link.url}`;
        cache.set(`${token}\n${item.path}`, { url, expiresAtMs: Date.parse(link.expiresAt) });
        item.resolve(url);
      }
    }
  };

  return {
    /**
     * Lien signé pour une adresse complète de l'API (`baseUrl` + chemin, paramètres éventuels conservés, ex.
     * `?v=` contre le cache) ; `null` si l'adresse n'est pas un fichier de l'API ou en cas d'échec.
     */
    link(token: string, address: string): Promise<string | null> {
      if (deps.baseUrl === undefined || !address.startsWith(`${deps.baseUrl}/`)) {
        return Promise.resolve(null);
      }
      const rest = address.slice(deps.baseUrl.length);
      const [path = "", query] = rest.split("?");
      const withQuery = (url: string | null) =>
        url === null || query === undefined ? url : `${url}&${query}`;
      const cached = cache.get(`${token}\n${path}`);
      if (cached !== undefined && cached.expiresAtMs - now() > REFRESH_BEFORE_MS) {
        return Promise.resolve(withQuery(cached.url));
      }
      return new Promise((resolve) => {
        const queue = queues.get(token);
        const item = { path, resolve: (url: string | null) => resolve(withQuery(url)) };
        if (queue !== undefined) {
          queue.push(item);
          return;
        }
        queues.set(token, [item]);
        schedule(() => void flush(token));
      });
    },
    /** Déconnexion : liens oubliés. */
    clear(): void {
      cache.clear();
    },
  };
}

export type MediaLinks = ReturnType<typeof createMediaLinks>;
