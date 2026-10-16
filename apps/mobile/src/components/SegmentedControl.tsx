import { Pressable, StyleSheet, View } from "react-native";
import { colors, radius } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { haptic } from "../services/haptics.ts";
import { type Accent, useAccent } from "./Accent.tsx";

export interface SegmentedControlProps<T extends string> {
  /** `accent` : option des Speed Meetings, en rouge quand elle est choisie (même hors zone Speed Meeting). */
  options: readonly { value: T; label: string; lang?: string; accent?: Accent }[];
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
  const zone = useAccent();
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
            onPress={() => {
              if (!selected) haptic("select");
              onChange(option.value);
            }}
            style={[
              styles.item,
              compact && styles.itemCompact,
              selected && styles.selected,
              selected && (option.accent ?? zone) === "speedMeeting" && styles.selectedSpeedMeeting,
            ]}
          >
            <AppText
              variant="label"
              tone={selected ? "inverse" : "muted"}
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
    padding: 4,
    gap: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
  },
  item: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  itemCompact: {
    flex: 0,
    minHeight: 30,
    paddingHorizontal: 10,
  },
  // Choix actif : pastille noire, texte blanc (lecture immédiate, en noir et blanc).
  selected: {
    backgroundColor: colors.primary,
  },
  selectedSpeedMeeting: {
    backgroundColor: colors.speedMeeting,
  },
  textCompact: {
    fontSize: 13,
  },
});
