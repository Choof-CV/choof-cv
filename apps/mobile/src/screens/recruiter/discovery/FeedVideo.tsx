import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Loading } from "../../../components/index.ts";
import { colors, spacing } from "../../../theme/tokens.ts";

/**
 * Vidéo verticale plein écran du fil recruteur, lue avec la session. `state` : « play » (à l'écran, lecture),
 * « preload » (suivante : chargée, en pause), « idle » (aucun chargement).
 */
export function FeedVideo({
  uri,
  token,
  state,
  label,
}: {
  uri: string;
  token: string;
  state: "play" | "preload" | "idle";
  label: string;
}) {
  const { t } = useTranslation();
  const player = useVideoPlayer(
    state === "idle" ? null : { uri, headers: { Authorization: `Bearer ${token}` } },
    (instance) => {
      instance.loop = true;
    },
  );
  const { status } = useEvent(player, "statusChange", { status: player.status });

  useEffect(() => {
    if (state === "play") player.play();
    else player.pause();
  }, [player, state]);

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
      {state === "play" && status === "loading" ? (
        <View style={styles.center}>
          <Loading label={t("discovery.loadingVideo")} />
        </View>
      ) : null}
      {state === "play" && status === "error" ? (
        <View style={styles.center}>
          <AppText tone="inverse">{t("videoCv.playbackFailed")}</AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    bottom: 0,
    start: 0,
    end: 0,
    backgroundColor: colors.text,
  },
  center: {
    position: "absolute",
    top: 0,
    bottom: 0,
    start: 0,
    end: 0,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.md,
  },
});
