import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * Plateforme et version de l'application, envoyées à l'API avec chaque appel (CDC §13 « Événement analytique :
 * … version ») : aucune donnée personnelle ni identifiant d'appareil.
 */
export const APP_HEADERS: Record<string, string> = {
  ...(Platform.OS === "ios" || Platform.OS === "android"
    ? { "x-choofcv-platform": Platform.OS }
    : {}),
  ...(Constants.expoConfig?.version === undefined
    ? {}
    : { "x-choofcv-app-version": Constants.expoConfig.version }),
};
