import Constants, { ExecutionEnvironment } from "expo-constants";
import { useEffect, useState, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { NativeModules, Platform } from "react-native";
import { AppText, BottomSheet, Button, Loading } from "../../components/index.ts";
import type { ApiResult } from "../../services/api/types.ts";
import { loadSupportedLive, type LiveSession } from "../../services/speedMeetings/liveSession.ts";

export type NativeInterviewProps = { session: LiveSession; onLeave: () => void };
type Props = { visible: boolean; onClose: () => void; join: () => Promise<ApiResult<LiveSession>> };

/** Lazy native import keeps the original application usable in Expo Go. */
export function LiveInterviewSheet({ visible, onClose, join }: Props) {
  const { t } = useTranslation();
  const [session, setSession] = useState<LiveSession | null>(null);
  const [NativeInterview, setNativeInterview] =
    useState<ComponentType<NativeInterviewProps> | null>(null);
  const [error, setError] = useState<"unsupported" | "unavailable" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!visible) {
      setSession(null);
      return;
    }
    let cancelled = false;
    setError(null);
    setSession(null);
    void (async () => {
      try {
        const supported =
          Platform.OS === "web"
            ? globalThis.isSecureContext === true &&
              typeof globalThis.navigator?.mediaDevices?.getUserMedia === "function"
            : Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
              (Platform.OS === "ios" || Platform.OS === "android") &&
              !!NativeModules.WebRTCModule;
        const module = await loadSupportedLive(supported, () => import("./NativeLiveInterview"));
        if (cancelled) return;
        if (!module) {
          setError("unsupported");
          return;
        }
        const result = await join();
        if (cancelled) return;
        if (!result.ok) {
          setError("unavailable");
          return;
        }
        setNativeInterview(() => module.NativeLiveInterview);
        setSession(result.data);
      } catch {
        if (!cancelled) setError("unavailable");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, join, attempt]);
  return (
    <BottomSheet visible={visible} onClose={onClose} title={t("liveInterview.title")}>
      {!visible ? null : error ? (
        <>
          <AppText>
            {t(
              error === "unsupported" && Platform.OS === "web"
                ? "webRecruiter.unsupportedMedia"
                : `liveInterview.${error}`,
            )}
          </AppText>
          {error === "unavailable" ? (
            <Button label={t("common.retry")} onPress={() => setAttempt((n) => n + 1)} />
          ) : null}
        </>
      ) : session && NativeInterview ? (
        <NativeInterview session={session} onLeave={onClose} />
      ) : (
        <Loading label={t("liveInterview.connecting")} />
      )}
    </BottomSheet>
  );
}
