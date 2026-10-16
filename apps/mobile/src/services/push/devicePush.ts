import { loadNotifications, supportsRemotePush } from "./notificationsModule.ts";
import { Platform } from "react-native";
import type { PushDevice } from "./pushRegistration.ts";

const statusOf = (granted: boolean, canAskAgain: boolean) =>
  granted ? "granted" : canAskAgain ? "undetermined" : "denied";

/**
 * Notifications de l'appareil (expo-notifications). Expo Go : non pris en charge (le vrai push exige une build
 * EAS et les identifiants de Choof CV, D-015) ; aucune autorisation n'y est demandée.
 */
export const devicePush: PushDevice = {
  supported: supportsRemotePush,
  permission: async () => {
    const Notifications = await loadNotifications();
    if (!Notifications) return "denied";
    const current = await Notifications.getPermissionsAsync();
    return statusOf(current.granted, current.canAskAgain);
  },
  requestPermission: async () => {
    const Notifications = await loadNotifications();
    if (!Notifications) return "denied";
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "CHOOF CV",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted ? "granted" : "denied";
  },
  token: async () => {
    const Notifications = await loadNotifications();
    if (!Notifications) throw new Error("Remote push unavailable");
    if (Platform.OS === "android")
      await Notifications.setNotificationChannelAsync("default", {
        name: "CHOOF CV",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    const native = await Notifications.getDevicePushTokenAsync();
    return {
      platform: Platform.OS === "ios" ? "IOS" : "ANDROID",
      token: typeof native.data === "string" ? native.data : JSON.stringify(native.data),
    };
  },
};
