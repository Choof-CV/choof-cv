import { I18nManager, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { colors, radius, spacing, typography } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";

export interface InputProps extends Omit<TextInputProps, "style"> {
  label: string;
  /** Message d'erreur déjà traduit, affiché sous le champ. */
  error?: string;
}

/** Champ de saisie avec libellé et erreur (aucun formulaire métier n'existe encore au socle). */
export function Input({ label, error, ...props }: InputProps) {
  return (
    <View style={styles.container}>
      <AppText variant="label">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        style={[
          styles.input,
          props.multiline === true ? styles.multiline : null,
          error === undefined ? null : styles.inputError,
        ]}
        {...props}
      />
      {error === undefined ? null : (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  input: {
    ...typography.body,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    color: colors.text,
    // Un TextInput n'hérite pas de l'alignement RTL : on l'aligne sur la direction courante.
    textAlign: I18nManager.isRTL ? "right" : "left",
  },
  // Texte sur plusieurs lignes (ex. missions d'une expérience) : zone plus haute, texte en haut.
  multiline: {
    minHeight: 112,
    paddingVertical: spacing.sm,
    textAlignVertical: "top",
  },
  inputError: {
    borderColor: colors.danger,
  },
});
