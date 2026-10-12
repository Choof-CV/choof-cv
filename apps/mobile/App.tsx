// Socle mobile CHOOF CV : navigation, i18n FR/AR (RTL), client API (GET /health), primitives d'interface.
// Aucune logique métier : les écrans des espaces sont des emplacements réservés.
import "./src/i18n/index.ts";
import { useFonts } from "expo-font";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { RootNavigator } from "./src/navigation/RootNavigator.tsx";
import { errorReporter, installGlobalErrorHandler } from "./src/services/errorReporting/index.ts";
import { AppProviders } from "./src/state/AppProviders.tsx";
import { fontAssets } from "./src/theme/fontAssets.ts";
import { setFontsAvailable } from "./src/theme/fonts.ts";

installGlobalErrorHandler(errorReporter);

export default function App() {
  // Polices de la maquette (D-062) : l'écran de démarrage reste affiché pendant le chargement ; en cas d'échec,
  // l'application continue avec les polices système.
  const [loaded, error] = useFonts(fontAssets);
  if (!loaded && error === null) {
    return null;
  }
  setFontsAvailable(loaded);
  return (
    <SafeAreaProvider>
      <AppProviders>
        <RootNavigator />
      </AppProviders>
    </SafeAreaProvider>
  );
}
