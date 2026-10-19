import { Appearance } from "react-native";

// Apparence du téléphone (clair ou sombre) lue AU LANCEMENT, avant le chargement des jetons de couleur
// (theme/tokens.ts) : ce module est importé en premier par index.ts. Les styles étant calculés une fois, un
// changement d'apparence pendant l'utilisation s'applique au lancement suivant.
(globalThis as { __choofColorScheme?: string }).__choofColorScheme =
  Appearance.getColorScheme() ?? "light";
