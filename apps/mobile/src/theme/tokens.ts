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
  /** Champs remplis, zones secondaires : gris très clair, lisible sans bordure. */
  surfaceMuted: "#F4F4F4",
  text: "#0A0A0A",
  /** 6,7:1 sur blanc. */
  textSecondary: "#5C5C5C",
  /** 4,7:1 sur blanc. */
  textTertiary: "#737373",
  border: "#EBEBEB",
  borderStrong: "#D6D6D6",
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
  /** Point « en direct » (signal coloré compris partout comme « en cours »). */
  live: "#E5484D",
  /**
   * Accent des Speed Meetings (choix d'Omar du 17/10/2026) : SEULE couleur de l'interface hors erreurs, réservée à
   * ce qui concerne les Speed Meetings (boutons, pastilles, entrée du fil). 4,8:1 avec du texte blanc.
   */
  speedMeeting: "#D92D20",
  speedMeetingPressed: "#B42318",
  speedMeetingTint: "#FDECEA",
  /** Fond des surfaces vidéo et voile posé sur la vidéo. */
  video: "#0A0A0A",
  overlay: "rgba(0, 0, 0, 0.6)",
  glass: "rgba(255, 255, 255, 0.14)",
  glassBorder: "rgba(255, 255, 255, 0.22)",
  onPrimary: "#FFFFFF",
  disabled: "#D4D4D4",
  /** Action désactivée : fond gris et texte gris (jamais de blanc sur gris clair, illisible). */
  disabledSurface: "#EDEDED",
  disabledText: "#A3A3A3",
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
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

/** Échelle typographique ; familles appliquées par `withFont` (theme/fonts.ts : Archivo, IBM Plex Sans, arabe). */
export const typography = {
  // Titres en Archivo : graisses 800 et 700 (le 900 « Black » alourdissait la maquette), interlettrage resserré
  // proportionnel à la taille. Texte en IBM Plex Sans : interlignage aéré pour la lecture sur téléphone.
  display: { fontSize: 34, lineHeight: 40, fontWeight: "800", letterSpacing: -0.8 },
  h1: { fontSize: 28, lineHeight: 34, fontWeight: "800", letterSpacing: -0.6 },
  h2: { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3 },
  h3: { fontSize: 17, lineHeight: 24, fontWeight: "600", letterSpacing: -0.1 },
  body: { fontSize: 16, lineHeight: 24, fontWeight: "400" },
  bodySmall: { fontSize: 14, lineHeight: 21, fontWeight: "400" },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600", letterSpacing: 0.1 },
  button: { fontSize: 16, lineHeight: 20, fontWeight: "600", letterSpacing: 0.2 },
  // Alias des écrans antérieurs à la refonte.
  title: { fontSize: 28, lineHeight: 34, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 17, lineHeight: 24, fontWeight: "600", letterSpacing: -0.1 },
} as const;

export type TypographyVariant = keyof typeof typography;

/** Ombres : `float` pour les éléments flottants (feuilles, messages éphémères), `soft` pour les cartes. */
export const shadow = {
  soft: {
    shadowColor: "#000000",
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  float: {
    shadowColor: "#000000",
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
} as const;
