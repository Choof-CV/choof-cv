import type { VideoSource } from "expo-video";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { loadAuthenticatedVideo, type BrowserVideoResource } from "./authenticatedVideo.ts";

type LoadedVideo = {
  uri: string;
  token: string;
  attempt: number;
  resource: BrowserVideoResource | null;
  failed: boolean;
};

/** Keeps private browser media in memory and releases it on idle, logout or unmount. */
export function useVideoSource(uri: string, token: string | undefined, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadedVideo | null>(null);
  const browserRequest = Platform.OS === "web" && token !== undefined && enabled;

  useEffect(() => {
    if (!browserRequest || token === undefined) return;
    let cancelled = false;
    let resource: BrowserVideoResource | undefined;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120000);
    setLoaded(null);
    void loadAuthenticatedVideo(uri, token, controller.signal)
      .then((video) => {
        if (cancelled) {
          video.release();
          return;
        }
        resource = video;
        setLoaded({ uri, token, attempt, resource: video, failed: false });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ uri, token, attempt, resource: null, failed: true });
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timeout);
      resource?.release();
    };
  }, [browserRequest, uri, token, attempt]);

  const current =
    loaded !== null && loaded.uri === uri && loaded.token === token && loaded.attempt === attempt
      ? loaded
      : null;
  const objectUri = current?.resource?.uri ?? null;
  const failed = browserRequest && (current?.failed ?? false);
  const source: VideoSource = !enabled
    ? null
    : browserRequest
      ? objectUri === null
        ? null
        : { uri: objectUri }
      : token === undefined
        ? { uri }
        : { uri, headers: { Authorization: "Bearer " + token } };
  return {
    source,
    loading: browserRequest && objectUri === null && !failed,
    failed,
    retry: () => setAttempt((previous) => previous + 1),
  };
}
