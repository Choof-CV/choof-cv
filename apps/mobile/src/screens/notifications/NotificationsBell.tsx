import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useTranslation } from "react-i18next";
import { IconButton } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { useNotificationCounts } from "../../state/NotificationsProvider.tsx";

/** Cloche des en-têtes : nombre de notifications non lues (API), ouvre la liste. */
export function NotificationsBell({ variant = "tinted" }: { variant?: "tinted" | "glass" }) {
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { counts } = useNotificationCounts();
  return (
    <IconButton
      icon="bell"
      variant={variant}
      size={48}
      label={t("notifications.bell")}
      count={counts.unread > 0 ? counts.unread : undefined}
      onPress={() => navigation.navigate("Notifications")}
    />
  );
}
