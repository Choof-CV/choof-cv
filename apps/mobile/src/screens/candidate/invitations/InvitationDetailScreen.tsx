import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  Screen,
} from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  type CandidateInvitation,
  describeInvitationError,
  type InvitationErrorKey,
  invitationsApi,
  invitationStatusKey,
  markInvitationsChanged,
} from "../../../services/invitations/index.ts";
import { formatDate } from "../../../services/jobs/index.ts";
import { jobStyles, useCandidateSession } from "../jobs/JobParts.tsx";
import { InterviewFacts, TextBlock } from "./InvitationParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "InvitationDetail">;
type Load =
  | { status: "loading" }
  | { status: "error"; key: InvitationErrorKey }
  | { status: "ready"; invitation: CandidateInvitation };
type Message = {
  key:
    InvitationErrorKey | "invitations.accepted" | "invitations.declined" | "invitations.answered";
  ok: boolean;
};

/**
 * Invitation reçue (Lot 3.I) : entreprise et offre, message, entretien (présentiel ou téléphone), question. Le
 * candidat accepte ou refuse (postuler, entretien), répond une fois (demande d'information) ; une invitation à
 * postuler acceptée ouvre le parcours de candidature du Lot 3.F.
 */
export function InvitationDetailScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { invitationId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState<"accept" | "decline" | "answer" | null>(null);
  const [answer, setAnswer] = useState("");
  const [message, setMessage] = useState<Message | null>(null);

  const fail = useCallback(
    (error: Parameters<typeof describeInvitationError>[0]) => {
      const view = describeInvitationError(error);
      if (view.sessionExpired) onSessionExpired();
      return view.key;
    },
    [onSessionExpired],
  );

  const fetchInvitation = useCallback(async () => {
    const result = await invitationsApi.get(token, invitationId);
    setLoad(
      result.ok
        ? { status: "ready", invitation: result.data.invitation }
        : { status: "error", key: fail(result.error) },
    );
  }, [token, invitationId, fail]);

  // Rechargée à chaque affichage : statut à jour après une candidature envoyée depuis cet écran.
  useFocusEffect(
    useCallback(() => {
      void fetchInvitation();
    }, [fetchInvitation]),
  );

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => {
            setLoad({ status: "loading" });
            void fetchInvitation();
          }}
        />
      </Screen>
    );
  }
  const { invitation } = load;

  const act = async (action: "accept" | "decline" | "answer") => {
    setBusy(action);
    setMessage(null);
    const result =
      action === "answer"
        ? await invitationsApi.answer(token, invitation.id, answer)
        : action === "accept"
          ? await invitationsApi.accept(token, invitation.id)
          : await invitationsApi.decline(token, invitation.id);
    setBusy(null);
    if (!result.ok) {
      setMessage({ key: fail(result.error), ok: false });
      return;
    }
    markInvitationsChanged();
    setLoad({ status: "ready", invitation: result.data.invitation });
    setMessage({
      key:
        action === "answer"
          ? "invitations.answered"
          : action === "accept"
            ? "invitations.accepted"
            : "invitations.declined",
      ok: true,
    });
  };
  const confirm = (action: "accept" | "decline") =>
    Alert.alert(
      action === "accept" ? t("invitations.acceptConfirm") : t("invitations.declineConfirm"),
      undefined,
      [
        { text: t("invitations.back"), style: "cancel" },
        { text: t("invitations.confirm"), onPress: () => void act(action) },
      ],
    );

  return (
    <Screen>
      <Card title={t(`invitations.kinds.${invitation.kind}`)}>
        <AppText variant="subtitle">{invitation.job.title}</AppText>
        <AppText variant="label">{invitation.job.company.name}</AppText>
        <AppText>
          {t("invitations.statusLine", {
            status: t(invitationStatusKey(invitation.kind, invitation.status)),
          })}
        </AppText>
        <AppText variant="caption" tone="muted">
          {t("invitations.receivedOn", { date: formatDate(invitation.createdAt) })}
        </AppText>
        {invitation.interview === null ? null : <InterviewFacts interview={invitation.interview} />}
        {invitation.interview?.mode === "VIDEO" && invitation.status === "ACCEPTED" ? (
          <Button
            label={t("live.join")}
            icon="video"
            onPress={() =>
              navigation.navigate("LiveCall", {
                source: { kind: "interview", role: "CANDIDATE", invitationId: invitation.id },
              })
            }
          />
        ) : null}
        {invitation.message === null ? null : (
          <TextBlock
            label={
              invitation.kind === "INFO_REQUEST"
                ? t("invitations.question")
                : t("invitations.message")
            }
            text={invitation.message}
          />
        )}
        {invitation.answer === null ? null : (
          <TextBlock label={t("invitations.answer")} text={invitation.answer} />
        )}
      </Card>

      {invitation.canAccept || invitation.canDecline ? (
        <Card>
          <View style={jobStyles.actions}>
            <Button
              label={t("invitations.accept")}
              loading={busy === "accept"}
              disabled={busy !== null}
              onPress={() => confirm("accept")}
            />
            <Button
              label={t("invitations.decline")}
              variant="secondary"
              loading={busy === "decline"}
              disabled={busy !== null}
              onPress={() => confirm("decline")}
            />
          </View>
        </Card>
      ) : null}

      {invitation.canAnswer ? (
        <Card title={t("invitations.answer")}>
          <AppText variant="caption" tone="muted">
            {t("invitations.answerHint")}
          </AppText>
          <Input
            label={t("invitations.answer")}
            value={answer}
            onChangeText={setAnswer}
            multiline
            maxLength={2000}
          />
          <Button
            label={t("invitations.sendAnswer")}
            loading={busy === "answer"}
            disabled={busy !== null || answer.trim() === ""}
            onPress={() => void act("answer")}
          />
        </Card>
      ) : null}

      {invitation.canApply ? (
        <Card>
          <AppText>{t("invitations.applyHint")}</AppText>
          <Button
            label={t("invitations.apply")}
            onPress={() => navigation.navigate("Apply", { jobId: invitation.job.id })}
          />
        </Card>
      ) : null}

      {message === null ? null : (
        <AppText
          tone={message.ok ? "success" : "danger"}
          accessibilityRole={message.ok ? undefined : "alert"}
          accessibilityLiveRegion="polite"
        >
          {t(message.key)}
        </AppText>
      )}

      <View style={jobStyles.actions}>
        <Button
          label={t("invitations.viewJob")}
          variant="secondary"
          onPress={() => navigation.navigate("JobDetail", { jobId: invitation.job.id })}
        />
        {invitation.applicationId === null ? null : (
          <Button
            label={t("invitations.viewApplication")}
            variant="secondary"
            onPress={() =>
              navigation.navigate("ApplicationDetail", {
                applicationId: invitation.applicationId ?? "",
              })
            }
          />
        )}
      </View>
    </Screen>
  );
}
