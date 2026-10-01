import { Pressable, StyleSheet, View } from "react-native";
import { colors, radius, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Contour d'erreur (consentement obligatoire non coché). */
  invalid?: boolean;
}

/** Case à cocher accessible (rôle « checkbox »), sans dépendance. */
export function Checkbox({ label, checked, onChange, invalid = false }: CheckboxProps) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      style={styles.row}
    >
      <View style={[styles.box, checked && styles.checked, invalid && !checked && styles.invalid]}>
        {checked ? (
          <AppText tone="inverse" variant="label">
            ✓
          </AppText>
        ) : null}
      </View>
      <AppText style={styles.label}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  checked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  invalid: {
    borderColor: colors.danger,
  },
  label: {
    flex: 1,
  },
});
