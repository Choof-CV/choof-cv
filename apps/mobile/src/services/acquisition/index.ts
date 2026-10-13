import AsyncStorage from "@react-native-async-storage/async-storage";
import { Linking } from "react-native";
import { createSignupSourceStore } from "./signupSource.ts";

export { sourceFromUrl } from "./signupSource.ts";

export const signupSource = createSignupSourceStore(AsyncStorage);

/**
 * Écoute les liens qui ouvrent l'application (au lancement et pendant l'utilisation) et mémorise leur source.
 * Retourne la fonction d'arrêt.
 */
export function listenForSignupLinks(): () => void {
  void Linking.getInitialURL()
    .then((url) => signupSource.capture(url))
    .catch(() => undefined);
  const subscription = Linking.addEventListener("url", ({ url }) => void signupSource.capture(url));
  return () => subscription.remove();
}
