import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { RECRUITER_WEB } from "../../web/portalMode.ts";
import { createBrowserTokenStore } from "./browserTokenStore.ts";
import type { TokenStore } from "./session.ts";

// Jeton de session dans le trousseau du système (Keychain iOS, Keystore Android), jamais dans AsyncStorage.
const TOKEN_KEY = "choofcv.session.token";
// The Safari preview keeps its session in memory for the open tab only.
let browserToken: string | null = null;
const webStore = createBrowserTokenStore(() => globalThis.sessionStorage);

/** Stockage du jeton de l'app (les erreurs sont traitées par `services/auth/session.ts`). */
export const secureTokenStore: TokenStore = {
  load: () =>
    Platform.OS === "web"
      ? RECRUITER_WEB
        ? webStore.load()
        : Promise.resolve(browserToken)
      : SecureStore.getItemAsync(TOKEN_KEY),
  save: async (token) => {
    if (Platform.OS === "web") {
      if (RECRUITER_WEB) await webStore.save(token);
      else browserToken = token;
      return;
    }
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  },
  remove: async () => {
    if (Platform.OS === "web") {
      if (RECRUITER_WEB) await webStore.remove();
      else browserToken = null;
      return;
    }
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  },
};
