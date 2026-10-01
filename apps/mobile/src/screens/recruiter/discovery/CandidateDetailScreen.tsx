import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, StyleSheet, View } from "react-native";
import { AppText, Button, Card, ErrorState, Loading, Screen } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import { type DiscoveryCandidateDetail, discoveryApi } from "../../../services/discovery/index.ts";
import {
  describeRecruiterError,
  type RecruiterErrorKey,
} from "../../../services/recruiter/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { formatDuration } from "../../../services/videoCv/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { Fact, jobStyles, useCandidateSession } from "../../candidate/jobs/JobParts.tsx";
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

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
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
    setLoad({ status: "ready", candidate: { ...item, isFavorite: !item.isFavorite } });
  };

  const videoUrl = discoveryApi.mediaUrl(item.id, "video");
  const photoUrl = discoveryApi.mediaUrl(item.id, "photo");
  const label = (ref: { labelFr: string; labelAr: string }) => referentialLabel(ref, language);

  return (
    <Screen>
      <Card title={`${candidate.firstName} ${candidate.lastName}`}>
        {candidate.hasPhoto && photoUrl !== null ? (
          <Image
            source={{ uri: photoUrl, headers: { Authorization: `Bearer ${token}` } }}
            style={styles.photo}
            accessibilityLabel={t("recruiter.application.photo")}
          />
        ) : null}
        {candidate.headline === null ? null : (
          <AppText variant="label">{candidate.headline}</AppText>
        )}
        <View style={jobStyles.actions}>
          <Button
            label={item.isFavorite ? t("discovery.saved") : t("discovery.save")}
            variant="secondary"
            selected={item.isFavorite}
            loading={busy}
            onPress={() => void toggleFavorite()}
          />
          <Button
            label={t("invitations.invite.action")}
            onPress={() =>
              navigation.navigate("InviteToApply", {
                videoCvId: item.id,
                name: `${candidate.firstName} ${candidate.lastName}`,
              })
            }
          />
        </View>
        {error === null ? null : (
          <AppText tone="danger" accessibilityRole="alert">
            {t(error)}
          </AppText>
        )}
      </Card>

      <Card title={t("discovery.video")}>
        <AppText>{`${item.video.title} (${formatDuration(item.video.durationMs)})`}</AppText>
        {videoUrl === null ? null : <VideoPlayer uri={videoUrl} token={token} />}
      </Card>

      <Card>
        <Fact
          label={t("jobs.detail.occupation")}
          value={
            item.video.occupation === null
              ? t("jobs.detail.notSpecified")
              : label(item.video.occupation)
          }
        />
        <Fact
          label={t("jobs.detail.location")}
          value={candidate.city === null ? t("jobs.detail.notSpecified") : label(candidate.city)}
        />
        {candidate.mobilityRegions.length === 0 ? null : (
          <Fact
            label={t("profile.fields.mobility")}
            value={candidate.mobilityRegions.map(label).join(", ")}
          />
        )}
        <Fact
          label={t("profile.sections.availability")}
          value={
            candidateAvailability(t, candidate.availability, candidate.availableFrom) ??
            t("jobs.detail.notSpecified")
          }
        />
        <Fact
          label={t("jobs.detail.experience")}
          value={candidateExperience(t, candidate.experienceYears)}
        />
        {candidate.workTypes.length === 0 ? null : (
          <Fact
            label={t("profile.fields.workTypes")}
            value={candidate.workTypes.map((type) => t(`profile.workTypes.${type}`)).join(", ")}
          />
        )}
        <Fact
          label={t("jobs.detail.skills")}
          value={
            [...item.video.skills, ...candidate.skills]
              .filter(
                (skill, index, all) => all.findIndex((other) => other.id === skill.id) === index,
              )
              .map(label)
              .join(", ") || t("jobs.detail.notSpecified")
          }
        />
        <Fact
          label={t("jobs.detail.languages")}
          value={
            candidate.languages
              .map(
                (entry) =>
                  `${label(entry.language)} (${t(`sections.languages.levels.${entry.level}`)})`,
              )
              .join(", ") || t("jobs.detail.notSpecified")
          }
        />
      </Card>

      <Card title={t("sections.experiences.title")}>
        {item.experiences.length === 0 ? (
          <AppText tone="muted">{t("jobs.detail.notSpecified")}</AppText>
        ) : (
          item.experiences.map((experience, index) => (
            <AppText key={`e-${String(index)}`}>
              {`${experience.jobTitle}${experience.companyName === null ? "" : ` — ${experience.companyName}`} (${experience.startMonth} → ${experience.isCurrent ? t("recruiter.application.now") : (experience.endMonth ?? "")})`}
            </AppText>
          ))
        )}
      </Card>
      <Card title={t("sections.educations.title")}>
        {item.educations.length === 0 ? (
          <AppText tone="muted">{t("jobs.detail.notSpecified")}</AppText>
        ) : (
          item.educations.map((education, index) => (
            <AppText key={`f-${String(index)}`}>
              {[
                education.title,
                education.institution,
                education.educationLevel === null ? null : label(education.educationLevel),
              ]
                .filter((part): part is string => part !== null)
                .join(" — ")}
            </AppText>
          ))
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: {
    width: 96,
    height: 96,
    borderRadius: 48,
  },
});
