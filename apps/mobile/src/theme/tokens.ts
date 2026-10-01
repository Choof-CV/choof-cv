// Jetons de design du socle : sobres et professionnels, sans maquette validée à reproduire.
// Espacements et alignements en propriétés logiques (start/end) uniquement, pour le RTL.

export const colors = {
  background: "#F6F7F9",
  surface: "#FFFFFF",
  border: "#D9DDE3",
  text: "#111827",
  textMuted: "#5B6472",
  primary: "#1F4E79",
  primaryPressed: "#173B5C",
  onPrimary: "#FFFFFF",
  danger: "#B42318",
  dangerSurface: "#FEF3F2",
  success: "#067647",
  disabled: "#A8B0BB",
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
} as const;

export const typography = {
  title: { fontSize: 28, fontWeight: "700" },
  subtitle: { fontSize: 18, fontWeight: "600" },
  body: { fontSize: 16, fontWeight: "400" },
  label: { fontSize: 14, fontWeight: "600" },
  caption: { fontSize: 13, fontWeight: "400" },
} as const;

export type TypographyVariant = keyof typeof typography;
