import { StyleSheet, View } from "react-native";
import { colors, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Button } from "./Button.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export interface ErrorStateProps {
  title: string;
  message?: string;
  /** Détail technique facultatif (ex. identifiant de requête pour le support). */
  detail?: string;
  retryLabel?: string;
  onRetry?: () => void;
}

/** Erreur compréhensible et action de récupération (annoncée aux lecteurs d'écran). */
export function ErrorState({ title, message, detail, retryLabel, onRetry }: ErrorStateProps) {
  return (
    <View style={styles.container} accessibilityRole="alert">
      <StateIcon name="alert" tone="error" />
      <AppText variant="h3" style={styles.center}>
        {title}
      </AppText>
      {message === undefined ? null : (
        <AppText variant="bodySmall" tone="muted" style={styles.center}>
          {message}
        </AppText>
      )}
      {detail === undefined ? null : (
        <AppText variant="caption" tone="subtle" selectable style={styles.center}>
          {detail}
        </AppText>
      )}
      {onRetry === undefined || retryLabel === undefined ? null : (
        <Button
          label={retryLabel}
          variant="secondary"
          size="md"
          icon="refresh"
          onPress={onRetry}
          style={styles.action}
        />
      )}
    </View>
  );
}

export interface EmptyStateProps {
  icon: IconName;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Sur fond vidéo sombre (fil Talents). */
  inverse?: boolean;
}

/** État vide : message clair et action pour continuer. */
export function EmptyState({
  icon,
  title,
  message,
  actionLabel,
  onAction,
  inverse = false,
}: EmptyStateProps) {
  return (
    <View style={styles.container}>
      <StateIcon name={icon} tone={inverse ? "inverse" : "neutral"} />
      <AppText variant="h2" tone={inverse ? "inverse" : "default"} style={styles.center}>
        {title}
      </AppText>
      {message === undefined ? null : (
        <AppText
          variant="bodySmall"
          tone={inverse ? "inverse" : "muted"}
          style={[styles.center, inverse && styles.inverseMuted]}
        >
          {message}
        </AppText>
      )}
      {actionLabel === undefined || onAction === undefined ? null : (
        <Button
          label={actionLabel}
          // État vide : l'action proposée est la suite logique, donc le bouton principal.
          variant={inverse ? "light" : "primary"}
          size="md"
          onPress={onAction}
          style={styles.action}
        />
      )}
    </View>
  );
}

function StateIcon({ name, tone }: { name: IconName; tone: "error" | "neutral" | "inverse" }) {
  const look = {
    error: { backgroundColor: colors.errorTint, color: colors.error },
    neutral: { backgroundColor: colors.surfaceMuted, color: colors.textSecondary },
    inverse: { backgroundColor: colors.glass, color: colors.onPrimary },
  }[tone];
  return (
    <View style={[styles.icon, { backgroundColor: look.backgroundColor }]}>
      <Icon name={name} size={30} color={look.color} strokeWidth={1.75} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  icon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  center: {
    textAlign: "center",
    maxWidth: 320,
  },
  inverseMuted: {
    opacity: 0.78,
  },
  action: {
    marginTop: spacing.ms,
  },
});
