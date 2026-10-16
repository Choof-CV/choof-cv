import { showConfirmation } from "../../services/confirmation.ts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Card, ErrorState, Loading, Screen } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { formatCalendarDate, formatDate } from "../../services/jobs/index.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import {
  describeRecruiterError,
  JOB_TRANSITION_ORDER,
  jobActions,
  type JobTransition,
  markRecruiterChanged,
  recruiterApi,
  recruiterChangeVersion,
  type RecruiterErrorKey,
  type RecruiterJob,
  transitionAllowed,
} from "../../services/recruiter/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import {
  experienceText,
  Fact,
  jobStyles,
  useCandidateSession,
} from "../candidate/jobs/JobParts.tsx";
import { openPrivateFile } from "./recruiterDevice.ts";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterJobDetail">;
type Load =
  | { status: "loading" }
  | { status: "error"; key: RecruiterErrorKey }
  | { status: "ready"; job: RecruiterJob };
type Message = {
  key:
    | RecruiterErrorKey
    | "recruiter.job.done"
    | "recruiter.job.duplicated"
    | "recruiter.job.exportFailed";
  ok: boolean;
};

/**
 * Offre de l'entreprise (CDC §7.4) : informations, statut, publication, pause, reprise, clôture, archivage,
 * duplication, modification, candidatures reçues et export.
 */
export function RecruiterJobDetailScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { jobId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const loadedVersion = useRef(recruiterChangeVersion());

  const fail = useCallback(
    (error: Parameters<typeof describeRecruiterError>[0]) => {
      const view = describeRecruiterError(error);
      if (view.sessionExpired) onSessionExpired();
      return view.key;
    },
    [onSessionExpired],
  );

  const fetchJob = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoad({ status: "loading" });
      loadedVersion.current = recruiterChangeVersion();
      const result = await recruiterApi.job(token, jobId);
      setLoad(
        result.ok
          ? { status: "ready", job: result.data.job }
          : { status: "error", key: fail(result.error) },
      );
    },
    [token, jobId, fail],
  );

  useEffect(() => {
    void fetchJob();
  }, [fetchJob]);
  useEffect(
    () =>
      navigation.addListener("focus", () => {
        if (recruiterChangeVersion() !== loadedVersion.current) void fetchJob(true);
      }),
    [navigation, fetchJob],
  );

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchJob()}
        />
      </Screen>
    );
  }
  const { job } = load;
  const actions = jobActions(job);

  const run = async (transition: JobTransition) => {
    setBusy(transition);
    setMessage(null);
    const result = await recruiterApi.transition(token, job.id, transition);
    setBusy(null);
    if (!result.ok) {
      setMessage({ key: fail(result.error), ok: false });
      return;
    }
    markRecruiterChanged();
    setLoad({ status: "ready", job: result.data.job });
    setMessage({ key: "recruiter.job.done", ok: true });
  };
  const confirm = (transition: JobTransition) =>
    showConfirmation(t(`recruiter.job.confirm.${transition}`), t("recruiter.job.confirmMessage"), [
      { text: t("sections.cancel"), style: "cancel" },
      { text: t(`recruiter.job.actions.${transition}`), onPress: () => void run(transition) },
    ]);

  const duplicate = async () => {
    setBusy("duplicate");
    setMessage(null);
    const result = await recruiterApi.duplicate(token, job.id);
    setBusy(null);
    if (!result.ok) {
      setMessage({ key: fail(result.error), ok: false });
      return;
    }
    markRecruiterChanged();
    navigation.push("RecruiterJobDetail", { jobId: result.data.job.id });
  };

  const exportCsv = async () => {
    const url = recruiterApi.exportUrl(job.id);
    if (url === null) return;
    setBusy("export");
    setMessage(null);
    try {
      const opened = await openPrivateFile(url, token, {
        name: "candidatures-choofcv.csv",
        mimeType: "text/csv",
        uti: "public.comma-separated-values-text",
      });
      if (!opened) setMessage({ key: "recruiter.job.exportFailed", ok: false });
    } catch {
      setMessage({ key: "recruiter.job.exportFailed", ok: false });
    } finally {
      setBusy(null);
    }
  };

  const label = (ref: { labelFr: string; labelAr: string } | null) =>
    ref === null ? t("jobs.detail.notSpecified") : referentialLabel(ref, language);

  return (
    <Screen>
      {job.removal === null ? null : (
        <Card title={t("recruiter.job.removedTitle")} icon="ban">
          <AppText>{t("recruiter.job.removedReason", { reason: job.removal.reason })}</AppText>
        </Card>
      )}
      <Card title={job.title}>
        <AppText variant="label" tone={job.open ? "success" : "default"}>
          {t(`recruiter.jobs.status.${job.status}`)}
          {job.status === "PUBLISHED" && !job.open ? ` · ${t("recruiter.jobs.expired")}` : ""}
        </AppText>
        {job.missingForPublication.length === 0 || job.status !== "DRAFT" ? null : (
          <AppText tone="muted">
            {t("recruiter.job.missing", {
              fields: job.missingForPublication
                .map((field) => t(`recruiter.job.fields.${field}`))
                .join(", "),
            })}
          </AppText>
        )}
        <View style={jobStyles.actions}>
          {JOB_TRANSITION_ORDER.filter((transition) => transitionAllowed(job, transition)).map(
            (transition) => (
              <Button
                key={transition}
                label={t(`recruiter.job.actions.${transition}`)}
                variant={
                  transition === "publish" || transition === "resume" ? "primary" : "secondary"
                }
                loading={busy === transition}
                disabled={busy !== null}
                onPress={() => confirm(transition)}
              />
            ),
          )}
          {actions.canEdit ? (
            <Button
              label={t("recruiter.job.actions.edit")}
              variant="secondary"
              disabled={busy !== null}
              onPress={() => navigation.navigate("RecruiterJobEditor", { jobId: job.id })}
            />
          ) : null}
          <Button
            label={t("recruiter.job.actions.duplicate")}
            variant="secondary"
            loading={busy === "duplicate"}
            disabled={busy !== null}
            onPress={() => void duplicate()}
          />
        </View>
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

      <Card title={t("recruiter.job.applications")}>
        <AppText>
          {t("recruiter.jobs.applicationsCount", {
            total: job.applications.total,
            unread: job.applications.byStatus.SENT,
          })}
        </AppText>
        <View style={jobStyles.actions}>
          <Button
            label={t("recruiter.job.viewApplications")}
            onPress={() =>
              navigation.navigate("ReceivedApplications", { jobId: job.id, title: job.title })
            }
          />
          <Button
            label={t("recruiter.job.export")}
            variant="secondary"
            loading={busy === "export"}
            disabled={busy !== null || job.applications.total === 0}
            onPress={() => void exportCsv()}
          />
        </View>
      </Card>

      <Card>
        <Fact label={t("jobs.detail.occupation")} value={label(job.occupation)} />
        <Fact label={t("jobs.detail.location")} value={label(job.city)} />
        <Fact label={t("jobs.detail.contract")} value={label(job.contractType)} />
        <Fact
          label={t("jobs.detail.experience")}
          value={experienceText(t, job.minExperienceYears)}
        />
        <Fact
          label={t("jobs.detail.remote")}
          value={job.remotePossible ? t("jobs.detail.remoteYes") : t("jobs.detail.remoteNo")}
        />
        <Fact
          label={t("jobs.detail.mobility")}
          value={job.requiresMobility ? t("jobs.detail.mobilityYes") : t("jobs.detail.mobilityNo")}
        />
        <Fact
          label={t("jobs.detail.startDate")}
          value={
            job.startDate === null
              ? t("jobs.detail.notSpecified")
              : formatCalendarDate(job.startDate)
          }
        />
        <Fact label={t("jobs.detail.educationLevel")} value={label(job.educationLevel)} />
        {job.closesAt === null ? null : (
          <AppText tone="muted">
            {t("jobs.detail.closes", { date: formatDate(job.closesAt) })}
          </AppText>
        )}
        {job.publishedAt === null ? null : (
          <AppText tone="muted">
            {t("jobs.detail.published", { date: formatDate(job.publishedAt) })}
          </AppText>
        )}
      </Card>
      <Card title={t("jobs.detail.description")}>
        <AppText>{job.description}</AppText>
      </Card>
      {job.missions === null ? null : (
        <Card title={t("jobs.detail.missions")}>
          <AppText>{job.missions}</AppText>
        </Card>
      )}
      <Card title={t("jobs.detail.skills")}>
        {job.skills.length === 0 ? (
          <AppText tone="muted">{t("jobs.detail.criteriaNone")}</AppText>
        ) : (
          job.skills.map((skill) => (
            <AppText key={skill.id}>
              {`${referentialLabel(skill, language)} (${skill.required ? t("jobs.detail.required") : t("jobs.detail.preferred")})`}
            </AppText>
          ))
        )}
      </Card>
      <Card title={t("jobs.detail.languages")}>
        {job.languages.length === 0 ? (
          <AppText tone="muted">{t("jobs.detail.criteriaNone")}</AppText>
        ) : (
          job.languages.map((item) => (
            <AppText key={item.id}>
              {[
                referentialLabel(item, language),
                item.minLevel === null ? null : t(`sections.languages.levels.${item.minLevel}`),
                item.required ? t("jobs.detail.required") : t("jobs.detail.preferred"),
              ]
                .filter((part): part is string => part !== null)
                .join(" · ")}
            </AppText>
          ))
        )}
      </Card>
    </Screen>
  );
}
