import { useIsFocused } from "@react-navigation/native";
import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Image, Platform, StyleSheet, View } from "react-native";
import { AppText, Button, Loading } from "../../components/index.ts";
import type { CampaignMedia } from "../../services/campaigns/campaigns.ts";
import { createCampaignViewTracker } from "../../services/campaigns/campaignMedia.ts";
import {
  loadCampaignImage,
  type CampaignImageResource,
} from "../../services/campaigns/authenticatedImage.ts";
import { useVideoSource } from "../../services/videoCv/useVideoSource.ts";
import { colors, radius, spacing } from "../../theme/tokens.ts";

/** Visibility includes navigation, native backgrounding and hidden browser tabs. */
export function useCampaignForeground() {
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(
    AppState.currentState !== "background" && AppState.currentState !== "inactive",
  );
  const [documentVisible, setDocumentVisible] = useState(
    Platform.OS !== "web" || typeof document === "undefined" || !document.hidden,
  );
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) =>
      setForeground(next === "active"),
    );
    if (Platform.OS !== "web") return () => subscription.remove();
    const changed = () => setDocumentVisible(!document.hidden);
    document.addEventListener("visibilitychange", changed);
    return () => {
      subscription.remove();
      document.removeEventListener("visibilitychange", changed);
    };
  }, []);
  return focused && foreground && documentVisible;
}

type MediaShape = Pick<CampaignMedia, "kind" | "status" | "width" | "height">;
export function CampaignMediaView({
  media,
  uri,
  token,
  visible,
  onView,
}: {
  media: MediaShape;
  uri: string | null;
  token?: string;
  visible: boolean;
  onView?: () => void;
}) {
  const { t } = useTranslation();
  const foreground = useCampaignForeground();
  const active = visible && foreground;
  if (media.status !== "READY")
    return (
      <View style={styles.message}>
        <AppText tone={media.status === "FAILED" ? "danger" : "muted"}>
          {t(`campaigns.media.status.${media.status}`)}
        </AppText>
      </View>
    );
  if (!uri) return <AppText tone="danger">{t("campaigns.media.loadFailed")}</AppText>;
  const ratio = media.width > 0 && media.height > 0 ? media.width / media.height : 9 / 16;
  return (
    <View style={[styles.frame, { aspectRatio: ratio, maxHeight: 420 }]}>
      {media.kind === "IMAGE" ? (
        <CampaignImage uri={uri} token={token} active={active} onView={onView} />
      ) : (
        <CampaignVideo uri={uri} token={token} active={active} onView={onView} />
      )}
    </View>
  );
}

function CampaignImage({
  uri,
  token,
  active,
  onView,
}: {
  uri: string;
  token?: string;
  active: boolean;
  onView?: () => void;
}) {
  const { t } = useTranslation();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [browser, setBrowser] = useState<{
    uri: string;
    token: string;
    source: string;
    attempt: number;
  } | null>(null);
  const needsBrowserFetch = Platform.OS === "web" && token !== undefined;
  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    setBrowser(null);
    if (!active || !needsBrowserFetch || token === undefined) return;
    let cancelled = false;
    let resource: CampaignImageResource | undefined;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    void loadCampaignImage(uri, token, controller.signal)
      .then((result) => {
        if (cancelled || result.uri === null) {
          result.release();
          return;
        }
        resource = result;
        setFailed(false);
        setBrowser({ uri, token, source: result.uri, attempt });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timeout);
      resource?.release();
    };
  }, [uri, token, active, needsBrowserFetch, attempt]);
  useEffect(() => {
    if (!active || !loaded || failed || !onView) return;
    const timer = setTimeout(onView, 2000);
    return () => clearTimeout(timer);
  }, [active, loaded, failed, onView]);
  const current =
    browser?.uri === uri && browser.token === token && browser.attempt === attempt
      ? browser.source
      : null;
  const source = !active
    ? undefined
    : needsBrowserFetch
      ? current
        ? { uri: current }
        : undefined
      : { uri, ...(token ? { headers: { Authorization: "Bearer " + token } } : {}) };
  return (
    <>
      {source ? (
        <Image
          source={source}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
          accessibilityLabel={t("campaigns.media.image")}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : null}
      {active && !loaded && !failed ? <Loading inverse label={t("common.loading")} /> : null}
      {failed ? (
        <View style={styles.message}>
          <AppText tone="inverse">{t("campaigns.media.loadFailed")}</AppText>
          <Button
            label={t("common.retry")}
            variant="light"
            onPress={() => setAttempt((v) => v + 1)}
          />
        </View>
      ) : null}
    </>
  );
}

function CampaignVideo({
  uri,
  token,
  active,
  onView,
}: {
  uri: string;
  token?: string;
  active: boolean;
  onView?: () => void;
}) {
  const { t } = useTranslation();
  const source = useVideoSource(uri, token, active);
  const player = useVideoPlayer(source.source, (instance) => {
    instance.loop = false;
    instance.timeUpdateEventInterval = 0.25;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const activeRef = useRef(active);
  const onViewRef = useRef(onView);
  activeRef.current = active;
  onViewRef.current = onView;
  useEffect(() => {
    if (!active) player.pause();
    return () => {
      try {
        player.pause();
      } catch {
        /* Released native player. */
      }
    };
  }, [active, player]);
  useEffect(() => {
    const tracker = createCampaignViewTracker(() => onViewRef.current?.());
    const play = player.addListener("playingChange", ({ isPlaying }) => {
      tracker.pause();
      if (isPlaying && !activeRef.current) player.pause();
    });
    const time = player.addListener("timeUpdate", ({ currentTime }) => {
      tracker.update(currentTime, player.duration, activeRef.current, player.playing);
    });
    return () => {
      play.remove();
      time.remove();
    };
  }, [player, uri]);
  return (
    <>
      {source.source !== null ? (
        <VideoView
          {...(Platform.OS === "web" ? { playsInline: true } : {})}
          player={player}
          style={StyleSheet.absoluteFill}
          nativeControls
          contentFit="contain"
          accessibilityLabel={t("campaigns.media.video")}
        />
      ) : null}
      {active && (source.loading || status === "loading") ? (
        <Loading inverse label={t("common.loading")} />
      ) : null}
      {source.failed || status === "error" ? (
        <View style={styles.message}>
          <AppText tone="inverse">{t("campaigns.media.loadFailed")}</AppText>
          <Button
            label={t("common.retry")}
            variant="light"
            onPress={() => {
              if (source.failed) source.retry();
              else if (source.source) void player.replaceAsync(source.source).catch(() => {});
            }}
          />
        </View>
      ) : null}
    </>
  );
}
const styles = StyleSheet.create({
  frame: {
    width: "100%",
    backgroundColor: colors.video,
    borderRadius: radius.md,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  message: { padding: spacing.md, gap: spacing.sm, alignItems: "center", justifyContent: "center" },
});
