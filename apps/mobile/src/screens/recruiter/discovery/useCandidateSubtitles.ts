import { useEffect, useState } from "react";
import { discoveryApi } from "../../../services/discovery/index.ts";
import type { Subtitles } from "../../../services/videoCv/subtitles.ts";

/**
 * Sous-titres d'un candidat du fil, chargés seulement quand ils existent et que la vidéo est lue (le fil reste
 * léger). Échec de chargement : vidéo sans sous-titres, sans message (la lecture n'en dépend pas).
 */
export function useCandidateSubtitles(
  token: string,
  candidate: { id: string; video: { hasSubtitles?: boolean } },
  enabled: boolean,
): Subtitles | null {
  const [subtitles, setSubtitles] = useState<{ id: string; value: Subtitles | null } | null>(null);
  const wanted = enabled && candidate.video.hasSubtitles === true;
  const loaded = subtitles?.id === candidate.id;
  useEffect(() => {
    if (!wanted || loaded) return;
    let cancelled = false;
    void discoveryApi.subtitles(token, candidate.id).then((result) => {
      if (!cancelled)
        setSubtitles({ id: candidate.id, value: result.ok ? result.data.subtitles : null });
    });
    return () => {
      cancelled = true;
    };
  }, [token, candidate.id, wanted, loaded]);
  return loaded ? (subtitles?.value ?? null) : null;
}
