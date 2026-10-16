// Socle mobile CHOOF CV : navigation, i18n FR/AR (RTL), client API (GET /health), primitives d'interface.
// Aucune logique métier : les écrans des espaces sont des emplacements réservés.
import "./src/i18n/index.ts";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { RootNavigator } from "./src/navigation/RootNavigator.tsx";
import { errorReporter, installGlobalErrorHandler } from "./src/services/errorReporting/index.ts";
import { AppProviders } from "./src/state/AppProviders.tsx";

installGlobalErrorHandler(errorReporter);

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProviders>
        <RootNavigator />
      </AppProviders>
    </SafeAreaProvider>
  );
}
