import { StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { colors } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";

export interface ProgressRingProps {
  /** Valeur entre 0 et 1. */
  value: number;
  size?: number;
  /** Libellé lu par les lecteurs d'écran (ex. « Profil complété à 80 % »). */
  label: string;
}

/** Anneau de progression avec pourcentage au centre. */
export function ProgressRing({ value, size = 64, label }: ProgressRingProps) {
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const clamped = Math.min(1, Math.max(0, value));
  return (
    <View
      style={{ width: size, height: size }}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
    >
      <Svg width={size} height={size} style={styles.rotate}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={colors.surfaceMuted}
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={colors.primary}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - clamped)}
        />
      </Svg>
      <View style={styles.center}>
        <AppText variant="label" style={styles.value}>
          {`${Math.round(clamped * 100)} %`}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rotate: {
    transform: [{ rotate: "-90deg" }],
  },
  center: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  value: {
    fontWeight: "800",
    fontSize: 14,
  },
});
