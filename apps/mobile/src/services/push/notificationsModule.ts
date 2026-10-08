import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";
import { loadSupportedPush } from "./safePushLoader.ts";

export function supportsRemotePush(): boolean {
  return (
    Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
    (Platform.OS === "ios" || Platform.OS === "android")
  );
}

/** Do not initialize the unsupported native push module in Expo Go. */
export async function loadNotifications() {
  return loadSupportedPush(supportsRemotePush(), () => import("expo-notifications"));
}
