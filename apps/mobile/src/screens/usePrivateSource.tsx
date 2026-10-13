import { useEffect, useState } from "react";
import { mediaLinks } from "../services/mediaLinks/index.ts";

export type PrivateSource = { uri: string; headers?: Record<string, string> };

/**
 * Source d'une image privée : lien signé à durée limitée (sans en-tête de session, mise en cache possible) ;
 * à défaut, lecture avec la session comme avant. `null` pendant la demande du lien (très courte, par lots).
 */
export function usePrivateSource(url: string | null, token: string): PrivateSource | null {
  const [resolved, setResolved] = useState<{ key: string; source: PrivateSource } | null>(null);
  const key = `${token}\n${url ?? ""}`;
  useEffect(() => {
    if (url === null) return;
    let cancelled = false;
    void mediaLinks.link(token, url).then((link) => {
      if (cancelled) return;
      setResolved({
        key,
        source:
          link === null
            ? { uri: url, headers: { Authorization: `Bearer ${token}` } }
            : { uri: link },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [url, token, key]);
  return url === null || resolved?.key !== key ? null : resolved.source;
}

/** Même chose sous forme de composant (utilisable dans une liste ou une branche conditionnelle). */
export function PrivateSource({
  url,
  token,
  children,
}: {
  url: string | null;
  token: string;
  children: (source: PrivateSource | undefined) => React.ReactNode;
}): React.ReactNode {
  const source = usePrivateSource(url, token);
  return children(source ?? undefined);
}
