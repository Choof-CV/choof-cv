// Polices de la maquette noir et blanc (D-062, licence OFL-1.1) : Archivo pour les titres, IBM Plex Sans pour le
// texte, IBM Plex Sans Arabic pour l'arabe (Archivo n'a pas de glyphes arabes). Chaque graisse est un fichier :
// la graisse demandée choisit le fichier, et `fontWeight` est retiré pour éviter un gras synthétique.
import type { TextStyle } from "react-native";
import type { FontFamily } from "./fontAssets.ts";
import type { TypographyVariant } from "./tokens.ts";

/** Variantes composées en Archivo (titres). */
const DISPLAY_VARIANTS: ReadonlySet<TypographyVariant> = new Set(["display", "h1", "h2", "title"]);

type Weight = 400 | 500 | 600 | 700 | 800 | 900;

const DISPLAY: Record<Weight, FontFamily> = {
  400: "Archivo_600SemiBold",
  500: "Archivo_600SemiBold",
  600: "Archivo_600SemiBold",
  700: "Archivo_700Bold",
  800: "Archivo_800ExtraBold",
  900: "Archivo_900Black",
};

const TEXT: Record<Weight, FontFamily> = {
  400: "IBMPlexSans_400Regular",
  500: "IBMPlexSans_500Medium",
  600: "IBMPlexSans_600SemiBold",
  700: "IBMPlexSans_700Bold",
  800: "IBMPlexSans_700Bold",
  900: "IBMPlexSans_700Bold",
};

const ARABIC: Record<Weight, FontFamily> = {
  400: "IBMPlexSansArabic_400Regular",
  500: "IBMPlexSansArabic_500Medium",
  600: "IBMPlexSansArabic_600SemiBold",
  700: "IBMPlexSansArabic_700Bold",
  800: "IBMPlexSansArabic_700Bold",
  900: "IBMPlexSansArabic_700Bold",
};

let available = false;

/** Appelé au démarrage : sans polices chargées (échec de chargement), les polices système restent utilisées. */
export function setFontsAvailable(value: boolean): void {
  available = value;
}

/** Graisse numérique d'une valeur `fontWeight` (« bold » = 700, absente ou « normal » = 400). */
export function weightOf(fontWeight: TextStyle["fontWeight"]): Weight {
  const n = fontWeight === "bold" ? 700 : Number(fontWeight);
  if (!Number.isFinite(n) || n < 450) return 400;
  if (n < 550) return 500;
  if (n < 650) return 600;
  if (n < 750) return 700;
  return n < 850 ? 800 : 900;
}

/** Famille à utiliser pour une variante et une graisse ; l'arabe a sa propre famille pour toutes les variantes. */
export function fontFamilyFor(
  variant: TypographyVariant,
  fontWeight: TextStyle["fontWeight"],
  arabic: boolean,
): FontFamily {
  const table = arabic ? ARABIC : DISPLAY_VARIANTS.has(variant) ? DISPLAY : TEXT;
  return table[weightOf(fontWeight)];
}

/**
 * Applique la police au style aplati d'un texte : `fontFamily` d'après la variante et la graisse, `fontWeight`
 * retiré. Un `fontFamily` déjà fixé par l'écran est respecté. Sans polices chargées, le style est inchangé.
 */
export function withFont(style: TextStyle, variant: TypographyVariant, arabic: boolean): TextStyle {
  if (!available || style.fontFamily !== undefined) return style;
  const { fontWeight, ...rest } = style;
  return { ...rest, fontFamily: fontFamilyFor(variant, fontWeight, arabic) };
}
