import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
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
  applyInvitationInput,
  describeInvitationError,
  type InvitationErrorKey,
  invitableJobs,
  invitationsApi,
  markInvitationsChanged,
} from "../../../services/invitations/index.ts";
import { recruiterApi, type RecruiterJob } from "../../../services/recruiter/index.ts";
import { jobStyles, useCandidateSession } from "../../candidate/jobs/JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "InviteToApply">;
type Load =
  | { status: "loading" }
  | { status: "error"; key: InvitationErrorKey }
  | { status: "ready"; jobs: RecruiterJob[] };

/**
 * Inviter un candidat du fil à postuler (Lot 3.I, CDC §7.2) : choix d'une offre OUVERTE de l'entreprise, mot
 * facultatif. Le candidat est désigné par son CV vidéo publié ; aucun identifiant de compte n'est envoyé.
 */
export function InviteToApplyScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { videoCvId, name } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [jobId, setJobId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<InvitationErrorKey | null>(null);
  const [sent, setSent] = useState(false);

  const fail = useCallback(
    (apiError: Parameters<typeof describeInvitationError>[0]) => {
      const view = describeInvitationError(apiError);
      if (view.sessionExpired) onSessionExpired();
      return view.key;
    },
    [onSessionExpired],
  );

  const fetchJobs = useCallback(async () => {
    setLoad({ status: "loading" });
    const result = await recruiterApi.jobs(token, { status: "PUBLISHED" });
    setLoad(
      result.ok
        ? { status: "ready", jobs: invitableJobs(result.data.items) }
        : { status: "error", key: fail(result.error) },
    );
  }, [token, fail]);

  useEffect(() => {
    void fetchJobs();
  }, [fetchJobs]);

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchJobs()}
        />
      </Screen>
    );
  }

  const send = async () => {
    if (jobId === null) return;
    setSending(true);
    setError(null);
    const result = await invitationsApi.inviteToApply(
      token,
      applyInvitationInput(videoCvId, jobId, text),
    );
    setSending(false);
    if (!result.ok) {
      setError(fail(result.error));
      return;
    }
    markInvitationsChanged();
    setSent(true);
  };

  if (sent) {
    return (
      <Screen>
        <Card title={t("invitations.invite.sent")}>
          <AppText>{t("invitations.invite.candidate", { name })}</AppText>
          <View style={jobStyles.actions}>
            <Button
              label={t("invitations.sentLink")}
              onPress={() => navigation.replace("RecruiterInvitations", {})}
            />
            <Button
              label={t("invitations.back")}
              variant="secondary"
              onPress={() => navigation.goBack()}
            />
          </View>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Card title={t("invitations.invite.action")}>
        <AppText variant="label">{t("invitations.invite.candidate", { name })}</AppText>
        <AppText variant="label">{t("invitations.invite.chooseJob")}</AppText>
        {load.jobs.length === 0 ? (
          <AppText tone="muted">{t("invitations.invite.noOpenJobs")}</AppText>
        ) : (
          <View style={jobStyles.actions}>
            {load.jobs.map((job) => (
              <Button
                key={job.id}
                label={job.title}
                variant="secondary"
                selected={job.id === jobId}
                onPress={() => setJobId(job.id)}
              />
            ))}
          </View>
        )}
        <Input
          label={t("invitations.invite.message")}
          value={text}
          onChangeText={setText}
          multiline
          maxLength={1000}
        />
        {error === null ? null : (
          <AppText tone="danger" accessibilityRole="alert">
            {t(error)}
          </AppText>
        )}
        <Button
          label={t("invitations.invite.send")}
          loading={sending}
          disabled={jobId === null || sending}
          onPress={() => void send()}
        />
      </Card>
    </Screen>
  );
}
