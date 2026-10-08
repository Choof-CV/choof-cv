import { useTranslation } from "react-i18next";
import { IconButton } from "../../components/index.ts";
import { useNotificationCounts } from "../../state/NotificationsProvider.tsx";

/** Dedicated entry point; the badge counts unread meeting notifications only. */
export function SpeedMeetingsButton({
  onPress,
  variant = "tinted",
  active = false,
}: {
  onPress: () => void;
  variant?: "tinted" | "glass";
  active?: boolean;
}) {
  const { t } = useTranslation();
  const { counts } = useNotificationCounts();
  const count = counts.unreadSpeedMeetings ?? 0;
  return (
    <IconButton
      icon="calendar"
      variant={variant}
      active={active}
      label={
        count > 0 ? t("navigation.speedMeetings") + " ? " + count : t("navigation.speedMeetings")
      }
      count={count}
      onPress={onPress}
    />
  );
}
