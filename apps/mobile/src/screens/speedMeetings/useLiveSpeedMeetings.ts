import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useState } from "react";
import { speedMeetingsApi } from "../../services/speedMeetings/index.ts";
import { useSession } from "../../state/SessionProvider.tsx";
import { LIVE_REFRESH_MS } from "./liveSpeedMeetings.ts";

/**
 * Nombre de Speed Meetings EN DIRECT pour la personne connectée (demande de Choof CV du 17/10/2026) : candidat,
 * ceux qui correspondent à son profil et à ses critères (métier, région, expérience, compétences, disponibilité,
 * décidé par l'API) ; recruteur, ceux de son entreprise. Rafraîchi chaque minute tant que l'écran est affiché ;
 * une erreur garde la dernière valeur (le compteur n'est qu'un signal, jamais bloquant).
 */
export function useLiveSpeedMeetings(): number {
  const { state } = useSession();
  const role = state.status === "signedIn" ? state.user.role : null;
  const token = state.status === "signedIn" ? state.token : null;
  const [live, setLive] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (token === null || (role !== "CANDIDATE" && role !== "RECRUITER")) return;
      let cancelled = false;
      const load = async () => {
        if (role === "CANDIDATE") {
          const result = await speedMeetingsApi.liveCount(token);
          if (!cancelled && result.ok) setLive(result.data.live);
        } else {
          const result = await speedMeetingsApi.list(token, null, "LIVE");
          if (!cancelled && result.ok) setLive(result.data.items.length);
        }
      };
      void load();
      const timer = setInterval(() => void load(), LIVE_REFRESH_MS);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }, [role, token]),
  );
  return live;
}
