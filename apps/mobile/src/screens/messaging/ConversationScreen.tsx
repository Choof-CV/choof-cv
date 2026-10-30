import { createSingleFlight } from "../../services/singleFlight.ts";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AppText,
  BottomSheet,
  Button,
  ErrorState,
  Icon,
  IconButton,
  Loading,
  useInputFont,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import type { PickOutcome } from "../../services/candidateMedia/index.ts";
import {
  checkAttachment,
  CLOSED_NOTICES,
  type Conversation,
  CONVERSATION_POLL_MS,
  describeMessagingError,
  describeUploadError,
  dayKey,
  dayKind,
  formatSize,
  hourLabel,
  type Message,
  MESSAGE_MAX_LENGTH,
  type MessagingErrorView,
  mergeMessages,
  messageText,
  type ReportTarget,
} from "../../services/messaging/index.ts";
import { useNotificationCounts } from "../../state/NotificationsProvider.tsx";
import { colors, colorScheme, radius, spacing } from "../../theme/tokens.ts";
import { openAttachment, pickImage, pickPdf } from "./attachmentDevice.ts";
import { counterpartName, ReportSheet, useMessagingSession } from "./MessagingParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "Conversation">;
type Load =
  | { status: "loading" }
  | { status: "error"; error: MessagingErrorView }
  | { status: "ready"; conversation: Conversation };

/**
 * Conversation (CDC §9.1) : messages texte, pièces jointes (PDF, image, 5 Mo), messages système ; envoi confirmé
 * par l'API uniquement ; actualisation toutes les 5 s pendant l'affichage (WebSocket, D-005 : lot ultérieur) ;
 * archivage, blocage, signalement. Conversation fermée : messages lisibles, saisie remplacée par un bandeau.
 */
export function ConversationScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const inputFont = useInputFont();
  const mutation = useRef(createSingleFlight());
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const { api, token, role, onSessionExpired } = useMessagingSession();
  const { refresh: refreshCounts } = useNotificationCounts();
  const { conversationId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [messages, setMessages] = useState<Message[]>([]);
  const [older, setOlder] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState<"text" | "file" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ type: ReportTarget; id: string } | null>(null);
  const syncVersion = useRef(0);
  const syncing = useRef(false);
  const lastSeen = useRef<string | null>(null);

  const fail = useCallback(
    (view: MessagingErrorView) => {
      if (view.sessionExpired) onSessionExpired();
      setError(t(view.key, view.params));
    },
    [onSessionExpired, t],
  );

  /** Conversation et messages récents ; la lecture est enregistrée quand un message nouveau arrive. */
  const sync = useCallback(
    async (first: boolean) => {
      if (!first && syncing.current) return;
      const version = ++syncVersion.current;
      syncing.current = true;
      const [conversation, page] = await Promise.all([
        api.get(token, conversationId),
        api.messages(token, conversationId),
      ]);
      if (version !== syncVersion.current) return;
      syncing.current = false;
      const failure = !conversation.ok ? conversation.error : !page.ok ? page.error : null;
      if (failure !== null || !conversation.ok || !page.ok) {
        const view = describeMessagingError(failure ?? { kind: "parse", status: 0 });
        if (view.sessionExpired) onSessionExpired();
        // Actualisation périodique : un échec passager laisse la conversation affichée.
        if (first) setLoad({ status: "error", error: view });
        else setError(t(view.key, view.params));
        return;
      }
      setLoad({ status: "ready", conversation: conversation.data.conversation });
      setMessages((current) => (first ? page.data.items : mergeMessages(current, page.data.items)));
      if (first) setOlder(page.data.nextCursor);
      const newest = page.data.items[0]?.id ?? null;
      if (
        newest !== lastSeen.current &&
        (first || conversation.data.conversation.unreadCount > 0)
      ) {
        const read = await api.read(token, conversationId);
        if (version !== syncVersion.current) return;
        if (read.ok) {
          lastSeen.current = newest;
          setLoad({ status: "ready", conversation: read.data.conversation });
          refreshCounts();
        } else {
          const view = describeMessagingError(read.error);
          if (view.sessionExpired) onSessionExpired();
          setError(t(view.key, view.params));
        }
      }
    },
    [api, token, conversationId, onSessionExpired, refreshCounts, t],
  );

  useEffect(() => {
    lastSeen.current = null;
    void sync(true);
    return () => {
      syncVersion.current += 1;
      syncing.current = false;
    };
  }, [sync]);

  // Actualisation périodique pendant l'affichage seulement.
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => void sync(false), CONVERSATION_POLL_MS);
      return () => clearInterval(timer);
    }, [sync]),
  );

  const conversation = load.status === "ready" ? load.conversation : null;
  const title =
    conversation === null ? t("navigation.conversation") : counterpartName(conversation, t);

  useLayoutEffect(() => {
    navigation.setOptions({
      title,
      headerRight:
        conversation === null
          ? undefined
          : () => (
              <IconButton
                icon="more"
                label={t("messaging.actions.title")}
                onPress={() => setActionsOpen(true)}
              />
            ),
    });
  }, [navigation, title, conversation, t]);

  const loadOlder = async () => {
    if (older === null || loadingOlder) return;
    setLoadingOlder(true);
    const page = await api.messages(token, conversationId, older);
    setLoadingOlder(false);
    if (!page.ok) {
      fail(describeMessagingError(page.error));
      return;
    }
    setMessages((current) => mergeMessages(current, page.data.items));
    setOlder(page.data.nextCursor);
  };

  const sendText = async () =>
    mutation.current.run(async () => {
      const text = messageText(draft);
      if (text === null || sending !== null) return;
      setSending("text");
      setError(null);
      const result = await api.send(token, conversationId, text);
      setSending(null);
      if (!result.ok) {
        fail(describeMessagingError(result.error));
        return;
      }
      setDraft("");
      lastSeen.current = result.data.message.id;
      setMessages((current) => mergeMessages(current, [result.data.message]));
    });

  const sendFile = async (pick: () => Promise<PickOutcome>) =>
    mutation.current.run(async () => {
      setAttachOpen(false);
      setError(null);
      let outcome: PickOutcome;
      try {
        outcome = await pick();
      } catch {
        fail({ key: "messaging.errors.pickerFailed", params: {}, sessionExpired: false });
        return;
      }
      if (outcome.status !== "picked") return;
      const invalid = checkAttachment(outcome.file);
      if (invalid !== undefined) {
        setError(t(invalid));
        return;
      }
      setSending("file");
      const result = await api.sendAttachment(token, conversationId, outcome.file);
      setSending(null);
      if (!result.ok) {
        fail(describeUploadError(result.error));
        return;
      }
      lastSeen.current = result.data.message.id;
      setMessages((current) => mergeMessages(current, [result.data.message]));
    });

  const open = async (message: Message) => {
    const url = api.attachmentUrl(conversationId, message.id);
    if (url === null || message.attachment === null) return;
    try {
      const opened = await openAttachment(
        url,
        token,
        message.attachment.filename,
        message.attachment.mimeType,
      );
      if (!opened) setError(t("messaging.openFailed"));
    } catch {
      setError(t("messaging.openFailed"));
    }
  };

  /** Action de la feuille : résultat confirmé par l'API, puis message éphémère. */
  const act = async (
    run: () => Promise<
      | { ok: true; data: { conversation: Conversation } }
      | { ok: false; error: Parameters<typeof describeMessagingError>[0] }
    >,
    success: "archived" | "unarchived" | "blocked" | "unblocked",
  ) => {
    setActionsOpen(false);
    setError(null);
    const result = await run();
    if (!result.ok) {
      fail(describeMessagingError(result.error));
      return;
    }
    setLoad({ status: "ready", conversation: result.data.conversation });
    showToast(t(`messaging.toasts.${success}`));
  };

  const confirmBlock = () => {
    setActionsOpen(false);
    Alert.alert(
      t("messaging.blockConfirm.title"),
      role === "CANDIDATE"
        ? t("messaging.blockConfirm.candidate")
        : t("messaging.blockConfirm.company"),
      [
        { text: t("sections.cancel"), style: "cancel" },
        {
          text: t("messaging.blockConfirm.confirm"),
          style: "destructive",
          onPress: () => void act(() => api.block(token, conversationId), "blocked"),
        },
      ],
    );
  };

  if (load.status === "loading")
    return <Loading fullScreen label={t("messaging.loadingMessages")} />;
  if (load.status === "error") {
    return (
      <SafeAreaView style={styles.screen} edges={["bottom", "left", "right"]}>
        <ErrorState
          title={t(load.error.key, load.error.params)}
          retryLabel={t("common.retry")}
          onRetry={() => {
            setLoad({ status: "loading" });
            void sync(true);
          }}
        />
      </SafeAreaView>
    );
  }
  const current = load.conversation;
  const ready = messageText(draft) !== null;

  return (
    <SafeAreaView style={styles.screen} edges={["left", "right"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 0}
      >
        <View style={styles.context}>
          <Icon name="briefcase" size={14} color={colors.textSecondary} />
          <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>
            {current.job.title}
          </AppText>
        </View>
        <FlatList
          inverted
          data={messages}
          keyExtractor={(message) => message.id}
          contentContainerStyle={styles.messages}
          keyboardShouldPersistTaps="handled"
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            older === null ? undefined : (
              <Button
                label={t("messaging.loadOlder")}
                variant="tertiary"
                size="sm"
                loading={loadingOlder}
                onPress={() => void loadOlder()}
              />
            )
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <AppText variant="label">{t("messaging.noMessage")}</AppText>
              {current.canSend ? (
                <AppText variant="caption" tone="muted">
                  {t("messaging.start")}
                </AppText>
              ) : null}
            </View>
          }
          renderItem={({ item, index }) => {
            // Liste inversée (plus récent en bas) : le séparateur de jour précède le premier message de chaque jour.
            const older = messages[index + 1];
            const firstOfDay =
              older === undefined || dayKey(older.createdAt) !== dayKey(item.createdAt);
            const day = dayKind(item.createdAt);
            return (
              <View style={styles.cell}>
                {firstOfDay ? (
                  <AppText variant="caption" tone="muted" style={styles.day}>
                    {day === "today"
                      ? t("messaging.today")
                      : day === "yesterday"
                        ? t("messaging.yesterday")
                        : day}
                  </AppText>
                ) : null}
                <MessageBubble
                  message={item}
                  onOpen={() => void open(item)}
                  onReport={
                    item.mine || item.kind === "SYSTEM"
                      ? undefined
                      : () => setReportTarget({ type: "MESSAGE", id: item.id })
                  }
                />
              </View>
            );
          }}
        />
        {error === null ? null : (
          <AppText tone="danger" accessibilityRole="alert" style={styles.error}>
            {error}
          </AppText>
        )}
        {current.canSend ? (
          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
            <IconButton
              icon="paperclip"
              label={t("messaging.composer.attach")}
              variant="tinted"
              disabled={sending !== null}
              onPress={() => setAttachOpen(true)}
            />
            <TextInput
              keyboardAppearance={colorScheme}
              value={draft}
              onChangeText={setDraft}
              placeholder={t("messaging.composer.placeholder")}
              placeholderTextColor={colors.textTertiary}
              multiline
              maxLength={MESSAGE_MAX_LENGTH}
              accessibilityLabel={t("messaging.composer.placeholder")}
              style={[styles.input, inputFont]}
            />
            <IconButton
              icon="send"
              label={t("messaging.composer.send")}
              variant="tinted"
              active={ready}
              disabled={!ready || sending !== null}
              onPress={() => void sendText()}
            />
          </View>
        ) : (
          <View style={[styles.closed, { paddingBottom: Math.max(insets.bottom, spacing.ms) }]}>
            <Icon name="lock" size={18} color={colors.textSecondary} />
            <AppText tone="muted" style={styles.flex}>
              {t(CLOSED_NOTICES[current.closedReason ?? "UNAVAILABLE"])}
            </AppText>
            {current.closedReason === "BLOCKED" ? (
              <Button
                label={t("messaging.actions.unblock")}
                variant="secondary"
                size="sm"
                onPress={() => void act(() => api.unblock(token, conversationId), "unblocked")}
              />
            ) : null}
          </View>
        )}
        {sending === "file" ? (
          <View style={styles.uploading}>
            <Loading label={t("messaging.attachSheet.title")} />
          </View>
        ) : null}
      </KeyboardAvoidingView>

      <BottomSheet
        visible={actionsOpen}
        onClose={() => setActionsOpen(false)}
        title={t("messaging.actions.title")}
      >
        <View style={styles.sheet}>
          <Button
            label={
              current.archived ? t("messaging.actions.unarchive") : t("messaging.actions.archive")
            }
            variant="secondary"
            icon="archive"
            onPress={() =>
              void act(
                () => api.archive(token, conversationId, !current.archived),
                current.archived ? "unarchived" : "archived",
              )
            }
          />
          {current.blockedByMe ? (
            <Button
              label={t("messaging.actions.unblock")}
              variant="secondary"
              icon="ban"
              onPress={() => void act(() => api.unblock(token, conversationId), "unblocked")}
            />
          ) : (
            <Button
              label={t("messaging.actions.block")}
              variant="danger"
              icon="ban"
              onPress={confirmBlock}
            />
          )}
          <Button
            label={t("messaging.actions.report")}
            variant="danger"
            icon="flag"
            onPress={() => {
              setActionsOpen(false);
              setReportTarget({ type: "CONVERSATION", id: conversationId });
            }}
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={attachOpen}
        onClose={() => setAttachOpen(false)}
        title={t("messaging.attachSheet.title")}
      >
        <View style={styles.sheet}>
          <AppText tone="muted">{t("messaging.attachSheet.hint")}</AppText>
          <Button
            label={t("messaging.attachSheet.pdf")}
            variant="secondary"
            icon="fileText"
            onPress={() => void sendFile(pickPdf)}
          />
          <Button
            label={t("messaging.attachSheet.photo")}
            variant="secondary"
            icon="image"
            onPress={() => void sendFile(pickImage)}
          />
        </View>
      </BottomSheet>

      <ReportSheet
        visible={reportTarget !== null}
        onClose={() => setReportTarget(null)}
        target={reportTarget}
      />
    </SafeAreaView>
  );
}

/** Bulle d'un message : le mien à droite, l'autre partie à gauche, message système au centre. */
function MessageBubble({
  message,
  onOpen,
  onReport,
}: {
  message: Message;
  onOpen: () => void;
  onReport?: () => void;
}) {
  const { t } = useTranslation();
  if (message.kind === "SYSTEM" && message.system !== null) {
    const system = message.system;
    const text =
      system.event === "APPLICATION_STATUS"
        ? t("messaging.system.APPLICATION_STATUS", {
            status: system.status === null ? "" : t(`jobs.status.${system.status}`),
          })
        : system.event === "INVITATION_SENT"
          ? t(`messaging.system.INVITATION_SENT.${system.invitationKind ?? "APPLY"}`)
          : t("messaging.system.INVITATION_RESPONSE", {
              status:
                system.invitationStatus === null
                  ? ""
                  : t(`invitations.status.${system.invitationStatus}`).toLowerCase(),
            });
    return (
      <View style={styles.system}>
        <AppText variant="caption" tone="muted" style={styles.center}>
          {text} · {hourLabel(message.createdAt)}
        </AppText>
      </View>
    );
  }
  const size = message.attachment === null ? null : formatSize(message.attachment.sizeBytes);
  return (
    <View style={[styles.row, message.mine ? styles.rowMine : styles.rowTheirs]}>
      {/* Signalement par appui long (et action d'accessibilité) : aucun drapeau à côté de chaque message. */}
      <Pressable
        onLongPress={onReport}
        accessibilityHint={
          onReport === undefined ? undefined : t("messaging.actions.reportMessage")
        }
        accessibilityActions={
          onReport === undefined
            ? undefined
            : [{ name: "report", label: t("messaging.actions.reportMessage") }]
        }
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "report") onReport?.();
        }}
        style={[styles.bubble, message.mine ? styles.mine : styles.theirs]}
      >
        {message.attachment === null || size === null ? (
          <AppText style={message.mine ? styles.mineText : undefined}>{message.body}</AppText>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t("messaging.open")} ${message.attachment.filename}`}
            onPress={onOpen}
            style={styles.file}
          >
            <Icon
              name={message.attachment.mimeType === "application/pdf" ? "fileText" : "image"}
              size={22}
              color={message.mine ? colors.onPrimary : colors.primary}
            />
            <View style={styles.flex}>
              <AppText
                variant="label"
                numberOfLines={1}
                style={message.mine ? styles.mineText : undefined}
              >
                {message.attachment.filename}
              </AppText>
              <AppText variant="caption" style={message.mine ? styles.mineMuted : styles.muted}>
                {t(`messaging.size.${size.unit}`, { value: size.value })} · {t("messaging.open")}
              </AppText>
            </View>
          </Pressable>
        )}
        <AppText
          variant="caption"
          style={[styles.time, message.mine ? styles.mineMuted : styles.muted]}
        >
          {hourLabel(message.createdAt)}
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  center: {
    textAlign: "center",
  },
  context: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.ml,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  messages: {
    padding: spacing.ml,
    gap: spacing.sm,
  },
  empty: {
    alignItems: "center",
    gap: spacing.xs,
    paddingVertical: spacing.xl,
    // Liste inversée : contenu remis à l'endroit.
    transform: [{ scaleY: -1 }],
  },
  cell: {
    gap: spacing.sm,
  },
  day: {
    alignSelf: "center",
    marginVertical: spacing.sm,
    fontWeight: "600",
  },
  system: {
    alignSelf: "center",
    maxWidth: "90%",
    paddingHorizontal: spacing.ms,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  rowMine: {
    justifyContent: "flex-end",
  },
  rowTheirs: {
    justifyContent: "flex-start",
  },
  bubble: {
    maxWidth: "80%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.lg,
    gap: 2,
  },
  // Coin « pointe » du côté de l'expéditeur, en propriétés logiques (juste aussi en arabe, de droite à gauche).
  mine: {
    backgroundColor: colors.primary,
    borderBottomEndRadius: 6,
  },
  theirs: {
    backgroundColor: colors.surfaceMuted,
    borderBottomStartRadius: 6,
  },
  mineText: {
    color: colors.onPrimary,
  },
  mineMuted: {
    color: colors.onPrimary,
    opacity: 0.75,
  },
  muted: {
    color: colors.textSecondary,
  },
  time: {
    alignSelf: "flex-end",
  },
  file: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minWidth: 180,
  },
  error: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.xs,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    paddingHorizontal: spacing.ms,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    paddingHorizontal: spacing.md,
    paddingTop: 11,
    paddingBottom: 11,
    // Zone de saisie des messages : champ rempli et arrondi, comme dans les messageries modernes.
    borderRadius: 22,
    backgroundColor: colors.surfaceMuted,
    color: colors.text,
    fontSize: 16,
  },
  closed: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.ml,
    paddingTop: spacing.ms,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  uploading: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 90,
    alignItems: "center",
  },
  sheet: {
    gap: spacing.sm,
  },
});
