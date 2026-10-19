import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { AppText, Icon, LargeHeader, Monogram, SegmentedControl } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  type Conversation,
  describeMessagingError,
  LIST_POLL_MS,
} from "../../services/messaging/index.ts";
import { useNotificationCounts } from "../../state/NotificationsProvider.tsx";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import { ListFooter, ListStatus, usePagedList } from "../candidate/jobs/JobParts.tsx";
import { NotificationsBell } from "../notifications/NotificationsBell.tsx";
import { counterpartName, timeLabel, useMessagingSession } from "./MessagingParts.tsx";

const keyOf = (conversation: Conversation) => conversation.id;
type Filter = "active" | "archived";

/**
 * Messages (CDC §9.1) : conversations du compte, de la plus récente à la plus ancienne ; non lus, dernier message,
 * conversation fermée. Actualisation à l'affichage et toutes les 20 s (D-005 : WebSocket, lot ultérieur).
 */
export function ConversationsScreen() {
  const { t } = useTranslation();
  const { api, token, role, onSessionExpired } = useMessagingSession();
  const { refresh: refreshCounts } = useNotificationCounts();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [filter, setFilter] = useState<Filter>("active");
  const fetchPage = useCallback(
    (cursor: string | null) => api.list(token, { archived: filter === "archived", cursor }),
    [api, token, filter],
  );
  const { state, reload, refresh, loadMore, poll } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeMessagingError,
  );

  // À l'affichage (retour d'une conversation) puis toutes les 20 s : relecture silencieuse.
  useFocusEffect(
    useCallback(() => {
      void poll();
      refreshCounts();
      const timer = setInterval(() => void poll(), LIST_POLL_MS);
      return () => clearInterval(timer);
    }, [poll, refreshCounts]),
  );

  const preview = (conversation: Conversation): string => {
    const last = conversation.lastMessage;
    if (last === null) return t("messaging.noMessage");
    const text =
      last.kind === "TEXT"
        ? (last.excerpt ?? "")
        : last.kind === "ATTACHMENT"
          ? t("messaging.attachment", { name: last.attachmentFilename ?? "" })
          : t("messaging.title");
    return last.mine ? t("messaging.you", { text }) : text;
  };

  return (
    <View style={styles.screen}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        // Lignes plates séparées par un filet aligné sur le texte, comme les messageries connues.
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        renderItem={({ item }) => {
          const name = counterpartName(item, t);
          const unread = item.unreadCount > 0;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${item.job.title}`}
              onPress={() => navigation.navigate("Conversation", { conversationId: item.id })}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            >
              <Monogram name={name} size={48} />
              <View style={styles.flex}>
                <View style={styles.line}>
                  <AppText variant="label" numberOfLines={1} style={styles.flex}>
                    {name}
                  </AppText>
                  <AppText variant="caption" tone={unread ? "primary" : "muted"}>
                    {timeLabel(item.lastActivityAt)}
                  </AppText>
                </View>
                <AppText variant="caption" tone="muted" numberOfLines={1}>
                  {item.job.title}
                </AppText>
                <View style={styles.line}>
                  <AppText
                    variant="bodySmall"
                    numberOfLines={1}
                    tone={unread ? "default" : "muted"}
                    style={[styles.flex, unread && styles.strong]}
                  >
                    {preview(item)}
                  </AppText>
                  {item.canSend ? null : <Icon name="lock" size={14} color={colors.textTertiary} />}
                  {unread ? (
                    <View style={styles.badge}>
                      <AppText variant="caption" style={styles.badgeText}>
                        {item.unreadCount > 99 ? "99+" : String(item.unreadCount)}
                      </AppText>
                    </View>
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        }}
        ListHeaderComponent={
          <View style={styles.header}>
            <LargeHeader title={t("messaging.title")} right={<NotificationsBell />} />
            <View style={styles.pad}>
              <SegmentedControl
                label={t("messaging.title")}
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "active", label: t("messaging.active") },
                  { value: "archived", label: t("messaging.archived") },
                ]}
              />
              <ListStatus
                state={state}
                loadingLabel={t("messaging.loading")}
                emptyLabel={
                  filter === "archived" ? t("messaging.emptyArchived") : t("messaging.empty")
                }
                emptyIcon="message"
                emptyMessage={
                  filter === "archived"
                    ? undefined
                    : role === "CANDIDATE"
                      ? t("messaging.emptyHintCandidate")
                      : t("messaging.emptyHintRecruiter")
                }
                onRetry={() => void reload()}
              />
            </View>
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

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: spacing.lg,
  },
  header: {
    paddingBottom: spacing.ms,
  },
  pad: {
    paddingHorizontal: spacing.ml,
    gap: spacing.ms,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    paddingHorizontal: spacing.ml,
    paddingVertical: spacing.ms,
    backgroundColor: colors.background,
  },
  pressed: {
    backgroundColor: colors.surfaceMuted,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginStart: spacing.ml + 48 + spacing.ms,
  },
  flex: {
    flex: 1,
  },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  strong: {
    fontWeight: "600",
  },
  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: colors.onPrimary,
    fontWeight: "700",
  },
});
