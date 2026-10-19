// Socle mobile CHOOF CV : navigation, i18n FR/AR (RTL), client API (GET /health), primitives d'interface.
// Aucune logique métier : les écrans des espaces sont des emplacements réservés.
import "./src/i18n/index.ts";
import { useFonts } from "expo-font";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { LaunchScreen } from "./src/components/LaunchScreen.tsx";
import { RootNavigator } from "./src/navigation/RootNavigator.tsx";
import { listenForSignupLinks } from "./src/services/acquisition/index.ts";
import { errorReporter, installGlobalErrorHandler } from "./src/services/errorReporting/index.ts";
import { AppProviders } from "./src/state/AppProviders.tsx";
import { fontAssets } from "./src/theme/fontAssets.ts";
import { setFontsAvailable } from "./src/theme/fonts.ts";

installGlobalErrorHandler(errorReporter);

export default function App() {
  // Origine des inscriptions (§14, A14) : source du lien qui a ouvert l'application.
  useEffect(() => listenForSignupLinks(), []);
  // Polices de la maquette (D-062) : l'écran de démarrage (logo) reste affiché pendant le chargement ; en cas
  // d'échec, l'application continue avec les polices système.
  const [loaded, error] = useFonts(fontAssets);
  if (!loaded && error === null) {
    return <LaunchScreen />;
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
