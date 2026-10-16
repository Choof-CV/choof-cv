import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { AppText, Icon, IconButton, SpeedMeetingAccent } from "../../components/index.ts";
import { useNotificationCounts } from "../../state/NotificationsProvider.tsx";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import { liveCountLabel } from "./liveSpeedMeetings.ts";
import { useLiveSpeedMeetings } from "./useLiveSpeedMeetings.ts";

/**
 * Entrée des Speed Meetings, en haut du fil. Au moins un Speed Meeting EN DIRECT pour la personne (candidat : qui
 * correspond à son profil et à ses critères ; recruteur : de son entreprise) → pastille « ● 3 en direct » avec un
 * point qui pulse (demande de Choof CV du 17/10/2026). Sinon : tuile rouge avec l'icône Speed Meeting (choisie par
 * Choof CV le 16/10/2026), avec le nombre de notifications non lues des Speed Meetings.
 */
export function SpeedMeetingsButton({
  onPress,
  variant = "tinted",
  active = false,
}: {
  onPress: () => void;
  variant?: "tinted" | "glass";
  active?: boolean;
}) {
  const { t } = useTranslation();
  const { counts } = useNotificationCounts();
  const live = useLiveSpeedMeetings();
  const unread = counts.unreadSpeedMeetings ?? 0;

  if (live > 0) {
    // Rouge des Speed Meetings : pastille rouge pleine sur la vidéo ou quand elle est active, sinon contour rouge.
    const solid = variant === "glass" || active;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("speedMeetings.liveNowA11y", { count: live })}
        onPress={onPress}
        hitSlop={4}
        style={({ pressed }) => [
          styles.pill,
          solid ? styles.pillSolid : styles.pillOutline,
          pressed && styles.pressed,
        ]}
      >
        <PulsingDot color={solid ? colors.onPrimary : colors.speedMeeting} />
        <AppText
          variant="label"
          style={[styles.pillText, { color: solid ? colors.onPrimary : colors.speedMeeting }]}
          numberOfLines={1}
        >
          {t("speedMeetings.liveNow", { count: liveCountLabel(live) })}
        </AppText>
        <Icon
          name="speedMeeting"
          size={22}
          color={solid ? colors.onPrimary : colors.speedMeeting}
          strokeWidth={2}
        />
      </Pressable>
    );
  }

  return (
    <SpeedMeetingAccent>
      <IconButton
        icon="speedMeeting"
        variant="solid"
        size={48}
        iconSize={30}
        active={active}
        label={
          unread > 0
            ? `${t("navigation.speedMeetings")} (${String(unread)})`
            : t("navigation.speedMeetings")
        }
        count={unread}
        onPress={onPress}
      />
    </SpeedMeetingAccent>
  );
}

/** Point « en direct » qui pulse doucement (halo qui s'agrandit et s'efface). */
function PulsingDot({ color }: { color: string }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View style={styles.dotBox} accessibilityElementsHidden importantForAccessibility="no">
      <Animated.View
        style={[
          styles.dot,
          styles.halo,
          { backgroundColor: color },
          {
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
            transform: [
              { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) },
            ],
          },
        ]}
      />
      <View style={[styles.dot, { backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.ms,
    borderRadius: radius.pill,
  },
  pillOutline: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.speedMeeting,
  },
  pillSolid: {
    backgroundColor: colors.speedMeeting,
  },
  pillText: {
    fontWeight: "700",
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  dotBox: {
    width: 10,
    height: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.live,
  },
  halo: {
    position: "absolute",
  },
});
