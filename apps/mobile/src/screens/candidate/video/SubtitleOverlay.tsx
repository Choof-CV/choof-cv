import type { VideoPlayer } from "expo-video";
import { useEffect, useState } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { AppText } from "../../../components/index.ts";
import { activeCue, type Subtitles } from "../../../services/videoCv/subtitles.ts";
import { colors, radius, spacing } from "../../../theme/tokens.ts";

/** Position de lecture (ms), suivie seulement quand des sous-titres sont à afficher. */
export function usePlaybackPosition(player: VideoPlayer, active: boolean): number {
  const [positionMs, setPositionMs] = useState(0);
  useEffect(() => {
    if (!active) return;
    player.timeUpdateEventInterval = 0.25;
    const subscription = player.addListener("timeUpdate", ({ currentTime }) => {
      setPositionMs(Math.round(currentTime * 1000));
    });
    return () => subscription.remove();
  }, [player, active]);
  return positionMs;
}

/**
 * Sous-titres saisis par le candidat (CDC §6.3), affichés par-dessus la vidéo : phrase en cours, sens de lecture
 * de la langue (arabe de droite à gauche). Ne capte aucun geste (lecture, pause, défilement inchangés).
 */
export function SubtitleOverlay({
  subtitles,
  positionMs,
  style,
}: {
  subtitles: Subtitles | null | undefined;
  positionMs: number;
  style?: ViewStyle;
}) {
  if (subtitles === null || subtitles === undefined) return null;
  const cue = activeCue(subtitles.cues, positionMs);
  if (cue === null) return null;
  const rtl = subtitles.language === "ar";
  return (
    <View pointerEvents="none" style={[styles.wrap, style]}>
      <AppText
        accessibilityLanguage={subtitles.language}
        style={[styles.text, { writingDirection: rtl ? "rtl" : "ltr" }]}
      >
        {cue.text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    alignItems: "center",
  },
  text: {
    color: colors.onPrimary,
    backgroundColor: "rgba(0, 0, 0, 0.62)",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    overflow: "hidden",
  },
});
