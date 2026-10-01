import type { ReactNode } from "react";
import { StyleSheet, Text, type TextProps } from "react-native";
import { colors, typography, type TypographyVariant } from "../theme/tokens.ts";

type Tone = "default" | "muted" | "danger" | "success" | "inverse";

const toneColors: Record<Tone, string> = {
  default: colors.text,
  muted: colors.textMuted,
  danger: colors.danger,
  success: colors.success,
  inverse: colors.onPrimary,
};

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  tone?: Tone;
  children: ReactNode;
}

/** Texte typographié. L'alignement suit la direction de l'interface (FR : gauche, AR : droite). */
export function AppText({ variant = "body", tone = "default", style, ...props }: AppTextProps) {
  return (
    <Text
      style={[styles.base, typography[variant], { color: toneColors[tone] }, style]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  base: {
    writingDirection: "auto",
  },
});
