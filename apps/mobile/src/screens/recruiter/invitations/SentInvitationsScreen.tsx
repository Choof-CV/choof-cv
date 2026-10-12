import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Button, Card } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  describeInvitationError,
  type InvitationErrorKey,
  invitationsApi,
  invitationStatusKey,
  markInvitationsChanged,
  type RecruiterInvitation,
} from "../../../services/invitations/index.ts";
import { formatDate } from "../../../services/jobs/index.ts";
import { colors } from "../../../theme/tokens.ts";
import { useOpenConversation } from "../../messaging/MessagingParts.tsx";
import {
  InterviewFacts,
  TextBlock,
  useRefreshOnInvitationChanges,
} from "../../candidate/invitations/InvitationParts.tsx";
import {
  jobStyles,
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../../candidate/jobs/JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterInvitations">;
const keyOf = (invitation: RecruiterInvitation) => invitation.id;

/**
 * Invitations envoyées par l'entreprise (Lot 3.I) : toutes, ou celles d'une candidature reçue. Type, candidat (nom
 * seulement, s'il est encore visible), offre, statut, entretien, réponse ; annulation d'une invitation en attente.
 */
export function SentInvitationsScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const applicationId = route.params?.applicationId;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<InvitationErrorKey | null>(null);
  const conversation = useOpenConversation();
  const fetchPage = useCallback(
    (cursor: string | null) => invitationsApi.sent(token, { applicationId, cursor }),
    [token, applicationId],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetchPage, keyOf, onSessionExpired);
  useRefreshOnInvitationChanges(refresh);

  const cancel = async (invitation: RecruiterInvitation) => {
    setBusy(invitation.id);
    setError(null);
    const result = await invitationsApi.cancel(token, invitation.id);
    setBusy(null);
    if (!result.ok) {
      const view = describeInvitationError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setError(view.key);
      return;
    }
    markInvitationsChanged();
    await refresh();
  };
  const confirmCancel = (invitation: RecruiterInvitation) =>
    Alert.alert(t("invitations.cancelConfirm"), undefined, [
      { text: t("invitations.back"), style: "cancel" },
      { text: t("invitations.confirm"), onPress: () => void cancel(invitation) },
    ]);

  return (
    <SafeAreaView style={styles.safeArea} edges={["left", "right"]}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <Card title={t(`invitations.kinds.${item.kind}`)}>
            <AppText variant="label">
              {item.candidate === null
                ? t("invitations.candidateHidden")
                : `${item.candidate.firstName} ${item.candidate.lastName}`}
            </AppText>
            <AppText>{item.job.title}</AppText>
            <AppText tone={item.status === "PENDING" ? "default" : "muted"}>
              {t("invitations.statusLine", {
                status: t(invitationStatusKey(item.kind, item.status)),
              })}
            </AppText>
            <AppText variant="caption" tone="muted">
              {t("invitations.sentOn", { date: formatDate(item.createdAt) })}
            </AppText>
            {item.interview === null ? null : <InterviewFacts interview={item.interview} />}
            {item.interview?.mode === "VIDEO" && item.status === "ACCEPTED" ? (
              <Button
                label={t("live.join")}
                icon="video"
                onPress={() =>
                  navigation.navigate("LiveCall", {
                    source: { kind: "interview", role: "RECRUITER", invitationId: item.id },
                  })
                }
              />
            ) : null}
            {item.message === null ? null : (
              <TextBlock
                label={
                  item.kind === "INFO_REQUEST"
                    ? t("invitations.question")
                    : t("invitations.sentMessage")
                }
                text={item.message}
              />
            )}
            {item.answer === null ? null : (
              <TextBlock label={t("invitations.answerOf")} text={item.answer} />
            )}
            <View style={jobStyles.actions}>
              {/* Messagerie (§9.1) : invitation en cours ; l'API contrôle la relation et le blocage. */}
              {item.status === "PENDING" || item.status === "ACCEPTED" ? (
                <Button
                  label={t("messaging.writeToCandidate")}
                  icon="message"
                  loading={conversation.opening}
                  onPress={() => void conversation.open({ invitationId: item.id })}
                />
              ) : null}
              {item.canCancel ? (
                <Button
                  label={t("invitations.cancel")}
                  variant="secondary"
                  loading={busy === item.id}
                  disabled={busy !== null}
                  onPress={() => confirmCancel(item)}
                />
              ) : null}
              {item.candidate?.videoCvId == null ? null : (
                <Button
                  label={t("invitations.viewProfile")}
                  variant="secondary"
                  onPress={() =>
                    navigation.navigate("RecruiterCandidateDetail", {
                      videoCvId: item.candidate?.videoCvId ?? "",
                    })
                  }
                />
              )}
              {item.applicationId === null || applicationId !== undefined ? null : (
                <Button
                  label={t("invitations.viewApplication")}
                  variant="secondary"
                  onPress={() =>
                    navigation.navigate("RecruiterApplicationDetail", {
                      applicationId: item.applicationId ?? "",
                    })
                  }
                />
              )}
            </View>
          </Card>
        )}
        ListHeaderComponent={
          <View style={jobStyles.header}>
            {error === null ? null : (
              <AppText tone="danger" accessibilityRole="alert">
                {t(error)}
              </AppText>
            )}
            {conversation.error === null ? null : (
              <AppText tone="danger" accessibilityRole="alert">
                {conversation.error}
              </AppText>
            )}
            <ListStatus
              state={state}
              loadingLabel={t("invitations.loading")}
              emptyLabel={t("invitations.sentEmpty")}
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
        contentContainerStyle={jobStyles.list}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
