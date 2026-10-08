import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Svg, {
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

/**
 * Illustration de CV vidéo (silhouette sans visage dans un décor), utilisée par l'accueil uniquement :
 * c'est une image décorative, jamais un candidat. Mêmes formes que les maquettes UI-0.
 */
interface ScenePalette {
  bg1: string;
  bg2: string;
  skin: string;
  hair: string;
  shirt: string;
  scarf?: string;
  style: "long" | "short" | "scarf";
  set: "office" | "workshop" | "shelf";
}

export const SCENES: readonly [ScenePalette, ...ScenePalette[]] = [
  {
    bg1: "#3A4785",
    bg2: "#0D1126",
    skin: "#C58F6A",
    hair: "#2A1B14",
    shirt: "#ECE6DB",
    style: "long",
    set: "office",
  },
  {
    bg1: "#46586E",
    bg2: "#10151C",
    skin: "#A8714F",
    hair: "#1C1714",
    shirt: "#2F5D8A",
    style: "short",
    set: "workshop",
  },
  {
    bg1: "#544682",
    bg2: "#130F22",
    skin: "#CF9B76",
    hair: "#000000",
    scarf: "#8F5D84",
    shirt: "#E9E4F2",
    style: "scarf",
    set: "shelf",
  },
];

function shade(hex: string, amount: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const clamp = (channel: number) => Math.max(0, Math.min(255, channel + amount));
  const r = clamp(value >> 16);
  const g = clamp((value >> 8) & 255);
  const b = clamp(value & 255);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function Backdrop({ set }: { set: ScenePalette["set"] }) {
  if (set === "workshop") {
    return (
      <G>
        <G fill="none" stroke="#fff" strokeOpacity={0.1} strokeWidth={6}>
          <Path d="M0 140H360" />
          <Path d="M0 172H360" strokeWidth={3} />
          <Path d="M70 0V210" />
          <Path d="M296 0V250" />
        </G>
        <G fill="#fff" fillOpacity={0.08}>
          <Ellipse cx={296} cy={236} rx={24} ry={24} />
          <Rect x={22} y={216} width={84} height={56} rx={6} />
        </G>
      </G>
    );
  }
  if (set === "shelf") {
    return (
      <G fill="#fff" fillOpacity={0.08}>
        <Rect x={18} y={126} width={100} height={6} rx={3} />
        <Rect x={18} y={214} width={100} height={6} rx={3} />
        <Rect x={26} y={82} width={12} height={44} rx={2} />
        <Rect x={42} y={92} width={10} height={34} rx={2} />
        <Rect x={56} y={74} width={14} height={52} rx={2} />
        <Rect x={30} y={172} width={42} height={42} rx={4} />
        <Ellipse cx={302} cy={172} rx={36} ry={62} />
      </G>
    );
  }
  return (
    <G>
      <G fill="none" stroke="#fff" strokeOpacity={0.13} strokeWidth={4}>
        <Rect x={226} y={64} width={110} height={176} rx={6} />
        <Path d="M281 64V240M226 152H336" />
      </G>
      <G fill="#fff" fillOpacity={0.1}>
        <Ellipse cx={58} cy={250} rx={15} ry={36} rotation={-18} origin="58, 250" />
        <Ellipse cx={82} cy={242} rx={13} ry={32} rotation={16} origin="82, 242" />
        <Rect x={50} y={272} width={40} height={44} rx={8} />
      </G>
    </G>
  );
}

function Person({ palette, id }: { palette: ScenePalette; id: string }) {
  const skinDark = shade(palette.skin, -24);
  const skin = `url(#${id}sk)`;
  return (
    <G transform="translate(0 -96)">
      <Path d="M28 760C36 552 100 494 180 492C260 494 324 552 332 760Z" fill={palette.shirt} />
      <Path
        d="M28 760C36 552 100 494 180 492C150 520 120 600 112 760Z"
        fill={shade(palette.shirt, -30)}
        opacity={0.35}
      />
      {palette.style === "scarf" ? (
        <G>
          <Path
            d="M100 370C94 268 140 240 180 240C220 240 266 268 260 370C258 430 250 470 300 540C250 562 110 562 60 540C110 470 102 430 100 370Z"
            fill={palette.scarf}
          />
          <Ellipse cx={180} cy={358} rx={50} ry={62} fill={skin} />
        </G>
      ) : (
        <G>
          {palette.style === "long" ? (
            <Path
              d="M112 352C104 262 146 236 182 236C222 236 262 266 250 352C254 420 262 470 268 512C232 528 128 528 92 512C100 470 108 420 112 352Z"
              fill={palette.hair}
            />
          ) : null}
          <Path d="M156 418h48v58c0 22-48 22-48 0z" fill={skinDark} />
          <Ellipse cx={123} cy={360} rx={9} ry={15} fill={skinDark} />
          <Ellipse cx={237} cy={360} rx={9} ry={15} fill={skinDark} />
          <Ellipse cx={180} cy={352} rx={58} ry={70} fill={skin} />
          <Path
            d={
              palette.style === "long"
                ? "M122 350C116 284 148 262 182 262C218 262 246 288 240 352C228 318 210 300 188 298C176 318 150 336 122 350Z"
                : "M122 344C116 286 148 266 182 266C216 266 246 288 240 344C234 318 216 302 182 302C150 302 130 318 122 344Z"
            }
            fill={palette.hair}
          />
        </G>
      )}
    </G>
  );
}

/** Scène 9:16 (360 × 640) remplissant son conteneur. */
export function VideoIllustration({
  variant,
  style,
}: {
  variant: number;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = SCENES[variant % SCENES.length] ?? SCENES[0];
  const id = `scene${variant}`;
  return (
    <Svg
      viewBox="0 0 360 640"
      preserveAspectRatio="xMidYMid slice"
      style={[StyleSheet.absoluteFill, style]}
    >
      <Defs>
        <LinearGradient id={`${id}bg`} x1="0" y1="0" x2="0.35" y2="1">
          <Stop offset="0" stopColor={palette.bg1} />
          <Stop offset="1" stopColor={palette.bg2} />
        </LinearGradient>
        <RadialGradient id={`${id}lt`} cx="0.22" cy="0.16" r="0.75">
          <Stop offset="0" stopColor="#fff" stopOpacity={0.22} />
          <Stop offset="1" stopColor="#fff" stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id={`${id}sk`} x1="0.2" y1="0" x2="0.9" y2="1">
          <Stop offset="0" stopColor={shade(palette.skin, 12)} />
          <Stop offset="1" stopColor={shade(palette.skin, -18)} />
        </LinearGradient>
      </Defs>
      <Rect width={360} height={640} fill={`url(#${id}bg)`} />
      <Backdrop set={palette.set} />
      <Rect width={360} height={640} fill={`url(#${id}lt)`} />
      <Person palette={palette} id={id} />
    </Svg>
  );
}

/**
 * Dégradé vertical (voile sous les textes posés sur une vidéo) : de `fromOpacity` en haut à `toOpacity` en bas.
 * Avec `mid`, un palier intermédiaire (ex. 0,78 à 58 %) garde le texte lisible sur une grande hauteur.
 */
export function Scrim({
  color = "#0B0D14",
  fromOpacity = 0,
  toOpacity = 0.92,
  mid,
  style,
}: {
  color?: string;
  fromOpacity?: number;
  toOpacity?: number;
  mid?: { offset: number; opacity: number };
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Svg style={style} preserveAspectRatio="none" viewBox="0 0 1 1" pointerEvents="none">
      <Defs>
        <LinearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
          {[
            <Stop key="from" offset="0" stopColor={color} stopOpacity={fromOpacity} />,
            ...(mid === undefined
              ? []
              : [
                  <Stop
                    key="mid"
                    offset={mid.offset}
                    stopColor={color}
                    stopOpacity={mid.opacity}
                  />,
                ]),
            <Stop key="to" offset="1" stopColor={color} stopOpacity={toOpacity} />,
          ]}
        </LinearGradient>
      </Defs>
      <Rect width={1} height={1} fill="url(#scrim)" />
    </Svg>
  );
}
