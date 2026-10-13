import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState, Loading, Screen } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import type { ApiError } from "../../services/api/index.ts";
import { isLiveSupported, liveApi, type LiveRoom } from "../../services/live/index.ts";
import { useCandidateSession } from "../candidate/jobs/JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "LiveCall">;

// Module natif chargé à la demande : son import échouerait dans Expo Go (pas de WebRTC).
const LiveCallView = lazy(() =>
  import("./LiveCallView.tsx").then((module) => ({ default: module.LiveCallView })),
);

type Load =
  | { status: "loading" }
  | { status: "ready"; room: LiveRoom }
  | { status: "unavailable" }
  | { status: "error"; key: "live.notOpen" | "live.failed" };

const notOpen = (error: ApiError) =>
  error.kind === "http" && (error.status === 409 || error.status === 404);

/**
 * Entretien vidéo dans l'application (CDC §9.3, §9.4 ; D-064 LiveKit) : demande la salle à l'API (jeton court, seuls
 * les participants autorisés), puis ouvre l'appel. Sans module natif (Expo Go) ou sans fournisseur configuré :
 * message clair, sans appel.
 */
export function LiveCallScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { source } = route.params;
  const supported = isLiveSupported();
  const [load, setLoad] = useState<Load>({ status: "loading" });

  const fetchRoom = useCallback(async () => {
    setLoad({ status: "loading" });
    const result = await liveApi.room(token, source);
    if (!result.ok) {
      if (result.error.kind === "http" && result.error.status === 401) onSessionExpired();
      setLoad({ status: "error", key: notOpen(result.error) ? "live.notOpen" : "live.failed" });
      return;
    }
    setLoad(
      result.data.room === null
        ? { status: "unavailable" }
        : { status: "ready", room: result.data.room },
    );
  }, [token, source, onSessionExpired]);

  useEffect(() => {
    if (supported) void fetchRoom();
  }, [supported, fetchRoom]);

  if (!supported) {
    return (
      <Screen>
        <ErrorState title={t("live.unsupportedTitle")} message={t("live.unsupported")} />
      </Screen>
    );
  }
  if (load.status === "loading") return <Loading fullScreen label={t("live.connecting")} />;
  if (load.status === "unavailable") {
    return (
      <Screen>
        <ErrorState title={t("live.unavailableTitle")} message={t("live.unavailable")} />
      </Screen>
    );
  }
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchRoom()}
        />
      </Screen>
    );
  }
  return (
    <Suspense fallback={<Loading fullScreen label={t("live.connecting")} />}>
      <LiveCallView room={load.room} onLeave={() => navigation.goBack()} />
    </Suspense>
  );
}
