import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Card,
  ErrorState,
  IconButton,
  Input,
  Loading,
  Screen,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import type { ApiError } from "../../services/api/index.ts";
import { isLiveSupported, type LiveRoom } from "../../services/live/index.ts";
import {
  hostActions,
  type LiveEvent,
  liveEventsApi,
  type LiveMessage,
  type LiveRole,
  type LiveTransition,
} from "../../services/liveEvents/index.ts";
import { useSession } from "../../state/SessionProvider.tsx";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import { ReportSheet } from "../messaging/MessagingParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "LiveEvent">;

const LiveBroadcastView = lazy(() =>
  import("./LiveBroadcastView.tsx").then((module) => ({ default: module.LiveBroadcastView })),
);

const POLL_MS = 3000;
const STATUS_TONES = {
  SCHEDULED: "info",
  LIVE: "success",
  ENDED: "neutral",
  CANCELLED: "neutral",
  REMOVED: "error",
} as const;

export function formatLiveDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Erreur d'action → clé de message (pas en direct, exclu, entreprise non vérifiée, trop rapide, autre). */
function errorKey(error: ApiError) {
  if (error.kind !== "http") return "liveEvents.errors.network" as const;
  const code = (error.problem as { errors?: { code?: string }[] } | undefined)?.errors?.[0]?.code;
  if (error.status === 429) return "liveEvents.errors.tooFast" as const;
  if (code === "banned") return "liveEvents.errors.banned" as const;
  if (code === "not_verified") return "liveEvents.errors.notVerified" as const;
  if (code === "not_live") return "liveEvents.errors.notLive" as const;
  if (code === "too_early") return "liveEvents.errors.tooEarly" as const;
  return "liveEvents.errors.generic" as const;
}

/**
 * Direct (CDC §9.3) : événement emploi ou pitch. Présentateur : démarrer, diffuser, terminer, modérer le chat.
 * Public : regarder (version installable), poser des questions, signaler.
 */
export function LiveEventScreen({ route }: Props) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { state, signOut } = useSession();
  const token = state.status === "signedIn" ? state.token : "";
  const role: LiveRole =
    state.status === "signedIn" && state.user.role === "RECRUITER" ? "RECRUITER" : "CANDIDATE";
  const { eventId } = route.params;
  const [event, setEvent] = useState<LiveEvent | null>(null);
  const [failed, setFailed] = useState(false);
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [room, setRoom] = useState<LiveRoom | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const mounted = useRef(true);

  const fail = useCallback(
    (error: ApiError) => {
      if (error.kind === "http" && error.status === 401) void signOut("expired");
      showToast(t(errorKey(error)), { icon: "alert" });
    },
    [showToast, signOut, t],
  );

  const refresh = useCallback(async () => {
    const [detail, chat] = await Promise.all([
      liveEventsApi.get(token, role, eventId),
      liveEventsApi.messages(token, role, eventId),
    ]);
    if (!mounted.current) return;
    if (!detail.ok) {
      setFailed(true);
      return;
    }
    setEvent(detail.data);
    if (chat.ok) setMessages(chat.data);
  }, [token, role, eventId]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  // Chat et état rafraîchis toutes les 3 secondes pendant le direct.
  useEffect(() => {
    if (event?.status !== "LIVE") return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [event?.status, refresh]);

  const act = async (action: LiveTransition) => {
    setBusy(action);
    const result = await liveEventsApi.transition(token, role, eventId, action);
    setBusy(null);
    if (!result.ok) return fail(result.error);
    setEvent(result.data);
    if (action !== "start") setRoom(null);
  };

  const join = async () => {
    if (!isLiveSupported()) {
      Alert.alert(t("live.unsupportedTitle"), t("live.unsupported"));
      return;
    }
    setBusy("join");
    const result = await liveEventsApi.room(token, role, eventId);
    setBusy(null);
    if (!result.ok) return fail(result.error);
    if (result.data.room === null) {
      Alert.alert(t("live.unavailableTitle"), t("live.unavailable"));
      return;
    }
    setRoom(result.data.room);
  };

  const send = async () => {
    const body = draft.trim();
    if (body === "") return;
    setBusy("send");
    const result = await liveEventsApi.post(token, role, eventId, body);
    setBusy(null);
    if (!result.ok) return fail(result.error);
    setDraft("");
    setMessages(result.data);
  };

  const moderate = (message: LiveMessage) => {
    if (!event?.isHost || message.fromHost) return;
    const run = async (action: "hide" | "ban") => {
      const result = await liveEventsApi.moderate(token, role, eventId, message.id, action);
      if (!result.ok) return fail(result.error);
      showToast(t(action === "hide" ? "liveEvents.hidden" : "liveEvents.banned"));
      void refresh();
    };
    Alert.alert(t("liveEvents.moderateTitle"), message.body, [
      { text: t("sections.cancel"), style: "cancel" },
      { text: t("liveEvents.hide"), onPress: () => void run("hide") },
      { text: t("liveEvents.ban"), style: "destructive", onPress: () => void run("ban") },
    ]);
  };

  if (failed) {
    return (
      <Screen>
        <ErrorState
          title={t("liveEvents.unavailable")}
          retryLabel={t("common.retry")}
          onRetry={() => void refresh()}
        />
      </Screen>
    );
  }
  if (event === null) return <Loading fullScreen label={t("common.loading")} />;

  const live = event.status === "LIVE";
  return (
    <Screen>
      <Card>
        <View style={styles.row}>
          <Badge label={t(`liveEvents.kinds.${event.kind}`)} tone="neutral" />
          <Badge label={t(`liveEvents.status.${event.status}`)} tone={STATUS_TONES[event.status]} />
        </View>
        <AppText variant="h2">{event.title}</AppText>
        <AppText tone="muted">
          {event.host.name}
          {event.host.headline === null ? "" : ` · ${event.host.headline}`}
        </AppText>
        <AppText variant="caption" tone="muted">
          {formatLiveDate(event.scheduledAt)}
        </AppText>
        {event.description === null ? null : <AppText>{event.description}</AppText>}
        <View style={styles.row}>
          {hostActions(event).map((action) => (
            <Button
              key={action}
              size="sm"
              label={t(`liveEvents.actions.${action}`)}
              variant={action === "start" ? "primary" : "secondary"}
              loading={busy === action}
              onPress={() => void act(action)}
            />
          ))}
          {live && room === null && !event.banned ? (
            <Button
              size="sm"
              icon="video"
              label={t(event.isHost ? "liveEvents.present" : "liveEvents.watch")}
              loading={busy === "join"}
              onPress={() => void join()}
            />
          ) : null}
          {event.isHost ? null : (
            <IconButton
              icon="flag"
              label={t("liveEvents.report")}
              onPress={() => setReporting(true)}
            />
          )}
        </View>
        <AppText variant="caption" tone="muted">
          {t("liveEvents.notRecorded")}
        </AppText>
      </Card>

      {room !== null && live ? (
        <View style={styles.video}>
          <Suspense fallback={<Loading label={t("live.connecting")} />}>
            <LiveBroadcastView
              room={room}
              host={event.isHost}
              onDisconnected={() => setRoom(null)}
            />
          </Suspense>
        </View>
      ) : null}

      <Card title={t("liveEvents.chat")}>
        {messages.length === 0 ? (
          <AppText tone="muted">{t("liveEvents.noMessages")}</AppText>
        ) : (
          messages.map((message) => (
            <Pressable
              key={message.id}
              onLongPress={() => moderate(message)}
              accessibilityHint={
                event.isHost && !message.fromHost ? t("liveEvents.moderateHint") : undefined
              }
              style={[styles.message, message.hidden && styles.hiddenMessage]}
            >
              <AppText variant="label">
                {message.author}
                {message.fromHost ? ` · ${t("liveEvents.host")}` : ""}
                {message.hidden ? ` · ${t("liveEvents.hiddenTag")}` : ""}
              </AppText>
              <AppText>{message.body}</AppText>
            </Pressable>
          ))
        )}
        {live && !event.banned ? (
          <View style={styles.composer}>
            <View style={styles.input}>
              <Input
                label={t("liveEvents.question")}
                value={draft}
                onChangeText={setDraft}
                maxLength={500}
              />
            </View>
            <IconButton
              icon="send"
              label={t("liveEvents.send")}
              variant="tinted"
              disabled={busy === "send" || draft.trim() === ""}
              onPress={() => void send()}
            />
          </View>
        ) : null}
        {event.banned ? <AppText tone="danger">{t("liveEvents.errors.banned")}</AppText> : null}
      </Card>

      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        target={{ type: "LIVE_EVENT", id: event.id }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
  video: {
    height: 420,
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: colors.video,
  },
  message: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  hiddenMessage: { opacity: 0.5 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: { flex: 1 },
});
