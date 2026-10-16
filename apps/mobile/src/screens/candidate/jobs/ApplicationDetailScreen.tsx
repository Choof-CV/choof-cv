import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { AppText, Button, Card, ErrorState, Loading, Screen } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import { formatFileSize } from "../../../services/candidateMedia/index.ts";
import {
  type ApplicationDetail,
  canWithdrawApplication,
  describeJobsError,
  formatDate,
  jobsApi,
  type JobsErrorView,
  markJobsChanged,
} from "../../../services/jobs/index.ts";
import { formatDuration } from "../../../services/videoCv/index.ts";
import { useOpenConversation } from "../../messaging/MessagingParts.tsx";
import { Fact, jobStyles, useCandidateSession } from "./JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "ApplicationDetail">;
type Load =
  | { status: "loading" }
  | { status: "error"; error: JobsErrorView }
  | { status: "ready"; application: ApplicationDetail };
type Message = { key: "jobs.applications.withdrawn" | JobsErrorView["key"]; ok: boolean };

/**
 * Détail d'une candidature : offre, statut et historique, CV vidéo et CV PDF envoyés (tels qu'au moment de la
 * candidature), retrait tant qu'aucune décision finale n'est prise.
 */
export function ApplicationDetailScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { applicationId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const conversation = useOpenConversation();

  const fail = useCallback(
    (error: Parameters<typeof describeJobsError>[0]) => {
      const view = describeJobsError(error);
      if (view.sessionExpired) onSessionExpired();
      return view;
    },
    [onSessionExpired],
  );

  const fetchApplication = useCallback(async () => {
    setLoad({ status: "loading" });
    const result = await jobsApi.application(token, applicationId);
    setLoad(
      result.ok
        ? { status: "ready", application: result.data.application }
        : { status: "error", error: fail(result.error) },
    );
  }, [token, applicationId, fail]);

  useEffect(() => {
    void fetchApplication();
  }, [fetchApplication]);

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.error.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchApplication()}
        />
      </Screen>
    );
  }
  const { application } = load;

  const withdraw = async () => {
    setBusy(true);
    setMessage(null);
    const result = await jobsApi.withdraw(token, application.id);
    setBusy(false);
    if (!result.ok) {
      setMessage({ key: fail(result.error).key, ok: false });
      return;
    }
    markJobsChanged();
    setLoad({ status: "ready", application: result.data.application });
    setMessage({ key: "jobs.applications.withdrawn", ok: true });
  };
  const confirmWithdraw = () =>
    Alert.alert(t("jobs.applications.withdrawTitle"), t("jobs.applications.withdrawMessage"), [
      { text: t("sections.cancel"), style: "cancel" },
      {
        text: t("jobs.applications.withdrawConfirm"),
        style: "destructive",
        onPress: () => void withdraw(),
      },
    ]);

  const final = application.status === "HIRED" || application.status === "REJECTED";
  return (
    <Screen>
      <Card title={application.job.title}>
        <AppText variant="label">{application.job.company.name}</AppText>
        <AppText variant="caption" tone="muted">
          {t("jobs.applications.sentOn", { date: formatDate(application.createdAt) })}
        </AppText>
        {application.job.availability === "OPEN" ? null : (
          <AppText variant="caption" tone="muted">
            {t(`jobs.availability.${application.job.availability}`)}
          </AppText>
        )}
        <Button
          label={t("jobs.applications.viewJob")}
          variant="secondary"
          onPress={() => navigation.navigate("JobDetail", { jobId: application.job.id })}
        />
        {/* Messagerie (§9.1) : sur SA candidature non retirée ; l'API contrôle la relation et le blocage. */}
        {application.status === "WITHDRAWN" ? null : (
          <Button
            label={t("messaging.writeToCompany")}
            icon="message"
            loading={conversation.opening}
            onPress={() => void conversation.open({ applicationId: application.id })}
          />
        )}
        {conversation.error === null ? null : (
          <AppText tone="danger" accessibilityRole="alert">
            {conversation.error}
          </AppText>
        )}
      </Card>

      <Card title={t("jobs.applications.status")}>
        <AppText variant="subtitle">{t(`jobs.status.${application.status}`)}</AppText>
        <AppText variant="label">{t("jobs.applications.history")}</AppText>
        {application.history.map((entry, index) => (
          <AppText key={`${entry.to}-${String(index)}`} tone="muted">
            {t("jobs.applications.historyEntry", {
              status: t(`jobs.status.${entry.to}`),
              date: formatDate(entry.at),
            })}
          </AppText>
        ))}
        {canWithdrawApplication(application) ? (
          <Button
            label={t("jobs.applications.withdraw")}
            variant="secondary"
            loading={busy}
            onPress={confirmWithdraw}
          />
        ) : null}
        {final ? <AppText tone="muted">{t("jobs.applications.final")}</AppText> : null}
        {message === null ? null : (
          <AppText
            tone={message.ok ? "success" : "danger"}
            accessibilityRole={message.ok ? undefined : "alert"}
            accessibilityLiveRegion="polite"
          >
            {t(message.key)}
          </AppText>
        )}
      </Card>

      <Card>
        <View style={jobStyles.block}>
          <Fact
            label={t("jobs.applications.video")}
            value={`${application.videoCv.title} (${formatDuration(application.videoCv.durationMs)})`}
          />
          {application.videoCv.id === null ? (
            <AppText variant="caption" tone="muted">
              {t("jobs.applications.videoDeleted")}
            </AppText>
          ) : null}
          {application.cv === null ? (
            <Fact label={t("jobs.applications.cv")} value={t("jobs.applications.cvNone")} />
          ) : (
            <Fact
              label={t("jobs.applications.cv")}
              value={`${application.cv.filename} (${sizeLabel(t, application.cv.sizeBytes)})`}
            />
          )}
        </View>
      </Card>
    </Screen>
  );
}

/** Signature réduite de la traduction (évite une instanciation de types trop profonde). */
type SizeTranslate = (key: "media.size.kb" | "media.size.mb", options: { value: string }) => string;

function sizeLabel(t: SizeTranslate, bytes: number): string {
  const size = formatFileSize(bytes);
  return t(size.key, { value: size.value });
}
