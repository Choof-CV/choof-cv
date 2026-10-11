// Jetons de design CHOOF CV : direction « noir et blanc » (maquette du 11/10/2026, choisie par Omar).
// Proposition de design : palette et typographie non validées officiellement par Choof CV ; wordmark provisoire.
// Espacements et alignements en propriétés logiques (start/end) uniquement, pour le RTL.

export const colors = {
  primary: "#0A0A0A",
  /** Appui sur une action noire, et texte sur les teintes claires. */
  primaryDark: "#262626",
  primaryTint: "#F2F2F2",
  primaryTintStrong: "#E6E6E6",
  accent: "#0A0A0A",
  accentTint: "#F2F2F2",
  accentInk: "#0A0A0A",
  onAccent: "#FFFFFF",
  background: "#FFFFFF",
  surface: "#FFFFFF",
  surfaceMuted: "#F2F2F2",
  text: "#0A0A0A",
  /** 6,7:1 sur blanc. */
  textSecondary: "#5C5C5C",
  /** 4,7:1 sur blanc. */
  textTertiary: "#737373",
  border: "#E6E6E6",
  borderStrong: "#D4D4D4",
  // États : lus par la forme (plein, contour, icône) plutôt que par la couleur. Seules les erreurs gardent un
  // rouge sombre, pour qu'un problème ne passe jamais inaperçu.
  success: "#0A0A0A",
  successTint: "#F2F2F2",
  warning: "#0A0A0A",
  warningTint: "#F2F2F2",
  error: "#B42318",
  errorTint: "#FDECEB",
  info: "#0A0A0A",
  infoTint: "#F2F2F2",
  /** Fond des surfaces vidéo et voile posé sur la vidéo. */
  video: "#0A0A0A",
  overlay: "rgba(0, 0, 0, 0.6)",
  glass: "rgba(255, 255, 255, 0.14)",
  glassBorder: "rgba(255, 255, 255, 0.22)",
  onPrimary: "#FFFFFF",
  disabled: "#D4D4D4",
  // Alias des écrans antérieurs à la refonte.
  textMuted: "#5C5C5C",
  primaryPressed: "#262626",
  danger: "#B42318",
  dangerSurface: "#FDECEB",
} as const;

/** Échelle 4 / 8 / 12 / 16 / 20 / 24 / 32 / 40. */
export const spacing = {
  xs: 4,
  sm: 8,
  ms: 12,
  md: 16,
  ml: 20,
  lg: 24,
  xl: 32,
  xxl: 40,
} as const;

export const radius = {
  sm: 8,
  md: 14,
  lg: 22,
  pill: 999,
} as const;

/** Polices système (SF Pro sur iOS, Roboto sur Android ; arabe : SF Arabic, Noto Sans Arabic). */
export const typography = {
  display: { fontSize: 36, lineHeight: 38, fontWeight: "900", letterSpacing: -1.2 },
  h1: { fontSize: 30, lineHeight: 34, fontWeight: "800", letterSpacing: -0.9 },
  h2: { fontSize: 21, lineHeight: 28, fontWeight: "700", letterSpacing: -0.2 },
  h3: { fontSize: 18, lineHeight: 24, fontWeight: "700" },
  body: { fontSize: 16, lineHeight: 24, fontWeight: "400" },
  bodySmall: { fontSize: 14, lineHeight: 20, fontWeight: "400" },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "400" },
  label: { fontSize: 14, lineHeight: 18, fontWeight: "600" },
  button: { fontSize: 16, lineHeight: 20, fontWeight: "600" },
  // Alias des écrans antérieurs à la refonte.
  title: { fontSize: 30, lineHeight: 34, fontWeight: "800", letterSpacing: -0.9 },
  subtitle: { fontSize: 18, lineHeight: 24, fontWeight: "700" },
} as const;

export type TypographyVariant = keyof typeof typography;

/** Ombre unique, réservée aux éléments flottants (feuilles, messages éphémères). */
export const shadow = {
  float: {
    shadowColor: "#000000",
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
} as const;
