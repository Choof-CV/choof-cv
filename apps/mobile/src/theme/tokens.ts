// Jetons de design CHOOF CV (refonte UI-1, d'après les maquettes UI-0 validées le 02/10/2026).
// Proposition de design : palette et typographie non validées officiellement par Choof CV ; wordmark provisoire.
// Espacements et alignements en propriétés logiques (start/end) uniquement, pour le RTL.

export const colors = {
  primary: "#2A3FD1",
  primaryDark: "#1E2C9A",
  primaryTint: "#EEF0FC",
  primaryTintStrong: "#DFE3FA",
  accent: "#E8A33D",
  accentTint: "#FDF3E3",
  /** Texte sur fond accent ou accent clair (jamais de blanc sur l'accent : contraste insuffisant). */
  accentInk: "#7A4A07",
  onAccent: "#2B1A02",
  background: "#F6F5F2",
  surface: "#FFFFFF",
  surfaceMuted: "#EFEDE8",
  text: "#111827",
  textSecondary: "#4B5563",
  textTertiary: "#6B7280",
  border: "#E2DFD8",
  borderStrong: "#CFCAC0",
  success: "#157F3D",
  successTint: "#E6F3EB",
  warning: "#B45309",
  warningTint: "#FCEFE1",
  error: "#B42318",
  errorTint: "#FDECEB",
  info: "#0E7490",
  infoTint: "#E2F2F6",
  /** Fond des surfaces vidéo et voile posé sur la vidéo. */
  video: "#0B0D14",
  overlay: "rgba(11, 13, 20, 0.6)",
  glass: "rgba(255, 255, 255, 0.16)",
  glassBorder: "rgba(255, 255, 255, 0.22)",
  onPrimary: "#FFFFFF",
  disabled: "#C9CEF2",
  // Alias des écrans antérieurs à la refonte.
  textMuted: "#4B5563",
  primaryPressed: "#1E2C9A",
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
  md: 12,
  lg: 20,
  pill: 999,
} as const;

/** Polices système (SF Pro sur iOS, Roboto sur Android ; arabe : SF Arabic, Noto Sans Arabic). */
export const typography = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: "800", letterSpacing: -0.6 },
  h1: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4 },
  h2: { fontSize: 21, lineHeight: 28, fontWeight: "700", letterSpacing: -0.2 },
  h3: { fontSize: 18, lineHeight: 24, fontWeight: "700" },
  body: { fontSize: 16, lineHeight: 24, fontWeight: "400" },
  bodySmall: { fontSize: 14, lineHeight: 20, fontWeight: "400" },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "400" },
  label: { fontSize: 14, lineHeight: 18, fontWeight: "600" },
  button: { fontSize: 16, lineHeight: 20, fontWeight: "600" },
  // Alias des écrans antérieurs à la refonte.
  title: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4 },
  subtitle: { fontSize: 18, lineHeight: 24, fontWeight: "700" },
} as const;

export type TypographyVariant = keyof typeof typography;

/** Ombre unique, réservée aux éléments flottants (feuilles, messages éphémères). */
export const shadow = {
  float: {
    shadowColor: "#111827",
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
} as const;
