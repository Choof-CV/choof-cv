import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { AppText, Button, Icon, type IconName } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { describeMessagingError } from "../../services/messaging/index.ts";
import {
  type AppNotification,
  notificationsApi,
  notificationTarget,
} from "../../services/notifications/index.ts";
import { useNotificationCounts } from "../../state/NotificationsProvider.tsx";
import { colors, radius, shadow, spacing } from "../../theme/tokens.ts";
import { ListFooter, ListStatus, usePagedList } from "../candidate/jobs/JobParts.tsx";
import { timeLabel, useMessagingSession } from "../messaging/MessagingParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "Notifications">;
const keyOf = (notification: AppNotification) => notification.id;

const ICONS: Record<AppNotification["type"], IconName> = {
  MESSAGE: "message",
  APPLICATION_RECEIVED: "inbox",
  APPLICATION_STATUS: "briefcase",
  APPLICATION_WITHDRAWN: "inbox",
  INVITATION: "send",
  INVITATION_RESPONSE: "send",
  COMPANY_VERIFICATION: "building",
  VIDEO_CV_MODERATION: "video",
  REPORT_HANDLED: "flag",
  SPEED_MEETING: "speedMeeting",
  ANNOUNCEMENT: "info",
  JOB_OFFER_REMOVED: "ban",
  SKILL_PROPOSAL: "tag",
  TALENT_DIGEST: "playSquare",
};

/**
 * Notifications dans l'application (CDC §9.2) : nouveau message, candidature reçue, consultée ou retirée,
 * changement de statut, invitation et réponse ; décisions de l'administration (§10 : vérification de
 * l'entreprise, CV vidéo refusé, signalement traité). Lue à l'ouverture ; ouvre l'écran concerné.
 */
export function NotificationsScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { token, role, onSessionExpired } = useMessagingSession();
  const { refresh: refreshCounts } = useNotificationCounts();
  const [busy, setBusy] = useState(false);
  const fetchPage = useCallback(
    (cursor: string | null) => notificationsApi.list(token, { cursor }),
    [token],
  );
  const { state, reload, refresh, loadMore, poll } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeMessagingError,
  );

  useFocusEffect(
    useCallback(() => {
      void poll();
    }, [poll]),
  );

  const readAll = useCallback(async () => {
    setBusy(true);
    const result = await notificationsApi.readAll(token);
    setBusy(false);
    if (result.ok) {
      refreshCounts();
      await refresh();
    }
  }, [token, refreshCounts, refresh]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Button
          label={t("notifications.readAll")}
          variant="tertiary"
          size="sm"
          loading={busy}
          onPress={() => void readAll()}
        />
      ),
    });
  }, [navigation, t, busy, readAll]);

  const textOf = (item: AppNotification): string => {
    const name = item.candidateName ?? item.companyName ?? t("notifications.someone");
    switch (item.type) {
      case "MESSAGE":
        return (item.count ?? 1) > 1
          ? t("notifications.items.MESSAGES", { count: item.count ?? 1, name })
          : t("notifications.items.MESSAGE", { name });
      case "APPLICATION_RECEIVED":
        return t("notifications.items.APPLICATION_RECEIVED", {
          name: item.candidateName ?? t("notifications.aCandidate"),
        });
      case "APPLICATION_WITHDRAWN":
        return t("notifications.items.APPLICATION_WITHDRAWN");
      case "APPLICATION_STATUS":
        return t("notifications.items.APPLICATION_STATUS", {
          status:
            item.status === null || !(item.status in STATUS_KEYS)
              ? ""
              : t(`jobs.status.${item.status as keyof typeof STATUS_KEYS}`),
        });
      case "INVITATION":
        return t(`notifications.items.INVITATION.${item.invitationKind ?? "APPLY"}`, {
          company: item.companyName ?? t("notifications.aCompany"),
        });
      case "INVITATION_RESPONSE":
        return t("notifications.items.INVITATION_RESPONSE", {
          status:
            item.status === null || !(item.status in INVITATION_KEYS)
              ? ""
              : t(
                  `invitations.status.${item.status as keyof typeof INVITATION_KEYS}`,
                ).toLowerCase(),
          name: item.candidateName ?? t("notifications.aCandidate"),
        });
      case "COMPANY_VERIFICATION":
        return t(
          `notifications.items.COMPANY_VERIFICATION.${item.status === "VERIFIED" || item.status === "REJECTED" ? item.status : "RESTRICTED"}`,
        );
      case "VIDEO_CV_MODERATION":
        return item.status === "PUBLIC_LISTING_REMOVED"
          ? t("notifications.items.VIDEO_CV_PUBLIC_LISTING_REMOVED")
          : t("notifications.items.VIDEO_CV_MODERATION");
      case "REPORT_HANDLED":
        return t(
          `notifications.items.REPORT_HANDLED.${item.status === "RESOLVED" ? "RESOLVED" : "DISMISSED"}`,
        );
      case "SPEED_MEETING": {
        const meeting = item.speedMeeting;
        if (meeting === null) return t("notifications.items.SPEED_MEETING.ALERT", { title: "" });
        return meeting.kind === "DECISION"
          ? t("notifications.items.SPEED_MEETING.DECISION", {
              title: meeting.title,
              decision:
                meeting.decision === null ? "" : t(`speedMeetings.decision.${meeting.decision}`),
            })
          : t(`notifications.items.SPEED_MEETING.${meeting.kind}`, { title: meeting.title });
      }
      case "ANNOUNCEMENT":
        return item.announcement === null
          ? t("notifications.items.ANNOUNCEMENT", { title: "" })
          : `${item.announcement.title} — ${item.announcement.body}`;
      case "JOB_OFFER_REMOVED":
        return t("notifications.items.JOB_OFFER_REMOVED", {
          title: item.jobTitle ?? "",
          reason: item.removalReason ?? "",
        });
      case "TALENT_DIGEST":
        return (item.count ?? 0) === 1
          ? t("notifications.items.TALENT_DIGEST_ONE")
          : t("notifications.items.TALENT_DIGEST", { count: item.count ?? 0 });
      case "SKILL_PROPOSAL":
        return item.skillProposal === null
          ? ""
          : item.skillProposal.status === "APPROVED"
            ? t("notifications.items.SKILL_PROPOSAL.APPROVED", { label: item.skillProposal.label })
            : t("notifications.items.SKILL_PROPOSAL.REJECTED", {
                label: item.skillProposal.label,
                reason: item.skillProposal.reason ?? "",
              });
    }
  };

  const open = async (item: AppNotification) => {
    if (!item.read) {
      void notificationsApi.read(token, item.id).then(() => refreshCounts());
    }
    const target = notificationTarget(item, role);
    if (target === null) {
      void poll();
      return;
    }
    if (target.screen === "RecruiterJobDetail") {
      navigation.navigate("RecruiterJobDetail", target.params);
    } else if (target.screen === "SpeedMeetingDetail") {
      navigation.navigate("SpeedMeetingDetail", target.params);
    } else if (target.screen === "RecruiterSpeedMeeting") {
      navigation.navigate("RecruiterSpeedMeeting", target.params);
    } else if (target.screen === "TalentsTab") {
      navigation.navigate("Recruiter", { screen: "Discover" });
    } else if (target.screen === "ProfileTab") {
      navigation.navigate(role === "CANDIDATE" ? "Candidate" : "Recruiter", { screen: "Profile" });
    } else if (target.screen === "RecruiterInvitations")
      navigation.navigate("RecruiterInvitations");
    else if (target.screen === "Conversation") navigation.navigate("Conversation", target.params);
    else if (target.screen === "ApplicationDetail")
      navigation.navigate("ApplicationDetail", target.params);
    else if (target.screen === "RecruiterApplicationDetail") {
      navigation.navigate("RecruiterApplicationDetail", target.params);
    } else navigation.navigate("InvitationDetail", target.params);
  };

  return (
    <View style={styles.screen}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => void open(item)}
            style={({ pressed }) => [
              styles.item,
              !item.read && styles.unread,
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.icon, !item.read && styles.iconUnread]}>
              <Icon
                name={ICONS[item.type]}
                size={item.type === "SPEED_MEETING" ? 24 : 20}
                color={item.type === "SPEED_MEETING" ? colors.speedMeeting : colors.primary}
              />
            </View>
            <View style={styles.flex}>
              <AppText variant={item.read ? "bodySmall" : "label"}>{textOf(item)}</AppText>
              {item.jobTitle === null ? null : (
                <AppText variant="caption" tone="muted" numberOfLines={1}>
                  {t("notifications.job", { title: item.jobTitle })}
                </AppText>
              )}
            </View>
            <AppText variant="caption" tone="muted">
              {timeLabel(item.createdAt)}
            </AppText>
            {item.read ? null : (
              <View style={styles.dot} accessibilityLabel={t("notifications.title")} />
            )}
          </Pressable>
        )}
        ListHeaderComponent={
          <View style={styles.pad}>
            <ListStatus
              state={state}
              loadingLabel={t("notifications.loading")}
              emptyLabel={t("notifications.empty")}
              emptyIcon="bell"
              emptyMessage={t("notifications.emptyHint")}
              onRetry={() => void reload()}
            />
          </View>
        }
        ListFooterComponent={<ListFooter state={state} onRetry={() => void loadMore()} />}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={state.status === "ready" && state.refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.primary}
          />
        }
        contentContainerStyle={styles.content}
      />
    </View>
  );
}

/** Statuts traduits (`jobs.status.*`, `invitations.status.*`). */
const STATUS_KEYS = {
  SENT: true,
  VIEWED: true,
  SHORTLISTED: true,
  INTERVIEW: true,
  HIRED: true,
  REJECTED: true,
  WITHDRAWN: true,
} as const;
const INVITATION_KEYS = {
  PENDING: true,
  ACCEPTED: true,
  DECLINED: true,
  CANCELLED: true,
  EXPIRED: true,
} as const;

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingVertical: spacing.ms,
  },
  pad: {
    paddingHorizontal: spacing.ml,
  },
  flex: {
    flex: 1,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    marginHorizontal: spacing.ml,
    marginBottom: spacing.sm,
    padding: 14,
    borderRadius: radius.lg,
    ...shadow.soft,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  unread: {
    borderColor: colors.primaryTintStrong,
    backgroundColor: colors.primaryTint,
  },
  pressed: {
    opacity: 0.85,
  },
  // Pastille grise sur une notification lue, blanche sur une notification non lue (fond teinté).
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  iconUnread: {
    backgroundColor: colors.surface,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
});
