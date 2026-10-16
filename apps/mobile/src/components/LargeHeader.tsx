import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Logo } from "./Logo.tsx";

export interface LargeHeaderProps {
  title: string;
  /** Ligne au-dessus du titre (ex. « Bonjour Salma »). */
  eyebrow?: string;
  /** Actions à droite (boutons à pictogramme). */
  right?: ReactNode;
  /** Actions sur leur propre ligne, au-dessus du titre (beaucoup de boutons : le titre garde toute la largeur). */
  actionsAbove?: boolean;
  /** Laisse la place de la barre d'état (en-tête en haut d'un onglet sans barre de navigation). */
  safeTop?: boolean;
  /** Placé dans un `Screen` (marges intérieures) : l'en-tête s'étend jusqu'aux bords. */
  bleed?: boolean;
}

/** En-tête à grand titre d'un onglet : défile avec le contenu. */
export function LargeHeader({
  title,
  eyebrow,
  right,
  actionsAbove = false,
  safeTop = true,
  bleed = false,
}: LargeHeaderProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.header,
        actionsAbove && styles.headerStacked,
        { paddingTop: (safeTop ? insets.top : 0) + spacing.ms },
        bleed && styles.bleed,
      ]}
    >
      {actionsAbove && right !== undefined ? (
        <View style={[styles.right, styles.rightAbove]}>{right}</View>
      ) : null}
      <View style={actionsAbove ? null : styles.titles}>
        {eyebrow === undefined ? null : (
          <AppText variant="bodySmall" tone="muted" style={styles.eyebrow}>
            {eyebrow}
          </AppText>
        )}
        <AppText
          variant="display"
          accessibilityRole="header"
          numberOfLines={1}
          // Titre long (ex. arabe, nom d'entreprise) : réduit légèrement plutôt que tronqué.
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          {title}
        </AppText>
      </View>
      {right === undefined || actionsAbove ? null : <View style={styles.right}>{right}</View>}
    </View>
  );
}

/** Logo de Choof CV suivi du nom « CHOOF CV ». */
export function Wordmark({ size = 22, inverse = false }: { size?: number; inverse?: boolean }) {
  return (
    <View style={styles.brand}>
      <Logo size={Math.round(size * 1.6)} />
      <AppText
        accessibilityRole="header"
        style={[
          styles.wordmark,
          {
            fontSize: size,
            lineHeight: Math.round(size * 1.15),
            color: inverse ? colors.onPrimary : colors.text,
          },
        ]}
      >
        CHOOF
        <AppText
          style={[
            styles.wordmark,
            { fontSize: size, color: inverse ? colors.onPrimary : colors.primary },
          ]}
        >
          {" "}
          CV
        </AppText>
      </AppText>
    </View>
  );
}

/** Lien textuel (« Se connecter », « Lire la suite »). */
export function TextLink({
  label,
  onPress,
  inverse = false,
}: {
  label: string;
  onPress: () => void;
  inverse?: boolean;
}) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={spacing.sm}>
      {({ pressed }) => (
        <AppText
          variant="label"
          tone={inverse ? "inverse" : "primary"}
          style={[styles.link, pressed && styles.linkPressed]}
        >
          {label}
        </AppText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.ms,
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.md,
  },
  headerStacked: {
    flexDirection: "column",
    alignItems: "stretch",
  },
  bleed: {
    marginHorizontal: -spacing.ml,
    marginTop: -spacing.md,
    marginBottom: -spacing.sm,
  },
  titles: {
    flex: 1,
  },
  eyebrow: {
    fontWeight: "500",
    marginBottom: 2,
  },
  right: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    paddingBottom: 2,
  },
  rightAbove: {
    justifyContent: "flex-end",
    paddingBottom: 0,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  wordmark: {
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  // En noir et blanc, un lien se distingue du texte par son soulignement (pas par une couleur).
  link: {
    fontSize: 15,
    textDecorationLine: "underline",
  },
  linkPressed: {
    opacity: 0.6,
  },
});
