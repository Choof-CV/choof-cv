import { ActivityIndicator, StyleSheet, View } from "react-native";
import { colors, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";

export interface LoadingProps {
  label?: string;
  /** Occupe tout l'écran (démarrage) plutôt qu'une zone locale. */
  fullScreen?: boolean;
}

export function Loading({ label, fullScreen = false }: LoadingProps) {
  return (
    <View
      style={[styles.container, fullScreen && styles.fullScreen]}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <ActivityIndicator color={colors.primary} />
      {label === undefined ? null : (
        <AppText variant="caption" tone="muted">
          {label}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
  },
  fullScreen: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: colors.background,
  },
});
