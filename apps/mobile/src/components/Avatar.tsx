import type { ReactNode } from "react";
import { Image, StyleSheet, View, type ImageSourcePropType } from "react-native";
import { colors, radius } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";

/** Couleurs des avatars et monogrammes sans photo ni logo (choix stable d'après le nom). */
// Noir et gris foncés : initiales blanches toujours lisibles (direction noir et blanc).
const PALETTE = ["#0A0A0A", "#262626", "#3A3A3A", "#1A1A1A", "#4A4A4A"] as const;

/** Initiales (2 lettres au plus) d'un nom de personne ou d'entreprise. */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const letters =
    words.length === 1
      ? (words[0] ?? "").slice(0, 2)
      : words
          .slice(0, 2)
          .map((word) => word[0])
          .join("");
  return letters.toUpperCase();
}

/** Couleur stable dérivée d'un texte (même entreprise, même couleur). */
export function colorFor(seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length] ?? colors.primary;
}

export interface AvatarProps {
  name: string;
  size?: number;
  /** Photo de profil (source privée lue avec la session). */
  source?: ImageSourcePropType;
  /** Élément posé en bas à droite (ex. bouton « ajouter une photo »). */
  badge?: ReactNode;
}

/** Avatar rond : photo, sinon initiales sur fond coloré. */
export function Avatar({ name, size = 56, source, badge }: AvatarProps) {
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {source === undefined ? (
        <View
          style={[
            styles.round,
            { width: size, height: size, borderRadius: size / 2, backgroundColor: colorFor(name) },
          ]}
        >
          <AppText style={[styles.initials, { fontSize: Math.round(size * 0.36) }]}>
            {initialsOf(name)}
          </AppText>
        </View>
      ) : (
        <Image source={source} style={{ width: size, height: size, borderRadius: size / 2 }} />
      )}
      {badge === undefined ? null : <View style={styles.badge}>{badge}</View>}
    </View>
  );
}

export interface MonogramProps {
  name: string;
  size?: number;
  /** Logo de l'entreprise (source privée lue avec la session). */
  source?: ImageSourcePropType;
}

/** Logo d'entreprise, sinon monogramme (initiales) sur carré arrondi coloré. */
export function Monogram({ name, size = 44, source }: MonogramProps) {
  const corner = size >= 60 ? radius.lg : size >= 40 ? radius.md : radius.sm;
  if (source !== undefined) {
    return (
      <Image
        source={source}
        style={[styles.logo, { width: size, height: size, borderRadius: corner }]}
      />
    );
  }
  return (
    <View
      style={[
        styles.round,
        { width: size, height: size, borderRadius: corner, backgroundColor: colorFor(name) },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <AppText style={[styles.initials, { fontSize: Math.round(size * 0.33) }]}>
        {initialsOf(name)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  round: {
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    // Initiales blanches sur les gris foncés de la palette (dans les deux modes).
    color: colors.onVideo,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  badge: {
    position: "absolute",
    bottom: -2,
    end: -2,
  },
  logo: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
