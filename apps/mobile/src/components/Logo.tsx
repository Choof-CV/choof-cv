import Svg, { Path, Rect } from "react-native-svg";
import { colorScheme } from "../theme/tokens.ts";

/**
 * Logo de Choof CV (fourni par Choof CV le 16/10/2026) : « OO » blanc sur une tuile noire aux coins arrondis.
 * Redessiné en vectoriel d'après le fichier fourni (grille 100 × 100) : mêmes tracés pour l'icône de l'application
 * (apps/mobile/assets) et la console d'administration (apps/admin).
 */
export const LOGO_TILE_RADIUS = 19;
export const LOGO_LETTERS_PATH =
  "M28.3 27.8C40.59 27.8 47.5 34.78 47.5 47.2C47.5 59.62 40.59 66.6 28.3 66.6C16.01 66.6 9.1 59.62 9.1 47.2C9.1 34.78 16.01 27.8 28.3 27.8ZM28.3 34.6C33.82 34.6 37.5 39.64 37.5 47.2C37.5 54.76 33.82 59.8 28.3 59.8C22.78 59.8 19.1 54.76 19.1 47.2C19.1 39.64 22.78 34.6 28.3 34.6ZM69.7 27.8C81.99 27.8 88.9 34.78 88.9 47.2C88.9 59.62 81.99 66.6 69.7 66.6C57.41 66.6 50.5 59.62 50.5 47.2C50.5 34.78 57.41 27.8 69.7 27.8ZM69.7 34.6C75.22 34.6 78.9 39.64 78.9 47.2C78.9 54.76 75.22 59.8 69.7 59.8C64.18 59.8 60.5 54.76 60.5 47.2C60.5 39.64 64.18 34.6 69.7 34.6Z";

/** Logo décoratif : le nom « CHOOF CV » est porté par le texte voisin ou le titre de l'écran. */
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Rect
        x={1}
        y={1}
        width={98}
        height={98}
        rx={LOGO_TILE_RADIUS}
        fill="#000000"
        // Mode sombre : fin contour, sinon la tuile noire se confond avec le fond.
        stroke={colorScheme === "dark" ? "#3A3A3A" : "#000000"}
        strokeWidth={2}
      />
      <Path d={LOGO_LETTERS_PATH} fill="#FFFFFF" fillRule="evenodd" />
    </Svg>
  );
}
