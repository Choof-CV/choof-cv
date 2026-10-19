import { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { colors, radius, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";

export interface LoadingProps {
  label?: string;
  /** Occupe tout l'écran (démarrage) plutôt qu'une zone locale. */
  fullScreen?: boolean;
  /** Indicateur clair, sur fond vidéo sombre. */
  inverse?: boolean;
}

export function Loading({ label, fullScreen = false, inverse = false }: LoadingProps) {
  return (
    <View
      style={[styles.container, fullScreen && styles.fullScreen]}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <ActivityIndicator color={inverse ? colors.onVideo : colors.primary} />
      {label === undefined ? null : (
        <AppText variant="caption" tone={inverse ? "inverse" : "muted"}>
          {label}
        </AppText>
      )}
    </View>
  );
}

/** Bloc de chargement (squelette) : forme grise qui pulse doucement. */
export function Skeleton({
  width = "100%",
  height = 14,
  round = false,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  round?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const opacity = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.55, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.skeleton,
        { width, height, borderRadius: round ? height / 2 : radius.sm, opacity },
        style,
      ]}
    />
  );
}

/** Carte squelette d'une liste (offres, candidatures) pendant le premier chargement. */
export function SkeletonCard() {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Skeleton width={44} height={44} />
        <View style={styles.col}>
          <Skeleton width="55%" height={12} />
          <Skeleton width="35%" height={10} />
        </View>
      </View>
      <Skeleton width="80%" height={16} />
      <Skeleton width="60%" height={12} />
      <View style={styles.row}>
        <Skeleton width={64} height={24} />
        <Skeleton width={84} height={24} />
        <Skeleton width={56} height={24} />
      </View>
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
  skeleton: {
    backgroundColor: colors.skeleton,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.ms,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
  },
  col: {
    flex: 1,
    gap: spacing.sm,
  },
});
