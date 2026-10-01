import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient, checkHealth, type HealthCheck } from "../services/api/index.ts";

export type ApiHealthState =
  { status: "idle" } | { status: "checking" } | { status: "done"; result: HealthCheck };

/** Vérification à la demande de `GET /health` (aucun appel automatique, aucune répétition). */
export function useApiHealth() {
  const [state, setState] = useState<ApiHealthState>({ status: "idle" });
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const check = useCallback(async () => {
    setState({ status: "checking" });
    const result = await checkHealth(apiClient);
    if (mounted.current) {
      setState({ status: "done", result });
    }
  }, []);

  return { state, check, baseUrl: apiClient.baseUrl };
}
