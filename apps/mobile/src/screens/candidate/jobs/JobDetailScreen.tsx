import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Card, ErrorState, Loading, Screen } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  canApply,
  describeJobsError,
  formatDate,
  type JobDetail,
  jobsApi,
  type JobsErrorView,
  jobsChangeVersion,
  markJobsChanged,
} from "../../../services/jobs/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { experienceText, Fact, jobStyles, useCandidateSession } from "./JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "JobDetail">;
type Load =
  | { status: "loading" }
  | { status: "error"; error: JobsErrorView }
  | { status: "ready"; job: JobDetail };
type Message = {
  key: "jobs.favorite.added" | "jobs.favorite.removed" | JobsErrorView["key"];
  ok: boolean;
};

/**
 * Détail d'une offre (CDC §6.4 « fiche offre avec entreprise, missions, critères, localisation, type de contrat
 * et date limite ») : favori, candidature ; une offre qui n'est plus disponible l'indique et ne permet pas de
 * postuler.
 */
export function JobDetailScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { jobId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const loadedVersion = useRef(jobsChangeVersion());

  const fetchJob = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoad({ status: "loading" });
      loadedVersion.current = jobsChangeVersion();
      const result = await jobsApi.detail(token, jobId);
      if (result.ok) {
        setLoad({ status: "ready", job: result.data.job });
        return;
      }
      const view = describeJobsError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setLoad({ status: "error", error: view });
    },
    [token, jobId, onSessionExpired],
  );

  useEffect(() => {
    void fetchJob();
  }, [fetchJob]);

  // Au retour sur l'écran (ex. après une candidature), l'offre n'est relue que si quelque chose a changé.
  useEffect(
    () =>
      navigation.addListener("focus", () => {
        if (jobsChangeVersion() !== loadedVersion.current) void fetchJob(true);
      }),
    [navigation, fetchJob],
  );

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.error.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchJob()}
        />
      </Screen>
    );
  }
  const { job } = load;

  const toggleFavorite = async () => {
    setBusy(true);
    setMessage(null);
    const result = job.isFavorite
      ? await jobsApi.removeFavorite(token, job.id)
      : await jobsApi.addFavorite(token, job.id);
    setBusy(false);
    if (!result.ok) {
      const view = describeJobsError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setMessage({ key: view.key, ok: false });
      return;
    }
    markJobsChanged();
    setMessage({ key: job.isFavorite ? "jobs.favorite.removed" : "jobs.favorite.added", ok: true });
    await fetchJob(true);
  };

  const label = (ref: { labelFr: string; labelAr: string } | null) =>
    ref === null ? t("jobs.detail.notSpecified") : referentialLabel(ref, language);
  const criterion = (required: boolean) =>
    required ? t("jobs.detail.required") : t("jobs.detail.preferred");

  return (
    <Screen>
      <Card title={job.title}>
        <Fact label={t("jobs.detail.company")} value={job.company.name} />
        {job.publishedAt === null ? null : (
          <AppText variant="caption" tone="muted">
            {t("jobs.detail.published", { date: formatDate(job.publishedAt) })}
          </AppText>
        )}
        {job.closesAt === null ? null : (
          <AppText variant="caption" tone="muted">
            {t("jobs.detail.closes", { date: formatDate(job.closesAt) })}
          </AppText>
        )}
        <AppText
          variant="label"
          tone={job.availability === "OPEN" ? "success" : "danger"}
          accessibilityRole={job.availability === "OPEN" ? undefined : "alert"}
        >
          {t(`jobs.availability.${job.availability}`)}
        </AppText>
      </Card>

      <Card>
        <View style={jobStyles.actions}>
          {canApply(job) ? (
            <Button
              label={t("jobs.apply.cta")}
              onPress={() => navigation.navigate("Apply", { jobId: job.id })}
            />
          ) : null}
          {job.application === null ? null : (
            <Button
              label={t("jobs.apply.viewApplication")}
              onPress={() =>
                navigation.navigate("ApplicationDetail", {
                  applicationId: job.application?.id ?? "",
                })
              }
            />
          )}
          <Button
            label={job.isFavorite ? t("jobs.favorite.remove") : t("jobs.favorite.add")}
            variant="secondary"
            loading={busy}
            selected={job.isFavorite}
            onPress={() => void toggleFavorite()}
          />
        </View>
        {job.application === null ? null : (
          <AppText tone="success">
            {t("jobs.card.applied", { status: t(`jobs.status.${job.application.status}`) })}
          </AppText>
        )}
        {job.application === null && !canApply(job) ? (
          <AppText tone="muted">{t("jobs.apply.notPossible")}</AppText>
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
      </Card>

      <Card>
        <Fact label={t("jobs.detail.occupation")} value={label(job.occupation)} />
        <Fact label={t("jobs.detail.sector")} value={label(job.sector)} />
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
              {`${referentialLabel(skill, language)} (${criterion(skill.required)})`}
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
                criterion(item.required),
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
