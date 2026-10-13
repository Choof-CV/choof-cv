import { useEffect, useState } from "react";
import { discoveryApi } from "../../../services/discovery/index.ts";
import type { Subtitles } from "../../../services/videoCv/subtitles.ts";

/**
 * Sous-titres d'un candidat du fil, chargés seulement quand ils existent et que la vidéo est lue (le fil reste
 * léger). Échec de chargement : vidéo sans sous-titres, sans message (la lecture n'en dépend pas).
 * `candidate` nul tant que l'écran charge : le hook est appelé à chaque rendu, avant tout retour anticipé.
 */
export function useCandidateSubtitles(
  token: string,
  candidate: { id: string; video: { hasSubtitles?: boolean } } | null,
  enabled: boolean,
): Subtitles | null {
  const [subtitles, setSubtitles] = useState<{ id: string; value: Subtitles | null } | null>(null);
  const id = candidate?.id ?? null;
  const wanted = enabled && candidate?.video.hasSubtitles === true;
  const loaded = id !== null && subtitles?.id === id;
  useEffect(() => {
    if (id === null || !wanted || loaded) return;
    let cancelled = false;
    void discoveryApi.subtitles(token, id).then((result) => {
      if (!cancelled) setSubtitles({ id, value: result.ok ? result.data.subtitles : null });
    });
    return () => {
      cancelled = true;
    };
  }, [token, id, wanted, loaded]);
  return loaded ? (subtitles?.value ?? null) : null;
}
