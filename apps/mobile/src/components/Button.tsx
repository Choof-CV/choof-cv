import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { haptic } from "../services/haptics.ts";
import { useAccent } from "./Accent.tsx";
import { colors, radius, spacing } from "../theme/tokens.ts";
import { AppText, type TextTone } from "./AppText.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export type ButtonVariant =
  "primary" | "secondary" | "tertiary" | "danger" | "dangerSolid" | "glass" | "light";
export type ButtonSize = "lg" | "md" | "sm";

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Pictogramme avant le libellé. */
  icon?: IconName;
  /** Pictogramme après le libellé (ex. flèche « continuer », retournée en arabe). */
  iconEnd?: IconName;
  disabled?: boolean;
  loading?: boolean;
  /** Bouton sélectionné dans un groupe de choix (ex. langue). */
  selected?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

const HEIGHT: Record<ButtonSize, number> = { lg: 54, md: 46, sm: 38 };

const VARIANTS: Record<
  ButtonVariant,
  { box: ViewStyle; pressed: ViewStyle; text: TextTone; color: string }
> = {
  primary: {
    box: { backgroundColor: colors.primary },
    pressed: { backgroundColor: colors.primaryDark },
    text: "onPrimary",
    color: colors.onPrimary,
  },
  secondary: {
    box: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.primary },
    pressed: { backgroundColor: colors.surfaceMuted },
    text: "default",
    color: colors.text,
  },
  tertiary: {
    box: { backgroundColor: "transparent" },
    pressed: { backgroundColor: colors.primaryTint },
    text: "primary",
    color: colors.primary,
  },
  danger: {
    box: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.dangerBorder },
    pressed: { backgroundColor: colors.errorTint },
    text: "danger",
    color: colors.error,
  },
  dangerSolid: {
    box: { backgroundColor: colors.error },
    pressed: { backgroundColor: colors.speedMeetingPressed },
    text: "inverse",
    color: colors.onVideo,
  },
  glass: {
    box: { backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder },
    pressed: { backgroundColor: "rgba(255, 255, 255, 0.26)" },
    text: "inverse",
    color: colors.onVideo,
  },
  light: {
    box: { backgroundColor: colors.surface },
    pressed: { backgroundColor: colors.surfaceMuted },
    text: "default",
    color: colors.text,
  },
};

/**
 * Accent Speed Meeting (zone `SpeedMeetingAccent`) : action principale rouge, secondaire à contour rouge, tertiaire
 * en texte rouge. Les autres variantes (danger, glass, light) gardent leur sens.
 */
const SPEED_MEETING: Partial<
  Record<ButtonVariant, { box: ViewStyle; pressed: ViewStyle; color: string }>
> = {
  primary: {
    box: { backgroundColor: colors.speedMeeting },
    pressed: { backgroundColor: colors.speedMeetingPressed },
    color: colors.onVideo,
  },
  secondary: {
    box: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.speedMeeting },
    pressed: { backgroundColor: colors.speedMeetingTint },
    color: colors.speedMeeting,
  },
  tertiary: {
    box: { backgroundColor: "transparent" },
    pressed: { backgroundColor: colors.speedMeetingTint },
    color: colors.speedMeeting,
  },
};

/** Variantes d'action principale : confirmées par un léger retour tactile. */
const HAPTIC: ReadonlySet<ButtonVariant> = new Set(["primary", "dangerSolid"]);

/** Variantes pleines : grisées quand elles sont désactivées (les autres passent en transparence). */
const SOLID: ReadonlySet<ButtonVariant> = new Set(["primary", "secondary", "dangerSolid", "light"]);

/**
 * Bouton du design system : une action principale par écran, les autres en secondaire ou tertiaire. Forme en
 * pilule ; désactivé : fond et texte gris (lisible, sans blanc sur gris clair) ; appui : léger enfoncement.
 */
export function Button({
  label,
  onPress,
  variant = "primary",
  size = "lg",
  icon,
  iconEnd,
  disabled = false,
  loading = false,
  selected,
  accessibilityHint,
  style,
}: ButtonProps) {
  const inactive = disabled || loading;
  const accent = useAccent();
  const accented = accent === "speedMeeting" ? SPEED_MEETING[variant] : undefined;
  const look = accented === undefined ? VARIANTS[variant] : { ...VARIANTS[variant], ...accented };
  // Désactivé (hors chargement) : couleurs grises propres, pour toutes les variantes pleines.
  const greyed = disabled && !loading && SOLID.has(variant);
  const contentColor = greyed ? colors.disabledText : look.color;
  const iconSize = size === "sm" ? 16 : 18;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading, selected }}
      disabled={inactive}
      onPress={() => {
        // Action principale : léger retour tactile qui confirme l'appui.
        if (HAPTIC.has(variant)) haptic("tap");
        onPress();
      }}
      style={({ pressed }) => [
        styles.base,
        { minHeight: HEIGHT[size], borderRadius: radius.pill },
        size === "lg" ? styles.padLg : styles.padMd,
        look.box,
        selected === true && styles.selected,
        pressed && look.pressed,
        pressed && styles.pressed,
        greyed ? styles.disabledSolid : inactive && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={contentColor} />
      ) : (
        <View style={styles.content}>
          {icon === undefined ? null : <Icon name={icon} size={iconSize} color={contentColor} />}
          <AppText
            variant={size === "lg" ? "button" : "label"}
            tone={look.text}
            style={[
              styles.label,
              size === "md" && styles.labelMd,
              accented !== undefined && { color: accented.color },
              greyed && styles.disabledText,
            ]}
            numberOfLines={2}
          >
            {label}
          </AppText>
          {iconEnd === undefined ? null : (
            <Icon name={iconEnd} size={iconSize} color={contentColor} flipRtl />
          )}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: "center",
    justifyContent: "center",
  },
  padLg: {
    paddingHorizontal: spacing.ml,
  },
  padMd: {
    paddingHorizontal: spacing.md,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  label: {
    textAlign: "center",
  },
  labelMd: {
    fontSize: 15,
    letterSpacing: 0.15,
  },
  selected: {
    backgroundColor: colors.primaryTint,
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
  disabledSolid: {
    backgroundColor: colors.disabledSurface,
    borderColor: colors.disabledSurface,
  },
  disabledText: {
    color: colors.disabledText,
  },
  disabled: {
    opacity: 0.45,
  },
});
