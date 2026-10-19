import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { haptic } from "../services/haptics.ts";
import { useAccent } from "./Accent.tsx";
import { colors, radius } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export interface IconButtonProps {
  icon: IconName;
  /** Libellé lu par les lecteurs d'écran (obligatoire : le bouton n'a pas de texte visible). */
  label: string;
  onPress: () => void;
  /**
   * plain : sans fond ; tinted : fond clair bordé ; glass : sur vidéo ; solid : tuile pleine (entrée Speed Meeting) ;
   * light : rond blanc, action principale sur la vidéo (un fond noir se fondrait dans l'image sombre).
   */
  variant?: "plain" | "tinted" | "glass" | "solid" | "light";
  size?: 48 | 44 | 36;
  /** Taille du pictogramme (par défaut 28 pour un bouton de 48, 22 pour 44, 18 pour 36). */
  iconSize?: number;
  /** Actif (ex. favori enregistré, filtre « enregistrées » affiché). */
  active?: boolean;
  /** Pastille de nombre (ex. offres enregistrées, filtres actifs). */
  count?: number;
  /** Retourne le pictogramme en arabe (chevrons, flèches). */
  flipRtl?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Bouton à pictogramme (zone tactile d'au moins 44 points, état actif et appuyé visibles). */
export function IconButton({
  icon,
  label,
  onPress,
  variant = "plain",
  size = 44,
  iconSize,
  active = false,
  count,
  flipRtl = false,
  disabled = false,
  style,
}: IconButtonProps) {
  const accent = useAccent();
  // Sur la vidéo (glass, light) et sur le rouge : couleurs fixes ; ailleurs, celles du mode clair ou sombre.
  const color =
    variant === "solid"
      ? accent === "speedMeeting"
        ? colors.onVideo
        : colors.onPrimary
      : variant === "light"
        ? colors.videoInk
        : accent === "speedMeeting"
          ? colors.speedMeeting
          : variant === "glass"
            ? colors.onVideo
            : active
              ? colors.primary
              : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      hitSlop={size === 36 ? 4 : 0}
      onPress={() => {
        // Enregistrer (favori) : léger retour tactile, comme sur les grandes applications vidéo.
        if (icon === "bookmark") haptic("tap");
        onPress();
      }}
      style={({ pressed }) => [
        styles.base,
        { width: size, height: size },
        variant === "tinted" && styles.tinted,
        variant === "tinted" && active && styles.tintedActive,
        variant === "glass" && styles.glass,
        variant === "light" && { backgroundColor: colors.onVideo },
        variant === "solid" && [
          styles.solid,
          {
            backgroundColor:
              accent === "speedMeeting"
                ? active
                  ? colors.speedMeetingPressed
                  : colors.speedMeeting
                : colors.primary,
          },
        ],
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Icon
        name={icon}
        size={iconSize ?? (size === 48 ? 28 : size === 36 ? 18 : 22)}
        color={color}
        filled={active && icon === "bookmark"}
        flipRtl={flipRtl}
      />
      {count === undefined || count === 0 ? null : (
        <View style={[styles.count, variant === "glass" && styles.countGlass]}>
          <AppText
            variant="caption"
            style={[styles.countText, variant === "glass" && styles.countTextGlass]}
          >
            {count}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  tinted: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tintedActive: {
    backgroundColor: colors.primaryTint,
    borderColor: colors.primary,
  },
  // Tuile arrondie (carré aux coins doux) : se distingue des boutons ronds voisins.
  solid: {
    borderRadius: radius.md,
  },
  glass: {
    backgroundColor: "rgba(11, 13, 20, 0.36)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  pressed: {
    opacity: 0.7,
    transform: [{ scale: 0.94 }],
  },
  disabled: {
    opacity: 0.4,
  },
  count: {
    position: "absolute",
    top: 0,
    end: -2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  countGlass: {
    backgroundColor: colors.accent,
    borderWidth: 0,
  },
  countText: {
    color: colors.onPrimary,
    fontSize: 11,
    lineHeight: 13,
    fontWeight: "700",
  },
  countTextGlass: {
    color: colors.onAccent,
  },
});
