import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Icon, Loading } from "../../../components/index.ts";
import { colors, spacing } from "../../../theme/tokens.ts";
import type { Subtitles } from "../../../services/videoCv/subtitles.ts";
import { SubtitleOverlay, usePlaybackPosition } from "../../candidate/video/SubtitleOverlay.tsx";

/**
 * Vidéo verticale plein écran du fil recruteur, lue avec la session (`token`), ou du fil public sans compte
 * (`token` nul : aucun en-tête d'autorisation). `state` : « play » (à l'écran), « preload »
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
  subtitles,
}: {
  uri: string;
  token: string | null;
  state: "play" | "preload" | "idle";
  paused: boolean;
  muted: boolean;
  label: string;
  /** Position et durée (secondes) de la vidéo à l'écran. */
  onProgress?: (currentTime: number, duration: number) => void;
  /** Sous-titres affichés par-dessus la vidéo à l'écran (§6.3). */
  subtitles?: Subtitles | null;
}) {
  const { t } = useTranslation();
  const retrying = useRef(false);
  const retryGeneration = useRef(0);
  const [retryFailed, setRetryFailed] = useState(false);
  const source =
    state === "idle"
      ? null
      : token === null
        ? { uri }
        : { uri, headers: { Authorization: `Bearer ${token}` } };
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
    if (state === "play" && !paused) player.play();
    else player.pause();
  }, [player, state, paused, status]);

  useEffect(() => {
    if (state !== "play" || onProgress === undefined) return;
    const subscription = player.addListener("timeUpdate", ({ currentTime }) => {
      onProgress(currentTime, player.duration);
    });
    return () => subscription.remove();
  }, [player, state, onProgress]);

  const positionMs = usePlaybackPosition(
    player,
    state === "play" && (subtitles?.cues.length ?? 0) > 0,
  );
  return (
    <View style={styles.container}>
      {state === "idle" ? null : (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          accessibilityLabel={label}
        />
      )}
      {state === "play" ? (
        <SubtitleOverlay subtitles={subtitles} positionMs={positionMs} style={styles.subtitles} />
      ) : null}
      {state === "play" && status === "loading" ? (
        <View style={styles.center}>
          <Loading inverse label={t("discovery.loadingVideo")} />
        </View>
      ) : null}
      {state === "play" && (status === "error" || retryFailed) ? (
        <View style={[styles.center, styles.veil]}>
          <Icon name="alert" size={34} color={colors.onPrimary} />
          <AppText tone="inverse" variant="label" style={styles.text}>
            {t("videoCv.playbackFailed")}
          </AppText>
          {source === null ? null : (
            <Button
              label={t("common.retry")}
              variant="light"
              size="sm"
              icon="refresh"
              onPress={() => {
                if (retrying.current) return;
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
  subtitles: { top: "50%" },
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
    backgroundColor: "rgba(0, 0, 0, 0.45)",
  },
  text: {
    textAlign: "center",
  },
});
