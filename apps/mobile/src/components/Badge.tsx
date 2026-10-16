import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { colors, radius, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { useAccent } from "./Accent.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export type BadgeTone =
  | "neutral"
  | "primary"
  | "info"
  | "success"
  | "warning"
  | "error"
  | "accent"
  | "accentSolid"
  | "glass";

const TONES: Record<BadgeTone, { background: string; color: string }> = {
  neutral: { background: colors.surfaceMuted, color: colors.textSecondary },
  primary: { background: colors.primaryTint, color: colors.primaryDark },
  info: { background: colors.infoTint, color: colors.info },
  success: { background: colors.successTint, color: colors.success },
  warning: { background: colors.warningTint, color: colors.warning },
  error: { background: colors.errorTint, color: colors.error },
  accent: { background: colors.accentTint, color: colors.accentInk },
  accentSolid: { background: colors.accent, color: colors.onAccent },
  glass: { background: "rgba(255, 255, 255, 0.18)", color: colors.onPrimary },
};

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  /** Pastille de couleur devant le libellé (statuts) ; jamais seule : le libellé porte le sens. */
  dot?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}

/** Badge de statut : couleur ET libellé (le sens ne repose jamais sur la seule couleur). */
/** Accent Speed Meeting : les pastilles d'accent (ex. « Recrutement urgent ») passent en rouge. */
const SPEED_MEETING_TONES: Partial<Record<BadgeTone, { background: string; color: string }>> = {
  accentSolid: { background: colors.speedMeeting, color: colors.onPrimary },
  accent: { background: colors.speedMeetingTint, color: colors.speedMeeting },
  primary: { background: colors.speedMeetingTint, color: colors.speedMeeting },
};

export function Badge({ label, tone = "neutral", dot = true, icon, style }: BadgeProps) {
  const accent = useAccent();
  const look = (accent === "speedMeeting" ? SPEED_MEETING_TONES[tone] : undefined) ?? TONES[tone];
  return (
    <View style={[styles.badge, { backgroundColor: look.background }, style]}>
      {icon !== undefined ? (
        <Icon name={icon} size={14} color={look.color} strokeWidth={2.2} />
      ) : dot ? (
        <View style={[styles.dot, { backgroundColor: look.color }]} />
      ) : null}
      <AppText variant="caption" style={[styles.label, { color: look.color }]} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

export type TagKind = "default" | "required" | "optional" | "glass";

/** Étiquette de compétence ou de critère (obligatoire, souhaitée, sur vidéo). */
export function Tag({ label, kind = "default" }: { label: string; kind?: TagKind }) {
  return (
    <View style={[styles.tag, tagStyles[kind]]}>
      {kind === "required" ? (
        <Icon name="check" size={14} color={colors.primaryDark} strokeWidth={2.6} />
      ) : null}
      <AppText
        variant="bodySmall"
        style={[
          styles.tagLabel,
          kind === "required" && styles.tagRequired,
          kind === "optional" && styles.tagOptional,
          kind === "glass" && styles.tagGlass,
        ]}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

/** Liste d'étiquettes qui passe à la ligne. */
export function TagList({ children }: { children: ReactNode }) {
  return <View style={styles.tags}>{children}</View>;
}

const tagStyles = StyleSheet.create({
  default: { backgroundColor: colors.surfaceMuted },
  required: { backgroundColor: colors.primaryTint },
  optional: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.borderStrong },
  glass: { backgroundColor: "rgba(255, 255, 255, 0.16)" },
});

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    minHeight: 26,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontWeight: "600",
  },
  tags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: 30,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
  },
  tagLabel: {
    fontWeight: "500",
  },
  tagRequired: {
    color: colors.primaryDark,
    fontWeight: "600",
  },
  tagOptional: {
    color: colors.textSecondary,
  },
  tagGlass: {
    color: colors.onPrimary,
  },
});
