import { NativeModules } from "react-native";
import { apiClient } from "../api/index.ts";
import { createLiveApi } from "./live.ts";

export * from "./live.ts";

export const liveApi = createLiveApi(apiClient);

/**
 * La vidéo en direct utilise WebRTC, un module natif absent d'Expo Go : elle n'est disponible que dans la version
 * installable de l'application (EAS). Sans le module, aucun code LiveKit n'est chargé.
 */
export function isLiveSupported(): boolean {
  return (NativeModules as Record<string, unknown>)["WebRTCModule"] != null;
}
