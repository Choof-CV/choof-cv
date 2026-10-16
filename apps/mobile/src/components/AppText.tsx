import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { I18nManager, Platform, StyleSheet, Text, type TextProps } from "react-native";
import { colors, typography, type TypographyVariant } from "../theme/tokens.ts";

export type TextTone =
  "default" | "muted" | "subtle" | "primary" | "danger" | "success" | "warning" | "inverse";

const toneColors: Record<TextTone, string> = {
  default: colors.text,
  muted: colors.textSecondary,
  subtle: colors.textTertiary,
  primary: colors.primary,
  danger: colors.error,
  success: colors.success,
  warning: colors.warning,
  inverse: colors.onPrimary,
};

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  tone?: TextTone;
  children: ReactNode;
}

/** Texte typographié. L'alignement suit la direction de l'interface (FR : gauche, AR : droite). */
export function AppText({ variant = "body", tone = "default", style, ...props }: AppTextProps) {
  const { i18n } = useTranslation();
  const rtl = Platform.OS === "web" ? i18n.language === "ar" : I18nManager.isRTL;
  return (
    <Text
      style={[
        styles.base,
        typography[variant],
        { color: toneColors[tone], textAlign: rtl ? "right" : "left" },
        style,
      ]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  base: {
    writingDirection: "auto",
  },
});
