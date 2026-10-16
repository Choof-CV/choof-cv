import type { NavigationContainerRefWithCurrent } from "@react-navigation/native";
import { loadNotifications } from "../../services/push/notificationsModule.ts";
import { useEffect } from "react";
import type { RootStackParamList } from "../../navigation/types.ts";
import { pushTarget } from "../../services/notifications/index.ts";
import { devicePush } from "../../services/push/index.ts";

/**
 * Push touché (application en arrière-plan ou fermée) : ouverture de l'écran concerné, selon le rôle du compte
 * connecté. Au premier plan, le push s'affiche en bandeau ; la liste des notifications reste la référence. Sans
 * effet dans Expo Go (aucun push réel possible, D-015).
 */
export function usePushNavigation(
  navigation: NavigationContainerRefWithCurrent<RootStackParamList>,
  role: "CANDIDATE" | "RECRUITER" | null,
  userId: string | null,
): void {
  useEffect(() => {
    if (role === null || !devicePush.supported()) return;
    let cancelled = false;
    let subscription: { remove(): void } | undefined;
    let pending: ReturnType<typeof setTimeout> | undefined;
    let handled: string | undefined;
    void loadNotifications()
      .then((Notifications) => {
        if (!Notifications || cancelled) return;
        Notifications.setNotificationHandler({
          handleNotification: () =>
            Promise.resolve({
              shouldShowBanner: true,
              shouldShowList: true,
              shouldPlaySound: false,
              shouldSetBadge: false,
            }),
        });
        const open = (
          response: Parameters<
            Parameters<typeof Notifications.addNotificationResponseReceivedListener>[0]
          >[0],
          attempts = 0,
        ) => {
          if (cancelled || handled === response.notification.request.identifier) return;
          const data = response.notification.request.content.data;
          if (data?.recipientId !== userId) return;
          const target = pushTarget(response.notification.request.content.data, role);
          if (target === null) return;
          if (!navigation.isReady()) {
            if (attempts < 20) pending = setTimeout(() => open(response, attempts + 1), 250);
            return;
          }
          handled = response.notification.request.identifier;
          void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
          if (target.screen === "RecruiterJobDetail") {
            navigation.navigate("RecruiterJobDetail", target.params);
          } else if (target.screen === "SpeedMeetingDetail") {
            navigation.navigate("SpeedMeetingDetail", target.params);
          } else if (target.screen === "RecruiterSpeedMeeting") {
            navigation.navigate("RecruiterSpeedMeeting", target.params);
          } else if (target.screen === "ProfileTab") {
            navigation.navigate(role === "CANDIDATE" ? "Candidate" : "Recruiter", {
              screen: "Profile",
            });
          } else if (target.screen === "RecruiterInvitations") {
            navigation.navigate("RecruiterInvitations");
          } else if (target.screen === "Conversation")
            navigation.navigate("Conversation", target.params);
          else if (target.screen === "ApplicationDetail")
            navigation.navigate("ApplicationDetail", target.params);
          else if (target.screen === "RecruiterApplicationDetail") {
            navigation.navigate("RecruiterApplicationDetail", target.params);
          } else navigation.navigate("InvitationDetail", target.params);
        };
        subscription = Notifications.addNotificationResponseReceivedListener((response) =>
          open(response),
        );
        void Notifications.getLastNotificationResponseAsync()
          .then((response) => {
            if (response) open(response);
          })
          .catch(() => undefined);
      })
      .catch(() => {
        /* Push initialization must not prevent app use. */
      });
    return () => {
      cancelled = true;
      subscription?.remove();
      clearTimeout(pending);
    };
  }, [navigation, role, userId]);
}
