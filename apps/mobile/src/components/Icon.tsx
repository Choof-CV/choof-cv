import { I18nManager, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";
import { colors } from "../theme/tokens.ts";

/** Formes d'un pictogramme (grille 24 × 24) : tracé, cercle [cx, cy, r] ou rectangle [x, y, l, h, rayon]. */
type Shape =
  | { d: string }
  | { circle: readonly [number, number, number] }
  | { rect: readonly [number, number, number, number, number] };

/**
 * Pictogrammes au trait du design system (24 px, trait 1,75, extrémités arrondies), dessinés pour le projet
 * dans l'esprit de Lucide (aucune bibliothèque d'icônes ajoutée, D-053). Mêmes tracés que les maquettes UI-0.
 */
const ICONS = {
  search: [{ circle: [11, 11, 7] }, { d: "m20 20-3.5-3.5" }],
  sliders: [
    { d: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" },
    { circle: [15, 6, 2] },
    { circle: [9, 12, 2] },
    { circle: [17, 18, 2] },
  ],
  bookmark: [{ d: "M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4z" }],
  mapPin: [
    { d: "M12 21s-7-6.2-7-11.2a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" },
    { circle: [12, 9.8, 2.6] },
  ],
  briefcase: [
    { rect: [3, 7, 18, 13, 2] },
    { d: "M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7M3 12.5h18" },
  ],
  clock: [{ circle: [12, 12, 9] }, { d: "M12 7v5l3.2 2" }],
  calendar: [{ rect: [3, 5, 18, 16, 2] }, { d: "M8 3v4M16 3v4M3 10h18" }],
  play: [
    { d: "M8 5.6v12.8a1 1 0 0 0 1.53.85l10.2-6.4a1 1 0 0 0 0-1.7L9.53 4.75A1 1 0 0 0 8 5.6z" },
  ],
  pause: [{ rect: [6, 5, 4, 14, 1.2] }, { rect: [14, 5, 4, 14, 1.2] }],
  volume: [
    { d: "M11 5 6.5 9H3.5v6h3l4.5 4z" },
    { d: "M15.5 8.6a5 5 0 0 1 0 6.8M18.6 5.6a9 9 0 0 1 0 12.8" },
  ],
  volumeX: [{ d: "M11 5 6.5 9H3.5v6h3l4.5 4z" }, { d: "m22 9.5-5 5M17 9.5l5 5" }],
  user: [{ circle: [12, 8, 4] }, { d: "M4.5 20.5a7.5 7.5 0 0 1 15 0" }],
  send: [{ d: "m22 2-11 11" }, { d: "m22 2-7 20-4-9-9-4z" }],
  chevronLeft: [{ d: "m15 18-6-6 6-6" }],
  chevronRight: [{ d: "m9 18 6-6-6-6" }],
  chevronDown: [{ d: "m6 9 6 6 6-6" }],
  check: [{ d: "M20 6 9 17l-5-5" }],
  x: [{ d: "M18 6 6 18M6 6l12 12" }],
  globe: [
    { circle: [12, 12, 9] },
    {
      d: "M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
    },
  ],
  mail: [{ rect: [3, 5, 18, 14, 2] }, { d: "m3.5 6.5 8.5 6 8.5-6" }],
  phone: [
    {
      d: "M21.5 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 1.6 4.2 2 2 0 0 1 3.6 2h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L7.6 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7a2 2 0 0 1 1.7 2.05z",
    },
  ],
  lock: [{ rect: [5, 11, 14, 10, 2] }, { d: "M8 11V7.5a4 4 0 0 1 8 0V11" }],
  eye: [{ d: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" }, { circle: [12, 12, 3] }],
  eyeOff: [
    { d: "m3 3 18 18" },
    {
      d: "M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a16.6 16.6 0 0 1-2.5 3.4M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6",
    },
    { d: "M9.9 9.9a3 3 0 0 0 4.2 4.2" },
  ],
  building: [
    { rect: [4, 3, 16, 18, 2] },
    { d: "M9 21v-4h6v4M8.5 7h1M14.5 7h1M8.5 11h1M14.5 11h1" },
  ],
  fileText: [
    { d: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" },
    { d: "M14 3v5h5M9 13h6M9 17h6" },
  ],
  plus: [{ d: "M12 5v14M5 12h14" }],
  more: [{ circle: [5, 12, 1.7] }, { circle: [12, 12, 1.7] }, { circle: [19, 12, 1.7] }],
  pencil: [{ d: "M16.5 3.6a2.1 2.1 0 0 1 3 3L8 18.1l-4 1 1-4z" }],
  video: [{ rect: [2.5, 6, 13.5, 12, 2] }, { d: "m16 10.2 5.5-3.2v10l-5.5-3.2z" }],
  videoOff: [
    { d: "M16 16v1a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1.5" },
    { d: "M9.5 6H14a2 2 0 0 1 2 2v3.3l5.5-3.3v10" },
    { d: "m2 2 20 20" },
  ],
  mic: [{ rect: [9, 2.5, 6, 11.5, 3] }, { d: "M5 11a7 7 0 0 0 14 0M12 18v3.5" }],
  micOff: [
    { d: "M15 9.3V5.5a3 3 0 0 0-5.7-1.3M9 9v2a3 3 0 0 0 5 2.2" },
    { d: "M19 11a7 7 0 0 1-1.2 3.9M5 11a7 7 0 0 0 11.4 5.4M12 18v3.5" },
    { d: "m2 2 20 20" },
  ],
  phoneOff: [
    {
      d: "M10.7 13.3a16 16 0 0 0 3.3 2.3l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7a2 2 0 0 1 1.7 2.05v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3.6 7.7 19.8 19.8 0 0 1 1.6 4.2 2 2 0 0 1 3.6 2h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L7.6 9.9",
    },
    { d: "m22 2-20 20" },
  ],
  camera: [
    {
      d: "M4 7.5h3l1.8-2.5h6.4L17 7.5h3a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z",
    },
    { circle: [12, 13.3, 3.6] },
  ],
  grad: [
    { d: "M2 9.5 12 4.5l10 5-10 5z" },
    { d: "M6 11.5v4.5c0 1.6 2.7 3 6 3s6-1.4 6-3v-4.5M22 9.5v5.5" },
  ],
  languages: [
    { d: "M4 5.5h9M8.5 3.5v2M6 5.5c.6 3.2 2.7 5.7 6 7.3M11 5.5c-.7 3.4-3.2 6.3-7 7.8" },
    { d: "m13 21 4-9 4 9M14.4 18h5.2" },
  ],
  tag: [{ d: "M3 12.2V4.5A1.5 1.5 0 0 1 4.5 3h7.7l8.8 8.8-9.2 9.2z" }, { circle: [8, 8, 1.6] }],
  gear: [
    {
      d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z",
    },
    { circle: [12, 12, 3] },
  ],
  refresh: [
    { d: "M20.5 12a8.5 8.5 0 0 1-14.6 5.9L3.5 15.5M3.5 12A8.5 8.5 0 0 1 18.1 6.1l2.4 2.4" },
    { d: "M20.5 3.5v5h-5M3.5 20.5v-5h5" },
  ],
  archive: [{ rect: [3, 4, 18, 5, 1] }, { d: "M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" }],
  trash: [
    {
      d: "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7",
    },
  ],
  alert: [{ circle: [12, 12, 9] }, { d: "M12 7.5v5.5M12 16.4v.1" }],
  info: [{ circle: [12, 12, 9] }, { d: "M12 11v5.5M12 7.6v.1" }],
  wifiOff: [
    { d: "m2 2 20 20" },
    {
      d: "M8.5 16.4a5 5 0 0 1 7 0M5 12.8a10 10 0 0 1 3.9-2.4M19 12.8a10 10 0 0 0-2.2-1.6M1.8 8.7a15 15 0 0 1 4.3-2.6M22.2 8.7A15 15 0 0 0 11 5.1M12 20h.01",
    },
  ],
  message: [{ d: "M21 14.5a2 2 0 0 1-2 2H8l-5 4.5V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" }],
  bell: [
    { d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" },
    { d: "M10.3 21a1.94 1.94 0 0 0 3.4 0" },
  ],
  paperclip: [
    {
      d: "m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48",
    },
  ],
  flag: [{ d: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" }, { d: "M4 22v-7" }],
  ban: [{ d: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z" }, { d: "m4.9 4.9 14.2 14.2" }],
  arrowRight: [{ d: "M5 12h14M13 6l6 6-6 6" }],
  inbox: [
    { d: "M21.5 12.5h-5.5l-2 3h-4l-2-3H2.5" },
    { d: "M5.6 5h12.8l3.1 7.5V18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-5.5z" },
  ],
  playSquare: [
    { rect: [3, 3, 18, 18, 5] },
    { d: "M10 8.6v6.8a.6.6 0 0 0 .9.5l5.4-3.4a.6.6 0 0 0 0-1l-5.4-3.4a.6.6 0 0 0-.9.5z" },
  ],
  download: [{ d: "M12 4v11M7 10.5l5 5 5-5M4.5 20h15" }],
  note: [
    { d: "M4 4.5A1.5 1.5 0 0 1 5.5 3h13A1.5 1.5 0 0 1 20 4.5V15l-6 6H5.5A1.5 1.5 0 0 1 4 19.5z" },
    { d: "M14 21v-4.5a1.5 1.5 0 0 1 1.5-1.5H20M8 8h8M8 12h5" },
  ],
  image: [{ rect: [3, 4, 18, 16, 2] }, { circle: [9, 10, 2] }, { d: "m21 16-5-5-9 9" }],
  logOut: [{ d: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" }],
  // Speed Meeting (icône choisie par Choof CV le 16/10/2026) : deux personnes face à face, bulle de discussion au
  // centre et deux flèches qui tournent (les entretiens s'enchaînent). Têtes pleines : anneau + point central.
  speedMeeting: [
    { d: "M6 6.5A8 8 0 0 1 18 6.5M17.94 4.1 18 6.5l-2.37-.36" },
    { d: "M15.5 17.5A6 6 0 0 1 8.5 17.5M9.09 19.83 8.5 17.5l2.39-.18" },
    {
      d: "M9.1 8h5.8a1.6 1.6 0 0 1 1.6 1.6v1.8a1.6 1.6 0 0 1-1.6 1.6h-4.1l-1.7 1.4V13a1.6 1.6 0 0 1-1.6-1.6V9.6A1.6 1.6 0 0 1 9.1 8z",
    },
    { d: "M10 10.5h.01M12 10.5h.01M14 10.5h.01" },
    { circle: [4, 13, 1.6] },
    { circle: [20, 13, 1.6] },
    { d: "M4 13h.01M20 13h.01" },
    { d: "M.9 21a3.1 3.1 0 0 1 6.2 0M16.9 21a3.1 3.1 0 0 1 6.2 0" },
  ],
} as const satisfies Record<string, readonly Shape[]>;

export type IconName = keyof typeof ICONS;

/** Pictogrammes pleins (sans trait). */
const SOLID: ReadonlySet<IconName> = new Set<IconName>(["play", "pause", "more"]);

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Remplit la forme (ex. favori enregistré). */
  filled?: boolean;
  /** Retourne le pictogramme en arabe (flèches, chevrons). */
  flipRtl?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Pictogramme décoratif : le libellé accessible est porté par le bouton ou le texte voisin. */
export function Icon({
  name,
  size = 20,
  color = colors.text,
  strokeWidth = 1.75,
  filled = false,
  flipRtl = false,
  style,
}: IconProps) {
  const solid = SOLID.has(name);
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={[flipRtl && I18nManager.isRTL ? { transform: [{ scaleX: -1 }] } : null, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <G
        fill={solid || filled ? color : "none"}
        stroke={solid ? "none" : color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {(ICONS[name] as readonly Shape[]).map((shape, index) => {
          if ("d" in shape) return <Path key={index} d={shape.d} />;
          if ("circle" in shape) {
            const [cx, cy, r] = shape.circle;
            return <Circle key={index} cx={cx} cy={cy} r={r} />;
          }
          const [x, y, width, height, rx] = shape.rect;
          return <Rect key={index} x={x} y={y} width={width} height={height} rx={rx} />;
        })}
      </G>
    </Svg>
  );
}
