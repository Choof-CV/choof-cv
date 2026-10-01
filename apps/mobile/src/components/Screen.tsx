import type { ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { colors, spacing } from "../theme/tokens.ts";

export interface ScreenProps {
  children: ReactNode;
  /** Bords protégés : sous un en-tête de navigation, le haut est déjà géré par celui-ci. */
  edges?: readonly Edge[];
}

/** Conteneur d'écran : zone sûre, fond, marges et défilement vertical. */
export function Screen({ children, edges = ["bottom", "left", "right"] }: ScreenProps) {
  return (
    <SafeAreaView style={styles.safeArea} edges={edges}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    padding: spacing.md,
    gap: spacing.md,
  },
});
