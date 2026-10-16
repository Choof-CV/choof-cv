import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { ReactNode } from "react";
import { colors, radius, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export interface ChipProps {
  label: string;
  onPress: () => void;
  /** Filtre actif : fond foncé. */
  active?: boolean;
  icon?: IconName;
  /** Nombre de filtres actifs affiché dans une pastille. */
  count?: number;
  /** Ouvre un choix (chevron vers le bas). */
  dropdown?: boolean;
  accessibilityHint?: string;
}

/** Puce de filtre (barre de filtres horizontale). */
export function Chip({
  label,
  onPress,
  active = false,
  icon,
  count,
  dropdown = false,
  accessibilityHint,
}: ChipProps) {
  const color = active ? colors.onPrimary : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count === undefined || count === 0 ? label : `${label} (${count})`}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
    >
      {icon === undefined ? null : <Icon name={icon} size={18} color={color} />}
      <AppText variant="label" style={{ color }}>
        {label}
      </AppText>
      {count === undefined || count === 0 ? null : (
        <View style={[styles.count, active && styles.countActive]}>
          <AppText variant="caption" style={[styles.countText, active && styles.countTextActive]}>
            {count}
          </AppText>
        </View>
      )}
      {dropdown ? <Icon name="chevronDown" size={16} color={color} /> : null}
    </Pressable>
  );
}

/** Rangée de puces défilant horizontalement. */
export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export interface OptionChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
}

/** Option d'un filtre ou d'un choix (feuille de filtres) : coche et fond teinté une fois choisie. */
export function OptionChip({ label, selected, onPress }: OptionChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        selected && styles.optionSelected,
        pressed && styles.pressed,
      ]}
    >
      {selected ? (
        <Icon name="check" size={16} color={colors.primaryDark} strokeWidth={2.4} />
      ) : null}
      <AppText
        variant="bodySmall"
        style={[styles.optionLabel, selected && styles.optionLabelSelected]}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

/** Groupe d'options qui passe à la ligne. */
export function OptionGroup({ children }: { children: ReactNode }) {
  return <View style={styles.wrap}>{children}</View>;
}

const styles = StyleSheet.create({
  row: {
    gap: spacing.sm,
    paddingHorizontal: spacing.ml,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingStart: 14,
    paddingEnd: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  chipActive: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  pressed: {
    opacity: 0.8,
  },
  count: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  countActive: {
    backgroundColor: colors.surface,
  },
  countText: {
    color: colors.onPrimary,
    fontWeight: "700",
  },
  countTextActive: {
    color: colors.text,
  },
  wrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  optionSelected: {
    backgroundColor: colors.primaryTint,
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  optionLabel: {
    fontWeight: "500",
  },
  optionLabelSelected: {
    color: colors.primaryDark,
    fontWeight: "600",
  },
});
