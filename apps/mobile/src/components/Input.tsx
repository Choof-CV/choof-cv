import { useState } from "react";
import {
  I18nManager,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useTranslation } from "react-i18next";
import { colors, radius, spacing, typography } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export interface InputProps extends Omit<TextInputProps, "style"> {
  label: string;
  /** Message d'erreur déjà traduit, affiché sous le champ. */
  error?: string;
  /** Aide ou confirmation déjà traduite, affichée sous le champ quand il n'y a pas d'erreur. */
  helper?: string;
  /** Aide en vert (ex. « Les mots de passe correspondent »). */
  helperSuccess?: boolean;
  /** Pictogramme au début du champ. */
  icon?: IconName;
  /** Mot de passe : bouton « afficher / masquer ». */
  revealable?: boolean;
}

/** Champ de saisie avec libellé, focus visible, aide et erreur. */
export function Input({
  label,
  error,
  helper,
  helperSuccess = false,
  icon,
  revealable = false,
  secureTextEntry,
  onFocus,
  onBlur,
  ...props
}: InputProps) {
  const { t, i18n } = useTranslation();
  const rtl = Platform.OS === "web" ? i18n.language === "ar" : I18nManager.isRTL;
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const invalid = error !== undefined;
  return (
    <View style={styles.container}>
      <AppText variant="label">{label}</AppText>
      <View
        style={[
          styles.control,
          props.multiline === true && styles.controlMultiline,
          focused && styles.focused,
          invalid && styles.invalid,
          !invalid && helperSuccess && styles.valid,
        ]}
      >
        {icon === undefined ? null : (
          <View style={styles.lead}>
            <Icon name={icon} size={20} color={colors.textTertiary} />
          </View>
        )}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.textTertiary}
          secureTextEntry={secureTextEntry === true && !revealed}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            { textAlign: rtl ? "right" : "left" },
            icon !== undefined && styles.inputWithIcon,
            props.multiline === true ? styles.multiline : null,
          ]}
          {...props}
        />
        {revealable && secureTextEntry === true ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? t("common.hidePassword") : t("common.showPassword")}
            hitSlop={spacing.sm}
            onPress={() => setRevealed(!revealed)}
            style={styles.trail}
          >
            <Icon name={revealed ? "eyeOff" : "eye"} size={20} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {invalid ? (
        <View style={styles.help} accessibilityLiveRegion="polite">
          <Icon name="alert" size={16} color={colors.error} />
          <AppText variant="caption" tone="danger" style={styles.helpText}>
            {error}
          </AppText>
        </View>
      ) : helper === undefined ? null : (
        <View style={styles.help}>
          <Icon
            name={helperSuccess ? "check" : "info"}
            size={16}
            color={helperSuccess ? colors.success : colors.textSecondary}
          />
          <AppText
            variant="caption"
            tone={helperSuccess ? "success" : "muted"}
            style={styles.helpText}
          >
            {helper}
          </AppText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 6,
  },
  control: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  controlMultiline: {
    alignItems: "flex-start",
  },
  focused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  invalid: {
    borderColor: colors.error,
    borderWidth: 1.5,
  },
  valid: {
    borderColor: colors.success,
  },
  lead: {
    paddingStart: 14,
  },
  input: {
    fontSize: typography.body.fontSize,
    flex: 1,
    minHeight: 50,
    paddingHorizontal: spacing.md,
    color: colors.text,
    // Un TextInput n'hérite pas de l'alignement RTL : on l'aligne sur la direction courante.
  },
  inputWithIcon: {
    paddingStart: 10,
  },
  // Texte sur plusieurs lignes (ex. missions d'une expérience) : zone plus haute, texte en haut.
  multiline: {
    minHeight: 112,
    paddingVertical: spacing.ms,
    textAlignVertical: "top",
  },
  trail: {
    paddingHorizontal: spacing.ms,
  },
  help: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  helpText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
});
