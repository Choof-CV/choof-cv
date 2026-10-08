import type { ApiResult } from "../api/types.ts";
import type { PushPlatform } from "../notifications/types.ts";

/**
 * Accès au système de notifications de l'appareil (injecté : `expo-notifications` dans l'application, doublure
 * dans les tests). Jeton NATIF de l'appareil (APNs, FCM : décision D-015, à valider).
 */
export interface PushDevice {
  /**
   * `false` dans Expo Go : le vrai push exige une build de développement (EAS) et les identifiants Apple et Google
   * de Choof CV (D-015) ; aucun jeton n'est demandé.
   */
  supported(): boolean;
  permission(): Promise<"granted" | "denied" | "undetermined">;
  requestPermission(): Promise<"granted" | "denied" | "undetermined">;
  token(): Promise<{ platform: PushPlatform; token: string }>;
}

export interface DeviceRegistrationApi {
  registerDevice(
    sessionToken: string,
    platform: PushPlatform,
    deviceToken: string,
  ): Promise<ApiResult<undefined>>;
  unregisterDevice(sessionToken: string, deviceToken: string): Promise<ApiResult<undefined>>;
}

export type RegistrationOutcome =
  | { status: "registered"; deviceToken: string }
  | { status: "unsupported" }
  | { status: "denied" }
  | { status: "failed" };

/**
 * Enregistre l'appareil pour la session (après connexion) : autorisation demandée une seule fois par le système ;
 * refus respecté (aucune nouvelle demande, aucun envoi). Échec (jeton, réseau) : sans effet sur l'utilisation de
 * l'application, nouvel essai à la prochaine connexion. Le jeton n'est jamais journalisé.
 */
export async function registerPush(
  device: PushDevice,
  api: DeviceRegistrationApi,
  sessionToken: string,
): Promise<RegistrationOutcome> {
  if (!device.supported()) return { status: "unsupported" };
  try {
    let permission = await device.permission();
    if (permission === "undetermined") permission = await device.requestPermission();
    if (permission !== "granted") return { status: "denied" };
    const { platform, token } = await device.token();
    const result = await api.registerDevice(sessionToken, platform, token);
    return result.ok ? { status: "registered", deviceToken: token } : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

/**
 * Retire l'appareil avant la déconnexion (au mieux : la session révoquée ne reçoit de toute façon plus de push,
 * règle de l'API). Aucune erreur remontée.
 */
export async function unregisterPush(
  api: DeviceRegistrationApi,
  sessionToken: string,
  deviceToken: string | null,
): Promise<void> {
  if (deviceToken === null) return;
  try {
    await api.unregisterDevice(sessionToken, deviceToken);
  } catch {
    // Sans conséquence : la session est révoquée juste après.
  }
}
