import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { AppText, Button, Icon, Loading } from "../../../components/index.ts";
import { useVideoSource } from "../../../services/videoCv/useVideoSource.ts";
import { colors, spacing } from "../../../theme/tokens.ts";

/**
 * Vidéo verticale plein écran du fil recruteur, lue avec la session. `state` : « play » (à l'écran), « preload »
 * (suivante : chargée, en pause), « idle » (aucun chargement). Pause et son pilotés par le fil (§7.2
 * « lecture, pause, son ») ; la progression de la vidéo à l'écran est remontée au fil.
 */
export function FeedVideo({
  uri,
  token,
  state,
  paused,
  muted,
  label,
  onProgress,
}: {
  uri: string;
  token?: string;
  state: "play" | "preload" | "idle";
  paused: boolean;
  muted: boolean;
  label: string;
  /** Position et durée (secondes) de la vidéo à l'écran. */
  onProgress?: (currentTime: number, duration: number) => void;
}) {
  const { t } = useTranslation();
  const retrying = useRef(false);
  const retryGeneration = useRef(0);
  const [retryFailed, setRetryFailed] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) =>
      setAppActive(next === "active"),
    );
    return () => subscription.remove();
  }, []);
  const mediaSource = useVideoSource(uri, token, state !== "idle");
  const { source } = mediaSource;
  const hasSource = source !== null;
  const player = useVideoPlayer(source, (instance) => {
    instance.loop = true;
    instance.timeUpdateEventInterval = 0.25;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });

  useEffect(() => {
    retryGeneration.current += 1;
    retrying.current = false;
    setRetryFailed(false);
    return () => {
      retryGeneration.current += 1;
    };
  }, [player]);

  useEffect(() => {
    if (status === "readyToPlay") setRetryFailed(false);
  }, [status]);

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  useEffect(() => {
    if (hasSource && state === "play" && !paused && appActive) player.play();
    else player.pause();
  }, [player, state, paused, status, appActive, hasSource]);

  useEffect(() => {
    if (state !== "play" || onProgress === undefined) return;
    const subscription = player.addListener("timeUpdate", ({ currentTime }) => {
      onProgress(currentTime, player.duration);
    });
    return () => subscription.remove();
  }, [player, state, onProgress]);

  return (
    <View style={styles.container}>
      {!hasSource ? null : (
        <VideoView
          {...(Platform.OS === "web" ? { playsInline: true } : {})}
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          nativeControls={false}
          accessibilityLabel={label}
        />
      )}
      {state === "play" && (status === "loading" || mediaSource.loading) ? (
        <View style={styles.center}>
          <Loading inverse label={t("discovery.loadingVideo")} />
        </View>
      ) : null}
      {state === "play" && (status === "error" || retryFailed || mediaSource.failed) ? (
        <View style={[styles.center, styles.veil]}>
          <Icon name="alert" size={34} color={colors.onPrimary} />
          <AppText tone="inverse" variant="label" style={styles.text}>
            {t("videoCv.playbackFailed")}
          </AppText>
          {!hasSource && !mediaSource.failed ? null : (
            <Button
              label={t("common.retry")}
              variant="light"
              size="sm"
              icon="refresh"
              onPress={() => {
                if (retrying.current) return;
                if (Platform.OS === "web" && token !== undefined) {
                  setRetryFailed(false);
                  mediaSource.retry();
                  return;
                }
                if (source === null) return;
                const generation = retryGeneration.current;
                retrying.current = true;
                setRetryFailed(false);
                void player
                  .replaceAsync(source)
                  .catch(() => {
                    if (generation === retryGeneration.current) setRetryFailed(true);
                  })
                  .finally(() => {
                    if (generation === retryGeneration.current) retrying.current = false;
                  });
              }}
            />
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.video,
  },
  center: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.ms,
    padding: spacing.xl,
    paddingBottom: 160,
  },
  veil: {
    backgroundColor: "rgba(11, 13, 20, 0.45)",
  },
  text: {
    textAlign: "center",
  },
});
