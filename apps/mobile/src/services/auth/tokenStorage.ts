import * as SecureStore from "expo-secure-store";

// Jeton de session dans le trousseau du système (Keychain iOS, Keystore Android), jamais dans AsyncStorage.
const TOKEN_KEY = "choofcv.session.token";

export async function loadToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function saveToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function deleteToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch {
    // Rien à supprimer : l'état « déconnecté » est déjà atteint.
  }
}
