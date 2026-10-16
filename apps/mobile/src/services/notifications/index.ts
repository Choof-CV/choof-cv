import { apiClient } from "../api/index.ts";
import { createNotificationsApi } from "./notifications.ts";

export * from "./types.ts";
export {
  isNotification,
  notificationTarget,
  type NotificationsApi,
  type NotificationTarget,
  pushTarget,
} from "./notifications.ts";

/** Notifications du compte connecté (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const notificationsApi = createNotificationsApi(apiClient);
