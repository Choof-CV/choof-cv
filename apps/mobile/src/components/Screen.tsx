import type { ReactNode, RefObject } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets, type Edge } from "react-native-safe-area-context";
import { colors, spacing } from "../theme/tokens.ts";

export interface ScreenProps {
  children: ReactNode;
  /** Bords protégés : sous un en-tête de navigation, le haut est déjà géré par celui-ci. */
  edges?: readonly Edge[];
  /** Barre d'action fixée en bas (action principale toujours visible), au-dessus du clavier. */
  footer?: ReactNode;
  /** Contenu collé aux bords (en-tête à grand titre, listes pleine largeur). */
  flush?: boolean;
  scrollRef?: RefObject<ScrollViewInstance | null>;
}

/** Conteneur d'écran : zone sûre, fond, marges, défilement vertical et clavier. */
export function Screen({
  children,
  edges = ["bottom", "left", "right"],
  footer,
  flush = false,
  scrollRef,
}: ScreenProps) {
  const safeEdges = footer === undefined ? edges : edges.filter((edge) => edge !== "bottom");
  return (
    <SafeAreaView style={styles.safeArea} edges={safeEdges}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        // Sous un en-tête de navigation (haut non protégé ici), le clavier est décalé de sa hauteur.
        keyboardVerticalOffset={Platform.OS === "ios" && !edges.includes("top") ? 100 : 0}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.content, flush && styles.flush]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          {children}
        </ScrollView>
        {footer === undefined ? null : <FooterBar>{footer}</FooterBar>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Barre d'action fixe en bas d'écran (fond clair, filet supérieur, zone sûre). */
export function FooterBar({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.ms) }]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.ml,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  flush: {
    paddingHorizontal: 0,
    paddingTop: 0,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.ml,
    paddingTop: spacing.ms,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
  },
});
