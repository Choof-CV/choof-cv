import { createSingleFlight } from "../../../services/singleFlight.ts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { AppText, Button, Card, ErrorState, Loading, Screen } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import type { ApiError } from "../../../services/api/types.ts";
import { type CandidateCv, mediaApi } from "../../../services/candidateMedia/index.ts";
import { type CandidateProfile, profileApi } from "../../../services/candidateProfile/index.ts";
import {
  applicationInput,
  APPLY_STEPS,
  type ApplicationDetail,
  type ApplyDraft,
  canApply,
  describeJobsError,
  eligibleVideoCvs,
  type JobDetail,
  jobsApi,
  type JobsErrorView,
  markJobsChanged,
  stepComplete,
} from "../../../services/jobs/index.ts";
import { formatDuration, type VideoCv, videoCvApi } from "../../../services/videoCv/index.ts";
import { Fact, jobStyles, useCandidateSession } from "./JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "Apply">;
type Load =
  | { status: "loading" }
  | { status: "error"; error: JobsErrorView }
  | {
      status: "ready";
      job: JobDetail;
      profile: CandidateProfile | null;
      videos: VideoCv[];
      cv: CandidateCv | null;
    };

/**
 * Candidature (CDC §6.4 « avec le profil Choof CV, le CV vidéo choisi et éventuellement le CV PDF ») :
 * 1. profil utilisé ; 2. choix du CV vidéo ; 3. CV PDF facultatif ; 4. résumé ; 5. confirmation ; 6. envoi ;
 * 7. confirmation de candidature. Aucun identifiant de candidat n'est envoyé : l'API retient la session.
 */
export function ApplyScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { token, onSessionExpired } = useCandidateSession();
  const { jobId } = route.params;
  const loadVersion = useRef(0);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<ApplyDraft>({
    profileReady: false,
    videoCvId: null,
    attachCv: false,
  });
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<JobsErrorView | null>(null);
  const [sent, setSent] = useState<ApplicationDetail | null>(null);

  const failWith = useCallback(
    (error: ApiError) => {
      const view = describeJobsError(error);
      if (view.sessionExpired) onSessionExpired();
      return view;
    },
    [onSessionExpired],
  );

  const fetchAll = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoad({ status: "loading" });
    const [job, profile, videos, cv] = await Promise.all([
      jobsApi.detail(token, jobId),
      profileApi.get(token),
      videoCvApi.list(token),
      mediaApi.getCv(token),
    ]);
    if (version !== loadVersion.current) return;
    const failed = [job, profile, videos, cv].find((result) => !result.ok);
    if (failed !== undefined && !failed.ok) {
      setLoad({ status: "error", error: failWith(failed.error) });
      return;
    }
    if (!job.ok || !profile.ok || !videos.ok || !cv.ok) return;
    const eligible = eligibleVideoCvs(videos.data.items);
    setLoad({
      status: "ready",
      job: job.data.job,
      profile: profile.data.profile,
      videos: eligible,
      cv: cv.data.cv,
    });
    setDraft({
      profileReady: profile.data.profile !== null,
      // Un seul CV vidéo publiable à la fois : il est proposé d'office.
      videoCvId: eligible.length === 1 ? (eligible[0]?.id ?? null) : null,
      attachCv: false,
    });
  }, [token, jobId, failWith]);

  useEffect(() => {
    void fetchAll();
    return () => {
      loadVersion.current += 1;
    };
  }, [fetchAll]);

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.error.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchAll()}
        />
      </Screen>
    );
  }

  const { job, profile, videos, cv } = load;

  // 7. Confirmation de candidature.
  if (sent !== null) {
    return (
      <Screen>
        <Card title={t("jobs.apply.sent")}>
          <AppText tone="success" accessibilityLiveRegion="polite">
            {t("jobs.apply.sentMessage", {
              title: sent.job.title,
              status: t(`jobs.status.${sent.status}`),
            })}
          </AppText>
          <View style={jobStyles.actions}>
            <Button
              label={t("jobs.apply.viewApplication")}
              onPress={() => navigation.replace("ApplicationDetail", { applicationId: sent.id })}
            />
            <Button
              label={t("jobs.apply.backToJobs")}
              variant="secondary"
              onPress={() => navigation.popToTop()}
            />
          </View>
        </Card>
      </Screen>
    );
  }

  if (!canApply(job)) {
    return (
      <Screen>
        <Card title={job.title}>
          <AppText tone="danger" accessibilityRole="alert">
            {job.application === null
              ? t(`jobs.availability.${job.availability}`)
              : t("jobs.errors.alreadyApplied")}
          </AppText>
          <Button label={t("jobs.apply.back")} variant="secondary" onPress={navigation.goBack} />
        </Card>
      </Screen>
    );
  }

  const current = APPLY_STEPS[step] ?? "summary";
  const video = videos.find((item) => item.id === draft.videoCvId) ?? null;

  // 5 et 6. Confirmation puis envoi.
  const send = async () =>
    mutation.current.run(async () => {
      const input = applicationInput(job.id, draft);
      if (input === null) return;
      setSending(true);
      setSendError(null);
      const result = await jobsApi.apply(token, input);
      setSending(false);
      if (!result.ok) {
        setSendError(failWith(result.error));
        return;
      }
      markJobsChanged();
      setSent(result.data.application);
    });
  const confirm = () =>
    Alert.alert(t("jobs.apply.confirmTitle"), t("jobs.apply.confirmMessage"), [
      { text: t("sections.cancel"), style: "cancel" },
      { text: t("jobs.apply.send"), onPress: () => void send() },
    ]);

  let body: React.ReactNode;
  switch (current) {
    case "profile":
      body =
        profile === null ? (
          <AppText tone="danger">{t("jobs.apply.profileNone")}</AppText>
        ) : (
          <View style={jobStyles.block}>
            <AppText variant="label">{`${profile.firstName} ${profile.lastName}`}</AppText>
            {profile.headline === null ? null : <AppText>{profile.headline}</AppText>}
            <AppText tone="muted">{t("jobs.apply.profileUsed")}</AppText>
          </View>
        );
      break;
    case "video":
      body =
        videos.length === 0 ? (
          <AppText tone="danger">{t("jobs.apply.videoNone")}</AppText>
        ) : (
          <View style={jobStyles.block}>
            <AppText tone="muted">{t("jobs.apply.videoChoose")}</AppText>
            {videos.map((item) => (
              <Button
                key={item.id}
                label={`${item.title ?? ""} (${formatDuration(item.durationMs)})`}
                variant="secondary"
                selected={draft.videoCvId === item.id}
                onPress={() => setDraft({ ...draft, videoCvId: item.id })}
              />
            ))}
          </View>
        );
      break;
    case "cv":
      body =
        cv === null ? (
          <AppText tone="muted">{t("jobs.apply.cvNone")}</AppText>
        ) : (
          <View style={jobStyles.block}>
            <Button
              label={t("jobs.apply.cvAttach", { filename: cv.filename })}
              variant="secondary"
              selected={draft.attachCv}
              onPress={() => setDraft({ ...draft, attachCv: true })}
            />
            <Button
              label={t("jobs.apply.cvSkip")}
              variant="secondary"
              selected={!draft.attachCv}
              onPress={() => setDraft({ ...draft, attachCv: false })}
            />
          </View>
        );
      break;
    case "summary":
      body = (
        <View style={jobStyles.block}>
          <Fact label={t("jobs.apply.summaryJob")} value={`${job.title} — ${job.company.name}`} />
          <Fact
            label={t("jobs.apply.summaryProfile")}
            value={profile === null ? "" : `${profile.firstName} ${profile.lastName}`}
          />
          <Fact label={t("jobs.apply.summaryVideo")} value={video?.title ?? ""} />
          <Fact
            label={t("jobs.apply.summaryCv")}
            value={draft.attachCv && cv !== null ? cv.filename : t("jobs.apply.summaryNoCv")}
          />
          {sending ? <Loading label={t("jobs.apply.sending")} /> : null}
          {sendError === null ? null : (
            <ErrorState
              title={t(sendError.key)}
              retryLabel={t("common.retry")}
              onRetry={() => void send()}
            />
          )}
          <Button
            label={t("jobs.apply.confirm")}
            loading={sending}
            disabled={applicationInput(job.id, draft) === null}
            onPress={confirm}
          />
        </View>
      );
      break;
  }

  return (
    <Screen>
      <AppText variant="subtitle">{job.title}</AppText>
      <AppText tone="muted">{job.company.name}</AppText>
      <Card title={t(`jobs.apply.steps.${current}`)}>
        <AppText variant="caption" tone="muted">
          {t("jobs.apply.stepOf", { current: step + 1, total: APPLY_STEPS.length })}
        </AppText>
        {body}
        <View style={jobStyles.actions}>
          {step > 0 ? (
            <Button
              label={t("jobs.apply.back")}
              variant="secondary"
              disabled={sending}
              onPress={() => setStep(step - 1)}
            />
          ) : null}
          {current === "summary" ? null : (
            <Button
              label={t("jobs.apply.next")}
              disabled={!stepComplete(current, draft)}
              onPress={() => setStep(step + 1)}
            />
          )}
        </View>
      </Card>
    </Screen>
  );
}
