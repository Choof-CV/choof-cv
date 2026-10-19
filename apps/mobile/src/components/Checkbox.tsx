import { Pressable, StyleSheet, View } from "react-native";
import { colors, radius, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Icon } from "./Icon.tsx";
import { haptic } from "../services/haptics.ts";
import { useAccent } from "./Accent.tsx";

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Contour d'erreur (consentement obligatoire non coché). */
  invalid?: boolean;
  /** Présentation en carte (ex. consentements de l'inscription). */
  card?: boolean;
  disabled?: boolean;
}

/** Case à cocher accessible (rôle « checkbox »). */
export function Checkbox({
  label,
  checked,
  onChange,
  invalid = false,
  card = false,
  disabled = false,
}: CheckboxProps) {
  const accent = useAccent();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => {
        haptic("select");
        onChange(!checked);
      }}
      style={({ pressed }) => [
        styles.row,
        card && styles.card,
        card && checked && styles.cardChecked,
        card && invalid && !checked && styles.cardInvalid,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View
        style={[
          styles.box,
          checked && styles.checked,
          checked && accent === "speedMeeting" && styles.checkedSpeedMeeting,
          invalid && !checked && styles.invalid,
        ]}
      >
        {checked ? (
          <Icon
            name="check"
            size={16}
            color={accent === "speedMeeting" ? colors.onVideo : colors.onPrimary}
            strokeWidth={3}
          />
        ) : null}
      </View>
      <AppText variant={card ? "label" : "body"} style={styles.label}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  disabled: { opacity: 0.5 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.ms,
    paddingVertical: spacing.xs,
  },
  card: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryTint,
  },
  cardInvalid: {
    borderColor: colors.error,
  },
  pressed: {
    opacity: 0.85,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  checked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  checkedSpeedMeeting: {
    backgroundColor: colors.speedMeeting,
    borderColor: colors.speedMeeting,
  },
  invalid: {
    borderColor: colors.error,
  },
  label: {
    flex: 1,
    paddingTop: 2,
  },
});
