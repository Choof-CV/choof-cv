import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Avatar,
  Badge,
  Card,
  ErrorState,
  IconButton,
  Loading,
  Screen,
  TextLink,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { type CompanySpace, companySpaceApi } from "../../services/companySpace/index.ts";
import { describeJobsError, type JobsErrorView } from "../../services/jobs/index.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { spacing } from "../../theme/tokens.ts";
import { Fact, JobCard, useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import { ReportSheet } from "../messaging/MessagingParts.tsx";
import { SpeedMeetingCard } from "../speedMeetings/SpeedMeetingParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "CompanySpace">;
type Load =
  | { status: "loading" }
  | { status: "error"; error: JobsErrorView }
  | { status: "ready"; company: CompanySpace };

/**
 * Espace de l'entreprise vu par le candidat (CDC §7.1 « logo, présentation, secteur, localisation, offres actives,
 * annonces et événements » ; §9.4 « Diffusion »). Jamais le représentant ni ses coordonnées. Entreprise refusée,
 * restreinte ou bloquée : introuvable.
 */
export function CompanySpaceScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { companyId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [reporting, setReporting] = useState(false);

  const fetchCompany = useCallback(async () => {
    setLoad({ status: "loading" });
    const result = await companySpaceApi.get(token, companyId);
    if (result.ok) {
      setLoad({ status: "ready", company: result.data.company });
      return;
    }
    const view = describeJobsError(result.error);
    if (view.sessionExpired) onSessionExpired();
    setLoad({ status: "error", error: view });
  }, [token, companyId, onSessionExpired]);

  useEffect(() => {
    void fetchCompany();
  }, [fetchCompany]);

  const company = load.status === "ready" ? load.company : null;
  useLayoutEffect(() => {
    navigation.setOptions({
      title: company?.name ?? t("navigation.companySpace"),
      headerRight:
        company === null
          ? undefined
          : () => (
              <IconButton
                icon="flag"
                label={t("companySpace.report")}
                onPress={() => setReporting(true)}
              />
            ),
    });
  }, [navigation, company, t]);

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.error.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchCompany()}
        />
      </Screen>
    );
  }
  if (company === null) return null;
  const logoUrl = companySpaceApi.logoUrl(company);

  return (
    <Screen>
      <Button
        variant="secondary"
        label={t("campaigns.title")}
        onPress={() => navigation.navigate("CandidateCampaigns", { companyId })}
      />
      <Card style={styles.hero}>
        <Avatar
          name={company.name}
          size={72}
          source={
            logoUrl === null
              ? undefined
              : { uri: logoUrl, headers: { Authorization: `Bearer ${token}` } }
          }
        />
        <AppText variant="h1" accessibilityRole="header" style={styles.center}>
          {company.name}
        </AppText>
        <Badge
          label={company.verified ? t("companySpace.verified") : t("companySpace.notVerified")}
          tone={company.verified ? "success" : "neutral"}
        />
      </Card>

      <Card>
        <Fact
          label={t("companySpace.sector")}
          value={
            company.sector === null
              ? t("jobs.detail.notSpecified")
              : referentialLabel(company.sector, language)
          }
        />
        <Fact
          label={t("companySpace.city")}
          value={
            company.city === null
              ? t("jobs.detail.notSpecified")
              : referentialLabel(company.city, language)
          }
        />
        <Fact
          label={t("companySpace.size")}
          value={
            company.sizeRange === null
              ? t("jobs.detail.notSpecified")
              : t(`recruiter.company.sizes.${company.sizeRange}`)
          }
        />
        {company.websiteUrl === null ? null : (
          <TextLink
            label={company.websiteUrl}
            onPress={() => void Linking.openURL(company.websiteUrl ?? "")}
          />
        )}
        {company.socialUrls.map((url) => (
          <TextLink key={url} label={url} onPress={() => void Linking.openURL(url)} />
        ))}
      </Card>

      {company.description === null ? null : (
        <Card title={t("companySpace.about")}>
          <AppText>{company.description}</AppText>
        </Card>
      )}

      <View style={styles.section}>
        <AppText variant="h3" accessibilityRole="header">
          {t("companySpace.speedMeetings", { count: company.speedMeetings.total })}
        </AppText>
        {company.speedMeetings.items.length === 0 ? (
          <AppText tone="muted">{t("companySpace.noSpeedMeetings")}</AppText>
        ) : (
          company.speedMeetings.items.map((meeting) => (
            <SpeedMeetingCard
              key={meeting.id}
              meeting={meeting}
              language={language}
              onPress={() =>
                navigation.navigate("SpeedMeetingDetail", { speedMeetingId: meeting.id })
              }
            />
          ))
        )}
      </View>

      <View style={styles.section}>
        <AppText variant="h3" accessibilityRole="header">
          {t("companySpace.jobs", { count: company.jobs.total })}
        </AppText>
        {company.jobs.items.length === 0 ? (
          <AppText tone="muted">{t("companySpace.noJobs")}</AppText>
        ) : (
          company.jobs.items.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              language={language}
              onPress={() => navigation.navigate("JobDetail", { jobId: job.id })}
            />
          ))
        )}
        {company.jobs.total > company.jobs.items.length ? (
          <AppText variant="caption" tone="muted">
            {t("companySpace.moreJobs", {
              shown: company.jobs.items.length,
              total: company.jobs.total,
            })}
          </AppText>
        ) : null}
      </View>
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        target={{ type: "COMPANY", id: company.id }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: "center",
    gap: spacing.sm,
  },
  center: {
    textAlign: "center",
  },
  section: {
    gap: spacing.ms,
  },
});
