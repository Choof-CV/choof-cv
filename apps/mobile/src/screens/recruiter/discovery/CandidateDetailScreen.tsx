import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { PrivateSource } from "../../usePrivateSource.tsx";
import { useCandidateSubtitles } from "./useCandidateSubtitles.ts";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Avatar,
  Badge,
  Button,
  Card,
  ErrorState,
  Icon,
  IconButton,
  Loading,
  Screen,
  Tag,
  TagList,
  type IconName,
} from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  type DiscoveryCandidateDetail,
  discoveryApi,
  rememberFavorite,
} from "../../../services/discovery/index.ts";
import {
  describeRecruiterError,
  type RecruiterErrorKey,
} from "../../../services/recruiter/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { formatDuration } from "../../../services/videoCv/index.ts";
import { ReportSheet } from "../../messaging/MessagingParts.tsx";
import { InviteToSpeedMeeting } from "../../speedMeetings/InviteToSpeedMeeting.tsx";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, spacing } from "../../../theme/tokens.ts";
import { FactChip, useCandidateSession } from "../../candidate/jobs/JobParts.tsx";
import { VideoPlayer } from "../../candidate/video/VideoCvParts.tsx";
import { candidateAvailability, candidateExperience } from "./CandidateParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterCandidateDetail">;
type Load =
  | { status: "loading" }
  | { status: "error"; key: RecruiterErrorKey }
  | { status: "ready"; candidate: DiscoveryCandidateDetail };

/**
 * Profil complet d'un candidat du fil (CDC §7.2 « passage au profil complet ») : CV vidéo, métier, ville,
 * mobilité, disponibilité, expérience, compétences, langues, expériences, formations ; favori. Aucune coordonnée.
 */
export function CandidateDetailScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { videoCvId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RecruiterErrorKey | null>(null);
  const [reporting, setReporting] = useState(false);

  // Signalement du CV vidéo (§7.2 « signaler », §10) : enregistré par l'API avec une preuve figée.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight:
        load.status === "ready"
          ? () => (
              <View style={styles.headerActions}>
                {/* Partager dans l'équipe (§7.2) : avec un collègue de l'entreprise, avec un mot. */}
                <IconButton
                  icon="user"
                  label={t("team.share")}
                  onPress={() =>
                    load.status === "ready" &&
                    navigation.navigate("TeamShare", {
                      videoCvId: load.candidate.id,
                      candidateName: `${load.candidate.candidate.firstName} ${load.candidate.candidate.lastName}`,
                    })
                  }
                />
                <IconButton
                  icon="flag"
                  label={t("messaging.report.profile")}
                  onPress={() => setReporting(true)}
                />
              </View>
            )
          : undefined,
    });
  }, [navigation, load, t]);

  const fail = useCallback(
    (apiError: Parameters<typeof describeRecruiterError>[0]) => {
      const view = describeRecruiterError(apiError);
      if (view.sessionExpired) onSessionExpired();
      return view.key;
    },
    [onSessionExpired],
  );

  const fetchCandidate = useCallback(async () => {
    setLoad({ status: "loading" });
    const result = await discoveryApi.detail(token, videoCvId);
    setLoad(
      result.ok
        ? { status: "ready", candidate: result.data.candidate }
        : { status: "error", key: fail(result.error) },
    );
  }, [token, videoCvId, fail]);

  useEffect(() => {
    void fetchCandidate();
  }, [fetchCandidate]);

  // Avant les retours anticipés : le nombre de hooks ne doit pas changer entre le chargement et l'affichage.
  const subtitles = useCandidateSubtitles(
    token,
    load.status === "ready" ? load.candidate : null,
    true,
  );

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error" && load.key === "recruiter.errors.notFound") {
    // Profil masqué, vidéo archivée ou supprimée depuis le chargement du fil : l'API ne le montre plus.
    return (
      <Screen>
        <ErrorState
          title={t("discovery.profileUnavailable")}
          message={t("discovery.profileUnavailableHint")}
          retryLabel={t("discovery.backToFeed")}
          onRetry={() => navigation.goBack()}
        />
      </Screen>
    );
  }
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchCandidate()}
        />
      </Screen>
    );
  }
  const item = load.candidate;
  const { candidate } = item;

  const toggleFavorite = async () => {
    setBusy(true);
    setError(null);
    const result = item.isFavorite
      ? await discoveryApi.removeFavorite(token, item.id)
      : await discoveryApi.addFavorite(token, item.id);
    setBusy(false);
    if (!result.ok) {
      setError(fail(result.error));
      return;
    }
    rememberFavorite(item.id, !item.isFavorite);
    setLoad({ status: "ready", candidate: { ...item, isFavorite: !item.isFavorite } });
  };

  const videoUrl = discoveryApi.playbackUrl(item);
  const photoUrl = discoveryApi.mediaUrl(item.id, "photo");
  const label = (ref: { labelFr: string; labelAr: string }) => referentialLabel(ref, language);
  const name = `${candidate.firstName} ${candidate.lastName}`;
  const availability = candidateAvailability(t, candidate.availability, candidate.availableFrom);
  const skills = [...item.video.skills, ...candidate.skills].filter(
    (skill, index, all) => all.findIndex((other) => other.id === skill.id) === index,
  );
  const notSpecified = t("jobs.detail.notSpecified");

  return (
    <Screen
      footer={
        <>
          <Button
            label={item.isFavorite ? t("discovery.savedShort") : t("discovery.saveShort")}
            size="md"
            icon="bookmark"
            selected={item.isFavorite}
            loading={busy}
            onPress={() => void toggleFavorite()}
          />
          <Button
            label={t("invitations.invite.action")}
            icon="send"
            style={styles.flex}
            onPress={() => navigation.navigate("InviteToApply", { videoCvId: item.id, name })}
          />
        </>
      }
    >
      <Card style={styles.hero}>
        <PrivateSource
          url={candidate.hasPhoto && photoUrl !== null ? photoUrl : null}
          token={token}
        >
          {(source) => <Avatar name={name} size={88} source={source} />}
        </PrivateSource>
        <AppText variant="h2" style={styles.center}>
          {name}
        </AppText>
        <AppText style={[styles.center, styles.strong]}>
          {item.video.occupation === null
            ? (candidate.headline ?? item.video.title)
            : label(item.video.occupation)}
        </AppText>
        <View style={styles.meta}>
          {candidate.city === null ? null : (
            <FactChip icon="mapPin" label={label(candidate.city)} />
          )}
          <FactChip icon="briefcase" label={candidateExperience(t, candidate.experienceYears)} />
        </View>
        {availability === null ? null : (
          <Badge
            label={availability}
            tone={candidate.availability === "IMMEDIATE" ? "accent" : "neutral"}
            style={styles.selfCenter}
          />
        )}
        <View style={styles.private}>
          <Icon name="lock" size={14} color={colors.textSecondary} />
          <AppText variant="caption" tone="muted">
            {t("discovery.noContact")}
          </AppText>
        </View>
        {error === null ? null : (
          <AppText tone="danger" accessibilityRole="alert">
            {t(error)}
          </AppText>
        )}
      </Card>

      <Card title={t("discovery.video")} icon="video">
        {videoUrl === null ? null : (
          <VideoPlayer uri={videoUrl} token={token} subtitles={subtitles} />
        )}
        <View>
          <AppText variant="label">{item.video.title}</AppText>
          <AppText variant="caption" tone="muted">
            {formatDuration(item.video.durationMs)}
          </AppText>
        </View>
      </Card>

      <Card padded={false}>
        <View style={styles.grid}>
          <Cell
            icon="globe"
            label={t("profile.fields.mobility")}
            value={
              candidate.mobilityRegions.length === 0
                ? notSpecified
                : candidate.mobilityRegions.map(label).join(", ")
            }
          />
          <Cell
            icon="clock"
            label={t("profile.fields.workTypes")}
            value={
              candidate.workTypes.length === 0
                ? notSpecified
                : candidate.workTypes.map((type) => t(`profile.workTypes.${type}`)).join(", ")
            }
          />
          <Cell
            icon="languages"
            label={t("jobs.detail.languages")}
            value={
              candidate.languages.length === 0
                ? notSpecified
                : candidate.languages
                    .map(
                      (entry) =>
                        `${label(entry.language)} (${t(`sections.languages.levels.${entry.level}`)})`,
                    )
                    .join(", ")
            }
          />
          <Cell
            icon="calendar"
            label={t("profile.sections.availability")}
            value={availability ?? notSpecified}
          />
        </View>
      </Card>

      <View style={styles.section}>
        <AppText variant="h3" accessibilityRole="header">
          {t("jobs.detail.skills")}
        </AppText>
        {skills.length === 0 ? (
          <AppText tone="muted">{notSpecified}</AppText>
        ) : (
          <TagList>
            {skills.map((skill) => (
              <Tag key={skill.id} label={label(skill)} />
            ))}
          </TagList>
        )}
      </View>

      <Card title={t("sections.experiences.title")} icon="briefcase">
        {item.experiences.length === 0 ? (
          <AppText tone="muted">{notSpecified}</AppText>
        ) : (
          item.experiences.map((experience, index) => (
            <View
              key={`e-${String(index)}`}
              style={[styles.entry, index > 0 && styles.entryBorder]}
            >
              <AppText variant="label">{experience.jobTitle}</AppText>
              <AppText variant="caption" tone="muted">
                {[
                  experience.companyName,
                  `${experience.startMonth} → ${experience.isCurrent ? t("recruiter.application.now") : (experience.endMonth ?? "")}`,
                ]
                  .filter((part): part is string => part !== null)
                  .join(" · ")}
              </AppText>
              {experience.description === null ? null : (
                <AppText variant="bodySmall">{experience.description}</AppText>
              )}
            </View>
          ))
        )}
      </Card>
      <Card title={t("sections.educations.title")} icon="grad">
        {item.educations.length === 0 ? (
          <AppText tone="muted">{notSpecified}</AppText>
        ) : (
          item.educations.map((education, index) => (
            <View
              key={`f-${String(index)}`}
              style={[styles.entry, index > 0 && styles.entryBorder]}
            >
              <AppText variant="label">{education.title}</AppText>
              <AppText variant="caption" tone="muted">
                {[
                  education.institution,
                  education.educationLevel === null ? null : label(education.educationLevel),
                ]
                  .filter((part): part is string => part !== null)
                  .join(" · ")}
              </AppText>
            </View>
          ))
        )}
      </Card>
      <InviteToSpeedMeeting videoCvId={item.id} />
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        target={{ type: "VIDEO_CV", id: item.id }}
      />
    </Screen>
  );
}

function Cell({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <View style={styles.cellLabel}>
        <Icon name={icon} size={14} color={colors.textSecondary} />
        <AppText variant="caption" tone="muted">
          {label}
        </AppText>
      </View>
      <AppText variant="bodySmall" style={styles.strong}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: "row" },
  flex: {
    flex: 1,
  },
  hero: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  center: {
    textAlign: "center",
  },
  strong: {
    fontWeight: "600",
  },
  selfCenter: {
    alignSelf: "center",
  },
  meta: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: 14,
    rowGap: 4,
  },
  private: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.xs,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cell: {
    width: "50%",
    gap: spacing.xs,
    padding: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  cellLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  section: {
    gap: spacing.ms,
  },
  entry: {
    gap: 2,
    paddingVertical: spacing.sm,
  },
  entryBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
