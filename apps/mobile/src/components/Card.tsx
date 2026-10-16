import { useState, type ReactNode } from "react";
import {
  LayoutAnimation,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { colors, radius, shadow, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export interface CardProps {
  title?: string;
  /** Élément aligné à droite du titre (ex. badge de statut, action « Modifier »). */
  titleAside?: ReactNode;
  children: ReactNode;
  /** Marges intérieures (désactivées pour un contenu pleine largeur : liste, grille). */
  padded?: boolean;
  /** Pictogramme devant le titre (sections du profil). */
  icon?: IconName;
  /** Section repliable : l'en-tête ouvre et ferme le contenu. */
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** Nombre d'éléments affiché après le titre (section repliable). */
  count?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Carte du design system : bordure fine et ombre très douce, coins arrondis, marges généreuses ; peut se replier
 * (sections du profil).
 */
export function Card({
  title,
  titleAside,
  children,
  padded = true,
  icon,
  collapsible = false,
  defaultOpen = false,
  count,
  style,
}: CardProps) {
  const [open, setOpen] = useState(defaultOpen);

  if (collapsible && title !== undefined) {
    return (
      <View style={[styles.card, style]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={count === undefined ? title : `${title} (${count})`}
          onPress={() => {
            // Ouverture et fermeture fluides plutôt qu'un saut brusque du contenu.
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setOpen(!open);
          }}
          style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
        >
          {icon === undefined ? null : (
            <View style={styles.iconBox}>
              <Icon name={icon} size={20} color={colors.text} />
            </View>
          )}
          <View style={styles.toggleTitle}>
            <AppText variant="label" style={styles.toggleText} accessibilityRole="header">
              {title}
            </AppText>
            {count === undefined ? null : (
              <AppText variant="bodySmall" tone="muted">
                {count}
              </AppText>
            )}
          </View>
          {titleAside}
          <Icon
            name="chevronDown"
            size={20}
            color={colors.textTertiary}
            style={open ? styles.chevronOpen : undefined}
          />
        </Pressable>
        {open ? <View style={styles.body}>{children}</View> : null}
      </View>
    );
  }

  return (
    <View style={[styles.card, padded ? styles.padded : styles.clip, style]}>
      {title === undefined ? null : (
        <View style={[styles.header, !padded && styles.headerPadded]}>
          {icon === undefined ? null : (
            <View style={styles.iconBox}>
              <Icon name={icon} size={20} color={colors.text} />
            </View>
          )}
          <AppText variant="h3" accessibilityRole="header" style={styles.title}>
            {title}
          </AppText>
          {titleAside}
        </View>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    gap: spacing.ms,
    ...shadow.soft,
  },
  padded: {
    padding: spacing.ml,
  },
  // Contenu pleine largeur (liste, grille, image) : coupé aux coins arrondis (l'ombre douce disparaît alors sur iOS).
  clip: {
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  headerPadded: {
    paddingHorizontal: spacing.ml,
    paddingTop: spacing.ml,
  },
  title: {
    flex: 1,
  },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    paddingHorizontal: spacing.ml,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
  },
  pressed: {
    backgroundColor: colors.surfaceMuted,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  toggleTitle: {
    flex: 1,
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  toggleText: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "700",
  },
  chevronOpen: {
    transform: [{ rotate: "180deg" }],
  },
  body: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ml,
    gap: spacing.ms,
  },
});
