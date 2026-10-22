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
): void {
  useEffect(() => {
    if (role === null || !devicePush.supported()) return;
    let cancelled = false;
    let subscription: { remove(): void } | undefined;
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
        subscription = Notifications.addNotificationResponseReceivedListener((response) => {
          const target = pushTarget(response.notification.request.content.data, role);
          if (target === null || !navigation.isReady()) return;
          if (target.screen === "RecruiterJobDetail") {
            navigation.navigate("RecruiterJobDetail", target.params);
          } else if (target.screen === "SpeedMeetingDetail") {
            navigation.navigate("SpeedMeetingDetail", target.params);
          } else if (target.screen === "RecruiterSpeedMeeting") {
            navigation.navigate("RecruiterSpeedMeeting", target.params);
          } else if (target.screen === "TalentsTab") {
            navigation.navigate("Recruiter", { screen: "Discover" });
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
        });
      })
      .catch(() => {
        /* Push initialization must not prevent app use. */
      });
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [navigation, role]);
}
