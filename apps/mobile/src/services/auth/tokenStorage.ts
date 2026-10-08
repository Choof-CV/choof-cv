import * as SecureStore from "expo-secure-store";
import type { TokenStore } from "./session.ts";

// Jeton de session dans le trousseau du système (Keychain iOS, Keystore Android), jamais dans AsyncStorage.
const TOKEN_KEY = "choofcv.session.token";

/** Stockage du jeton de l'app (les erreurs sont traitées par `services/auth/session.ts`). */
export const secureTokenStore: TokenStore = {
  load: () => SecureStore.getItemAsync(TOKEN_KEY),
  save: (token) => SecureStore.setItemAsync(TOKEN_KEY, token),
  remove: () => SecureStore.deleteItemAsync(TOKEN_KEY),
};
