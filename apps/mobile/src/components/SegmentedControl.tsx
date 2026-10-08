import { Pressable, StyleSheet, View } from "react-native";
import { colors, radius } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";

export interface SegmentedControlProps<T extends string> {
  options: readonly { value: T; label: string; lang?: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Libellé du groupe pour les lecteurs d'écran. */
  label: string;
  compact?: boolean;
}

/** Choix exclusif compact (langue, onglets d'une liste). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  compact = false,
}: SegmentedControlProps<T>) {
  return (
    <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLanguage={option.lang}
            onPress={() => onChange(option.value)}
            style={[styles.item, compact && styles.itemCompact, selected && styles.selected]}
          >
            <AppText
              variant="label"
              tone={selected ? "default" : "muted"}
              style={compact && styles.textCompact}
            >
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    flexDirection: "row",
    padding: 3,
    gap: 2,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  item: {
    flex: 1,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  itemCompact: {
    flex: 0,
    minHeight: 30,
    paddingHorizontal: 10,
  },
  selected: {
    backgroundColor: colors.surface,
    shadowColor: "#111827",
    shadowOpacity: 0.08,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  textCompact: {
    fontSize: 13,
  },
});
