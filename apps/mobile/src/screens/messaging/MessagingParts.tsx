import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  BottomSheet,
  Button,
  Input,
  OptionChip,
  OptionGroup,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  type Conversation,
  describeMessagingError,
  type MessagingApi,
  messagingApis,
  type OpenInput,
  REPORT_CATEGORIES,
  type ReportCategory,
  type ReportTarget,
} from "../../services/messaging/index.ts";
import { useSession } from "../../state/SessionProvider.tsx";
import { spacing } from "../../theme/tokens.ts";

/** Messagerie de l'espace du compte connecté : API du rôle, jeton, expiration de session. */
export function useMessagingSession(): {
  api: MessagingApi;
  token: string;
  role: "CANDIDATE" | "RECRUITER";
  onSessionExpired: () => void;
} {
  const { state, signOut } = useSession();
  const role = state.status === "signedIn" ? state.user.role : "CANDIDATE";
  const onSessionExpired = useCallback(() => {
    void signOut("expired");
  }, [signOut]);
  return {
    api: messagingApis[role],
    token: state.status === "signedIn" ? state.token : "",
    role,
    onSessionExpired,
  };
}

/**
 * Ouvre (ou retrouve) la conversation d'une relation légitime — candidature, invitation — puis l'affiche. L'API
 * décide : relation, blocage, limites ; l'erreur est renvoyée déjà traduite.
 */
export function useOpenConversation(): {
  open: (input: OpenInput) => Promise<void>;
  opening: boolean;
  error: string | null;
} {
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { api, token, onSessionExpired } = useMessagingSession();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = useCallback(
    async (input: OpenInput) => {
      setOpening(true);
      setError(null);
      const result = await api.open(token, input);
      setOpening(false);
      if (!result.ok) {
        const view = describeMessagingError(result.error);
        if (view.sessionExpired) onSessionExpired();
        setError(t(view.key, view.params));
        return;
      }
      navigation.navigate("Conversation", { conversationId: result.data.conversation.id });
    },
    [api, token, onSessionExpired, navigation, t],
  );
  return { open, opening, error };
}

/** Nom affiché de l'autre partie (entreprise, ou candidat ; « candidature retirée » sans nom). */
export function counterpartName(
  conversation: Pick<Conversation, "counterpart">,
  t: (key: "messaging.withdrawnCandidate") => string,
): string {
  return conversation.counterpart.name ?? t("messaging.withdrawnCandidate");
}

/** Heure du jour (« 14:05 ») ou date courte (« 03/10 ») selon l'ancienneté. */
export function timeLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay
    ? `${pad(date.getHours())}:${pad(date.getMinutes())}`
    : `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

/**
 * Signalement (§9.1, §10) : motif, précisions ; enregistré par l'API avec une preuve figée. Succès annoncé
 * seulement après la réponse de l'API.
 */
export function ReportSheet({
  visible,
  onClose,
  target,
}: {
  visible: boolean;
  onClose: () => void;
  target: { type: ReportTarget; id: string } | null;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { api, token, onSessionExpired } = useMessagingSession();
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setCategory(null);
    setDescription("");
    setError(null);
    onClose();
  };
  const text = description.trim();
  const ready = category !== null && (category !== "OTHER" || text !== "") && target !== null;

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const result = await api.report(token, {
      targetType: target.type,
      targetId: target.id,
      category,
      description: text === "" ? null : text,
    });
    setBusy(false);
    if (!result.ok) {
      const view = describeMessagingError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setError(t(view.key, view.params));
      return;
    }
    showToast(t("messaging.toasts.reported"));
    close();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title={t("messaging.report.title")}
      footer={
        <Button
          label={t("messaging.report.submit")}
          variant="danger"
          loading={busy}
          disabled={!ready}
          onPress={() => void submit()}
        />
      }
    >
      <View style={styles.body}>
        <AppText tone="muted">{t("messaging.report.intro")}</AppText>
        <AppText variant="label">{t("messaging.report.category")}</AppText>
        <OptionGroup>
          {REPORT_CATEGORIES.map((value) => (
            <OptionChip
              key={value}
              label={t(`messaging.report.categories.${value}`)}
              selected={category === value}
              onPress={() => setCategory(value)}
            />
          ))}
        </OptionGroup>
        <Input
          label={
            category === "OTHER"
              ? t("messaging.report.descriptionRequired")
              : t("messaging.report.description")
          }
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={1000}
        />
        {error === null ? null : (
          <AppText tone="danger" accessibilityRole="alert">
            {error}
          </AppText>
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.ms,
  },
});
