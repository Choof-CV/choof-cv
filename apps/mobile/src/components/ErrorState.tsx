import { StyleSheet, View } from "react-native";
import { colors, radius, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Button } from "./Button.tsx";

export interface ErrorStateProps {
  title: string;
  message?: string;
  /** Détail technique facultatif (ex. identifiant de requête pour le support). */
  detail?: string;
  retryLabel?: string;
  onRetry?: () => void;
}

export function ErrorState({ title, message, detail, retryLabel, onRetry }: ErrorStateProps) {
  return (
    <View style={styles.container} accessibilityRole="alert">
      <AppText variant="label" tone="danger">
        {title}
      </AppText>
      {message === undefined ? null : <AppText>{message}</AppText>}
      {detail === undefined ? null : (
        <AppText variant="caption" tone="muted" selectable>
          {detail}
        </AppText>
      )}
      {onRetry === undefined || retryLabel === undefined ? null : (
        <Button label={retryLabel} variant="secondary" onPress={onRetry} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.dangerSurface,
    borderRadius: radius.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
});
