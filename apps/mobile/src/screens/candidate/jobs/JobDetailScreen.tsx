import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Card,
  ErrorState,
  Icon,
  IconButton,
  Loading,
  Monogram,
  Screen,
  Tag,
  TagList,
  TextLink,
  useToast,
  type IconName,
} from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  APPLICATION_STATUS_TONES,
  canApply,
  closingSoonDays,
  describeJobsError,
  formatCalendarDate,
  formatDate,
  type JobDetail,
  jobsApi,
  type JobsErrorView,
  jobsChangeVersion,
  markJobsChanged,
} from "../../../services/jobs/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, spacing } from "../../../theme/tokens.ts";
import { matchingApi } from "../../../services/matching/index.ts";
import { MatchPanel, useMatch } from "../../matching/MatchParts.tsx";
import { ReportSheet } from "../../messaging/MessagingParts.tsx";
import { experienceText, useCandidateSession } from "./JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "JobDetail">;
type Load =
  | { status: "loading" }
  | { status: "error"; error: JobsErrorView }
  | { status: "ready"; job: JobDetail };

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
  const [reporting, setReporting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { showToast } = useToast();
  const loadedVersion = useRef(jobsChangeVersion());
  // Score de correspondance (§8) : calculé par l'API ; masqué si l'offre n'est plus recommandable (404).
  const match = useMatch(
    useCallback(() => matchingApi.jobMatch(token, jobId), [token, jobId]),
    describeJobsError,
    onSessionExpired,
  );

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

  const job = load.status === "ready" ? load.job : null;

  const toggleFavorite = useCallback(async () => {
    if (job === null) return;
    setBusy(true);
    const result = job.isFavorite
      ? await jobsApi.removeFavorite(token, job.id)
      : await jobsApi.addFavorite(token, job.id);
    setBusy(false);
    if (!result.ok) {
      const view = describeJobsError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    markJobsChanged();
    showToast(job.isFavorite ? t("jobs.favorite.removed") : t("jobs.favorite.added"), {
      icon: job.isFavorite ? "check" : "bookmark",
    });
    await fetchJob(true);
  }, [job, token, onSessionExpired, showToast, t, fetchJob]);

  // En-tête : nom de l'entreprise, favori et signalement.
  useLayoutEffect(() => {
    navigation.setOptions({
      title: job?.company.name ?? t("navigation.jobDetail"),
      headerRight:
        job === null
          ? undefined
          : () => (
              <View style={styles.headerActions}>
                <IconButton
                  icon="flag"
                  label={t("jobs.detail.report")}
                  onPress={() => setReporting(true)}
                />
                <IconButton
                  icon="bookmark"
                  label={job.isFavorite ? t("jobs.favorite.remove") : t("jobs.favorite.add")}
                  active={job.isFavorite}
                  disabled={busy}
                  onPress={() => void toggleFavorite()}
                />
              </View>
            ),
    });
  }, [navigation, job, busy, t, toggleFavorite]);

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
  if (job === null) return null;

  const label = (ref: { labelFr: string; labelAr: string } | null) =>
    ref === null ? t("jobs.detail.notSpecified") : referentialLabel(ref, language);
  const requiredSkills = job.skills.filter((skill) => skill.required);
  const preferredSkills = job.skills.filter((skill) => !skill.required);
  const closing = closingSoonDays(job);

  const footer = canApply(job) ? (
    <>
      <View style={styles.footerInfo}>
        <AppText variant="label" numberOfLines={1}>
          {[
            job.contractType === null ? null : label(job.contractType),
            job.city === null ? null : label(job.city),
          ]
            .filter((part): part is string => part !== null)
            .join(" · ")}
        </AppText>
        {job.closesAt === null ? null : (
          <AppText variant="caption" tone="muted">
            {t("jobs.card.until", { date: formatDate(job.closesAt) })}
          </AppText>
        )}
      </View>
      <Button
        label={t("jobs.apply.cta")}
        iconEnd="arrowRight"
        onPress={() => navigation.navigate("Apply", { jobId: job.id })}
        style={styles.applyButton}
      />
    </>
  ) : job.application !== null ? (
    <>
      <View style={styles.footerInfo}>
        <AppText variant="caption" tone="muted">
          {t("jobs.detail.yourApplication")}
        </AppText>
        <Badge
          label={t(`jobs.status.${job.application.status}`)}
          tone={APPLICATION_STATUS_TONES[job.application.status]}
        />
      </View>
      <Button
        label={t("jobs.apply.viewApplication")}
        variant="secondary"
        size="md"
        onPress={() =>
          navigation.navigate("ApplicationDetail", { applicationId: job.application?.id ?? "" })
        }
      />
    </>
  ) : (
    <View style={styles.footerInfo}>
      <AppText variant="label">{t(`jobs.availability.${job.availability}`)}</AppText>
      <AppText variant="caption" tone="muted">
        {t("jobs.apply.notPossible")}
      </AppText>
    </View>
  );

  return (
    <Screen footer={footer}>
      {/* En-tête épuré : entreprise, intitulé et une ligne d'essentiel (aucune information répétée plus bas). */}
      <View style={styles.hero}>
        <Monogram name={job.company.name} size={64} />
        <AppText variant="label" style={styles.company}>
          {job.company.name}
        </AppText>
        <TextLink
          label={t("companySpace.open")}
          onPress={() => navigation.navigate("CompanySpace", { companyId: job.company.id })}
        />
        <AppText variant="h1" accessibilityRole="header" style={styles.center}>
          {job.title}
        </AppText>
        <AppText tone="muted" style={styles.center}>
          {[
            job.contractType === null ? null : label(job.contractType),
            job.city === null ? null : label(job.city),
            job.remotePossible ? t("jobs.card.remote") : null,
          ]
            .filter((part): part is string => part !== null)
            .join(" · ")}
        </AppText>
        {closing === null && job.availability === "OPEN" ? null : (
          <View style={styles.badges}>
            {closing === null ? null : (
              <Badge
                label={
                  closing === 0
                    ? t("jobs.card.closesToday")
                    : t("jobs.card.closesIn", { count: closing })
                }
                tone="warning"
              />
            )}
            {job.availability === "OPEN" ? null : (
              <Badge label={t(`jobs.card.availability.${job.availability}`)} tone="warning" />
            )}
          </View>
        )}
      </View>

      {/* D'abord : pourquoi cette offre vous correspond (score explicable du matching). */}
      <MatchPanel state={match.state} onRetry={() => void match.reload()} />

      <View style={styles.section}>
        <AppText variant="h3" accessibilityRole="header">
          {t("jobs.detail.description")}
        </AppText>
        <AppText numberOfLines={expanded ? undefined : 5}>{job.description}</AppText>
        {job.description.length > 240 ? (
          <TextLink
            label={expanded ? t("jobs.detail.readLess") : t("jobs.detail.readMore")}
            onPress={() => setExpanded(!expanded)}
          />
        ) : null}
      </View>
      {job.missions === null ? null : (
        <View style={styles.section}>
          <AppText variant="h3" accessibilityRole="header">
            {t("jobs.detail.missions")}
          </AppText>
          <AppText>{job.missions}</AppText>
        </View>
      )}

      {/* Informations connues seulement : une case « Non précisé » n'apprend rien au candidat. */}
      <View style={styles.section}>
        <AppText variant="h3" accessibilityRole="header">
          {t("jobs.detail.facts")}
        </AppText>
        <Card padded={false}>
          <View style={styles.grid}>
            {(
              [
                [
                  "fileText",
                  t("jobs.detail.contract"),
                  job.contractType === null ? null : label(job.contractType),
                ],
                ["clock", t("jobs.detail.experience"), experienceText(t, job.minExperienceYears)],
                ["mapPin", t("jobs.detail.location"), job.city === null ? null : label(job.city)],
                [
                  "building",
                  t("jobs.detail.remote"),
                  job.remotePossible ? t("jobs.detail.remoteYes") : null,
                ],
                [
                  "tag",
                  t("jobs.detail.occupation"),
                  job.occupation === null ? null : label(job.occupation),
                ],
                [
                  "briefcase",
                  t("jobs.detail.sector"),
                  job.sector === null ? null : label(job.sector),
                ],
                [
                  "globe",
                  t("jobs.detail.mobility"),
                  job.requiresMobility ? t("jobs.detail.mobilityYes") : null,
                ],
                [
                  "calendar",
                  t("jobs.detail.startDate"),
                  job.startDate === null ? null : formatCalendarDate(job.startDate),
                ],
                [
                  "calendar",
                  t("jobs.detail.deadline"),
                  job.closesAt === null ? null : formatDate(job.closesAt),
                ],
                [
                  "grad",
                  t("jobs.detail.educationLevel"),
                  job.educationLevel === null ? null : label(job.educationLevel),
                ],
                [
                  "clock",
                  t("jobs.detail.publishedOn"),
                  job.publishedAt === null ? null : formatDate(job.publishedAt),
                ],
              ] as [IconName, string, string | null][]
            )
              .filter((cell): cell is [IconName, string, string] => cell[2] !== null)
              .map(([icon, cellLabel, value]) => (
                <GridCell key={cellLabel} icon={icon} label={cellLabel} value={value} />
              ))}
          </View>
        </Card>
      </View>

      {job.skills.length === 0 ? null : (
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <AppText variant="h3" accessibilityRole="header">
              {t("jobs.detail.skills")}
            </AppText>
            <View style={styles.legend}>
              <View style={[styles.legendSwatch, styles.legendRequired]} />
              <AppText variant="caption" tone="muted">
                {t("jobs.detail.requiredLegend")}
              </AppText>
              <View style={[styles.legendSwatch, styles.legendOptional]} />
              <AppText variant="caption" tone="muted">
                {t("jobs.detail.preferredLegend")}
              </AppText>
            </View>
          </View>
          <TagList>
            {requiredSkills.map((skill) => (
              <Tag key={skill.id} label={referentialLabel(skill, language)} kind="required" />
            ))}
            {preferredSkills.map((skill) => (
              <Tag key={skill.id} label={referentialLabel(skill, language)} kind="optional" />
            ))}
          </TagList>
        </View>
      )}

      {job.languages.length === 0 ? null : (
        <View style={styles.section}>
          <AppText variant="h3" accessibilityRole="header">
            {t("jobs.detail.languages")}
          </AppText>
          <Card padded={false}>
            {job.languages.map((item, index) => (
              <View key={item.id} style={[styles.langRow, index > 0 && styles.rowBorder]}>
                <View style={styles.flex}>
                  <AppText style={styles.strong}>{referentialLabel(item, language)}</AppText>
                  {item.minLevel === null ? null : (
                    <AppText variant="caption" tone="muted">
                      {t(`sections.languages.levels.${item.minLevel}`)}
                    </AppText>
                  )}
                </View>
                <Badge
                  label={
                    item.required
                      ? t("jobs.detail.requiredLegend")
                      : t("jobs.detail.preferredLegend")
                  }
                  tone={item.required ? "primary" : "neutral"}
                  dot={false}
                />
              </View>
            ))}
          </Card>
        </View>
      )}
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        target={{ type: "JOB_OFFER", id: job.id }}
      />
    </Screen>
  );
}

function GridCell({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <Icon name={icon} size={20} color={colors.primary} />
      <View style={styles.flex}>
        <AppText variant="caption" tone="muted">
          {label}
        </AppText>
        <AppText variant="bodySmall" style={styles.strong}>
          {value}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: "row", gap: spacing.xs },
  hero: {
    alignItems: "center",
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  company: {
    marginTop: spacing.xs,
  },
  center: {
    textAlign: "center",
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
    marginTop: spacing.xs,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cell: {
    width: "50%",
    flexDirection: "row",
    gap: 10,
    padding: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  section: {
    gap: spacing.ms,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  legend: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendSwatch: {
    width: 12,
    height: 12,
    borderRadius: 4,
  },
  legendRequired: {
    backgroundColor: colors.primaryTintStrong,
  },
  legendOptional: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    marginStart: spacing.sm,
  },
  langRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  rowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  flex: {
    flex: 1,
  },
  strong: {
    fontWeight: "600",
  },
  footerInfo: {
    flex: 1,
    gap: 2,
  },
  applyButton: {
    minWidth: 160,
  },
});
