import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  I18nManager,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { colors, colorScheme, radius, spacing, typography } from "../theme/tokens.ts";
import { useInputFont } from "./AppText.tsx";
import { Icon } from "./Icon.tsx";

export interface SearchBarProps extends Pick<
  TextInputProps,
  "autoFocus" | "onSubmitEditing" | "maxLength" | "onFocus" | "onBlur"
> {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  /** Libellé lu par les lecteurs d'écran. */
  label: string;
  /** Sur fond vidéo sombre (fil Talents). */
  dark?: boolean;
}

/** Champ de recherche : pictogramme, effacement en un geste, focus visible. */
export function SearchBar({
  value,
  onChangeText,
  placeholder,
  label,
  dark = false,
  onFocus,
  onBlur,
  ...props
}: SearchBarProps) {
  const { t } = useTranslation();
  const inputFont = useInputFont();
  const [focused, setFocused] = useState(false);
  const iconColor = dark ? "rgba(255, 255, 255, 0.75)" : colors.textTertiary;
  return (
    <View style={[styles.bar, dark && styles.dark, focused && !dark && styles.focused]}>
      <Icon name="search" size={20} color={iconColor} />
      <TextInput
        keyboardAppearance={colorScheme}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={dark ? "rgba(255, 255, 255, 0.55)" : colors.textTertiary}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, inputFont, dark && styles.inputDark]}
        {...props}
      />
      {value === "" ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.clearSearch")}
          hitSlop={spacing.sm}
          onPress={() => onChangeText("")}
          style={styles.clear}
        >
          <Icon name="x" size={18} color={iconColor} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 48,
    paddingStart: spacing.md,
    paddingEnd: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.surfaceMuted,
    backgroundColor: colors.surfaceMuted,
  },
  focused: {
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  dark: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  input: {
    flex: 1,
    height: "100%",
    fontSize: typography.body.fontSize,
    color: colors.text,
    textAlign: I18nManager.isRTL ? "right" : "left",
  },
  inputDark: {
    color: colors.onVideo,
  },
  clear: {
    padding: spacing.xs,
  },
});
