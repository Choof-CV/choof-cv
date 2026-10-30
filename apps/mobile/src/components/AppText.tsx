import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { I18nManager, StyleSheet, Text, type TextProps, type TextStyle } from "react-native";
import { withFont } from "../theme/fonts.ts";
import { colors, typography, type TypographyVariant } from "../theme/tokens.ts";

export type TextTone =
  | "default"
  | "muted"
  | "subtle"
  | "primary"
  | "danger"
  | "success"
  | "warning"
  | "inverse"
  | "onPrimary";

const toneColors: Record<TextTone, string> = {
  default: colors.text,
  muted: colors.textSecondary,
  subtle: colors.textTertiary,
  primary: colors.primary,
  danger: colors.error,
  success: colors.success,
  warning: colors.warning,
  /** Sur la vidéo, un voile ou le rouge : toujours blanc. */
  inverse: colors.onVideo,
  /** Sur l'action principale (blanc en mode clair, noir en mode sombre). */
  onPrimary: colors.onPrimary,
};

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  tone?: TextTone;
  children: ReactNode;
}

/** Texte typographié. L'alignement suit la direction de l'interface (FR : gauche, AR : droite). */
export function AppText({ variant = "body", tone = "default", style, ...props }: AppTextProps) {
  const arabic = useArabicScript();
  // RN 0.88 : flatten n'a plus de paramètre de type et son résultat inclut les valeurs animées (absentes ici).
  const flat = (StyleSheet.flatten([
    styles.base,
    typography[variant],
    { color: toneColors[tone], textAlign: I18nManager.isRTL ? "right" : "left" },
    style,
    // Écriture arabe liée : un interlettrage (même léger) sépare les lettres qui doivent se joindre.
    arabic ? styles.arabic : null,
  ]) ?? {}) as TextStyle;
  return <Text style={withFont(flat, variant, arabic)} {...props} />;
}

/**
 * Police des textes dessinés par la navigation (titres d'en-tête, libellés d'onglets), qui n'utilisent pas AppText :
 * mêmes familles que le reste de l'application, arabe compris.
 */
export function useNavigationFont(
  variant: TypographyVariant,
  fontWeight?: TextStyle["fontWeight"],
): Pick<TextStyle, "fontFamily" | "fontWeight"> {
  const style = withFont({ fontWeight }, variant, useArabicScript());
  return style.fontFamily === undefined ? { fontWeight } : { fontFamily: style.fontFamily };
}

/** Police du texte courant pour un champ de saisie (un TextInput n'utilise pas AppText). */
export function useInputFont(fontWeight?: TextStyle["fontWeight"]): TextStyle {
  return withFont({ fontWeight }, "body", useArabicScript());
}

/** L'interface est en arabe : la famille arabe est utilisée pour tous les textes. */
function useArabicScript(): boolean {
  const { i18n } = useTranslation();
  return (i18n.resolvedLanguage ?? i18n.language) === "ar";
}

const styles = StyleSheet.create({
  base: {
    writingDirection: "auto",
  },
  arabic: {
    letterSpacing: 0,
  },
});
