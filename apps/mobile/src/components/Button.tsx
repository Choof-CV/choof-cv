import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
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

const HEIGHT: Record<ButtonSize, number> = { lg: 56, md: 44, sm: 36 };

const VARIANTS: Record<
  ButtonVariant,
  { box: ViewStyle; pressed: ViewStyle; text: TextTone; color: string }
> = {
  primary: {
    box: { backgroundColor: colors.primary },
    pressed: { backgroundColor: colors.primaryDark },
    text: "inverse",
    color: colors.onPrimary,
  },
  secondary: {
    box: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.text },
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
    box: { backgroundColor: colors.surface, borderWidth: 1, borderColor: "#F0C6C2" },
    pressed: { backgroundColor: colors.errorTint },
    text: "danger",
    color: colors.error,
  },
  dangerSolid: {
    box: { backgroundColor: colors.error },
    pressed: { backgroundColor: "#912018" },
    text: "inverse",
    color: colors.onPrimary,
  },
  glass: {
    box: { backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder },
    pressed: { backgroundColor: "rgba(255, 255, 255, 0.26)" },
    text: "inverse",
    color: colors.onPrimary,
  },
  light: {
    box: { backgroundColor: colors.surface },
    pressed: { backgroundColor: colors.surfaceMuted },
    text: "default",
    color: colors.text,
  },
};

/** Bouton du design system : une action principale par écran, les autres en secondaire ou tertiaire. */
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
  const look = VARIANTS[variant];
  const iconSize = size === "sm" ? 16 : 18;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading, selected }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        { minHeight: HEIGHT[size], borderRadius: size === "sm" ? radius.sm + 2 : radius.md + 2 },
        size === "lg" ? styles.padLg : styles.padMd,
        look.box,
        selected === true && styles.selected,
        pressed && look.pressed,
        pressed && styles.pressed,
        inactive && (variant === "primary" ? styles.disabledPrimary : styles.disabled),
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={look.color} />
      ) : (
        <View style={styles.content}>
          {icon === undefined ? null : <Icon name={icon} size={iconSize} color={look.color} />}
          <AppText
            variant={size === "lg" ? "button" : "label"}
            tone={look.text}
            style={[styles.label, size === "md" && styles.labelMd]}
            numberOfLines={2}
          >
            {label}
          </AppText>
          {iconEnd === undefined ? null : (
            <Icon name={iconEnd} size={iconSize} color={look.color} flipRtl />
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
  },
  selected: {
    backgroundColor: colors.primaryTint,
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  pressed: {
    transform: [{ scale: 0.98 }],
  },
  disabledPrimary: {
    backgroundColor: colors.disabled,
  },
  disabled: {
    opacity: 0.5,
  },
});
