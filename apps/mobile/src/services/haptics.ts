import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/**
 * Retours tactiles discrets (expo-haptics, licence MIT) : ils confirment une action importante sans l'annoncer à
 * voix haute. Jamais bloquants : un appareil sans moteur de vibration, le web ou une erreur du module sont ignorés.
 */
type Feedback = "tap" | "select" | "success" | "warning";

const supported = Platform.OS === "ios" || Platform.OS === "android";

export function haptic(kind: Feedback): void {
  if (!supported) return;
  const run = (): Promise<void> => {
    switch (kind) {
      case "tap":
        return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      case "select":
        return Haptics.selectionAsync();
      case "success":
        return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      case "warning":
        return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    }
  };
  try {
    void run().catch(() => undefined);
  } catch {
    // Module natif absent (ancienne version de l'application) : aucun retour tactile.
  }
}
