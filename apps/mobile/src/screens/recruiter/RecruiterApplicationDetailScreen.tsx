import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  Screen,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { formatDate } from "../../services/jobs/index.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import {
  describeRecruiterError,
  markRecruiterChanged,
  type ReceivedApplicationDetail,
  recruiterApi,
  type RecruiterErrorKey,
  type RecruiterStatus,
} from "../../services/recruiter/index.ts";
import { formatDuration } from "../../services/videoCv/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { spacing } from "../../theme/tokens.ts";
import { Fact, jobStyles, useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import { VideoPlayer } from "../candidate/video/VideoCvParts.tsx";
import { openPrivateFile } from "./recruiterDevice.ts";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterApplicationDetail">;
type Load =
  | { status: "loading" }
  | { status: "error"; key: RecruiterErrorKey }
  | { status: "ready"; application: ReceivedApplicationDetail };
type Message = {
  key:
    | RecruiterErrorKey
    | "recruiter.application.statusSaved"
    | "recruiter.application.noteSaved"
    | "recruiter.application.cvFailed";
  ok: boolean;
};

/**
 * Candidature reçue (CDC §7.4, §6.4) : profil Choof CV du candidat, CV vidéo et CV PDF envoyés, historique,
 * changement de statut (transitions permises), notes internes non visibles du candidat.
 */
export function RecruiterApplicationDetailScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { applicationId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<Message | null>(null);

  const fail = useCallback(
    (error: Parameters<typeof describeRecruiterError>[0]) => {
      const view = describeRecruiterError(error);
      if (view.sessionExpired) onSessionExpired();
      return view.key;
    },
    [onSessionExpired],
  );

  const fetchApplication = useCallback(async () => {
    setLoad({ status: "loading" });
    const result = await recruiterApi.application(token, applicationId);
    if (result.ok) {
      // Première ouverture : la candidature devient « consultée » (liste à rafraîchir au retour).
      markRecruiterChanged();
      setLoad({ status: "ready", application: result.data.application });
      return;
    }
    setLoad({ status: "error", key: fail(result.error) });
  }, [token, applicationId, fail]);

  useEffect(() => {
    void fetchApplication();
  }, [fetchApplication]);

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchApplication()}
        />
      </Screen>
    );
  }
  const { application } = load;
  const profile = application.profile;
  const withdrawn = application.status === "WITHDRAWN";

  const changeStatus = async (status: RecruiterStatus) => {
    setBusy(status);
    setMessage(null);
    const result = await recruiterApi.changeStatus(token, application.id, status);
    setBusy(null);
    if (!result.ok) {
      setMessage({ key: fail(result.error), ok: false });
      return;
    }
    markRecruiterChanged();
    setLoad({ status: "ready", application: result.data.application });
    setMessage({ key: "recruiter.application.statusSaved", ok: true });
  };
  const confirmStatus = (status: RecruiterStatus) =>
    Alert.alert(
      t("recruiter.application.confirmTitle", { status: t(`jobs.status.${status}`) }),
      status === "HIRED" || status === "REJECTED"
        ? t("recruiter.application.finalWarning")
        : undefined,
      [
        { text: t("sections.cancel"), style: "cancel" },
        { text: t("recruiter.application.confirm"), onPress: () => void changeStatus(status) },
      ],
    );

  const addNote = async () => {
    if (note.trim() === "") return;
    setBusy("note");
    setMessage(null);
    const result = await recruiterApi.addNote(token, application.id, note);
    setBusy(null);
    if (!result.ok) {
      setMessage({ key: fail(result.error), ok: false });
      return;
    }
    setNote("");
    setLoad({ status: "ready", application: result.data.application });
    setMessage({ key: "recruiter.application.noteSaved", ok: true });
  };

  const openCv = async () => {
    const url = recruiterApi.mediaUrl(application.id, "cv");
    if (url === null) return;
    setBusy("cv");
    try {
      const opened = await openPrivateFile(url, token, {
        name: "cv-candidat-choofcv.pdf",
        mimeType: "application/pdf",
        uti: "com.adobe.pdf",
      });
      if (!opened) setMessage({ key: "recruiter.application.cvFailed", ok: false });
    } catch {
      setMessage({ key: "recruiter.application.cvFailed", ok: false });
    } finally {
      setBusy(null);
    }
  };

  const videoUrl = recruiterApi.mediaUrl(application.id, "video");
  const photoUrl = recruiterApi.mediaUrl(application.id, "photo");

  return (
    <Screen>
      <Card
        title={
          profile === null
            ? t("recruiter.applications.withdrawnCandidate")
            : `${profile.profile.firstName} ${profile.profile.lastName}`
        }
      >
        {profile?.hasPhoto === true && photoUrl !== null ? (
          <Image
            source={{ uri: photoUrl, headers: { Authorization: `Bearer ${token}` } }}
            style={styles.photo}
            accessibilityLabel={t("recruiter.application.photo")}
          />
        ) : null}
        <AppText variant="label">{application.job.title}</AppText>
        <AppText variant="caption" tone="muted">
          {t("jobs.applications.sentOn", { date: formatDate(application.createdAt) })}
        </AppText>
        {withdrawn ? (
          <AppText tone="muted">{t("recruiter.application.withdrawnHint")}</AppText>
        ) : null}
      </Card>

      <Card title={t("jobs.applications.status")}>
        <AppText variant="subtitle">{t(`jobs.status.${application.status}`)}</AppText>
        <View style={jobStyles.actions}>
          {application.allowedStatuses
            .filter((status) => status !== "VIEWED")
            .map((status) => (
              <Button
                key={status}
                label={t(`recruiter.application.actions.${status}`)}
                variant={status === "REJECTED" ? "secondary" : "primary"}
                loading={busy === status}
                disabled={busy !== null}
                onPress={() => confirmStatus(status)}
              />
            ))}
        </View>
        {application.allowedStatuses.length === 0 ? (
          <AppText tone="muted">{t("recruiter.application.final")}</AppText>
        ) : null}
        <AppText variant="label">{t("jobs.applications.history")}</AppText>
        {application.history.map((entry, index) => (
          <AppText key={`${entry.to}-${String(index)}`} tone="muted">
            {t("recruiter.application.historyEntry", {
              status: t(`jobs.status.${entry.to}`),
              date: formatDate(entry.at),
              by: entry.by === null ? "" : t(`recruiter.application.by.${entry.by}`),
            })}
          </AppText>
        ))}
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

      <Card title={t("invitations.application.title")}>
        <View style={jobStyles.actions}>
          {application.allowedStatuses.length === 0 ? null : (
            <>
              <Button
                label={t("invitations.application.interview")}
                variant="secondary"
                onPress={() =>
                  navigation.navigate("ApplicationInvitation", {
                    applicationId: application.id,
                    kind: "INTERVIEW",
                  })
                }
              />
              <Button
                label={t("invitations.application.info")}
                variant="secondary"
                onPress={() =>
                  navigation.navigate("ApplicationInvitation", {
                    applicationId: application.id,
                    kind: "INFO_REQUEST",
                  })
                }
              />
            </>
          )}
          <Button
            label={t("invitations.application.list")}
            variant="secondary"
            onPress={() =>
              navigation.navigate("RecruiterInvitations", { applicationId: application.id })
            }
          />
        </View>
      </Card>

      {withdrawn ? null : (
        <Card title={t("recruiter.application.video")}>
          <AppText>{`${application.video.title} (${formatDuration(application.video.durationMs)})`}</AppText>
          {videoUrl === null ? null : <VideoPlayer uri={videoUrl} token={token} />}
          {application.cv === null ? (
            <AppText tone="muted">{t("jobs.applications.cvNone")}</AppText>
          ) : (
            <Button
              label={t("recruiter.application.openCv", { filename: application.cv.filename })}
              variant="secondary"
              loading={busy === "cv"}
              disabled={busy !== null}
              onPress={() => void openCv()}
            />
          )}
        </Card>
      )}

      {profile === null ? null : (
        <Card title={t("recruiter.application.profile")}>
          {profile.profile.headline === null ? null : (
            <AppText variant="label">{profile.profile.headline}</AppText>
          )}
          <Fact
            label={t("jobs.detail.location")}
            value={
              profile.profile.city === null
                ? t("jobs.detail.notSpecified")
                : referentialLabel(profile.profile.city, language)
            }
          />
          {profile.profile.mobilityRegions.length === 0 ? null : (
            <Fact
              label={t("profile.fields.mobility")}
              value={profile.profile.mobilityRegions
                .map((region) => referentialLabel(region, language))
                .join(", ")}
            />
          )}
          <Fact
            label={t("profile.sections.availability")}
            value={
              profile.profile.availability === null
                ? t("jobs.detail.notSpecified")
                : profile.profile.availability === "FROM_DATE" &&
                    profile.profile.availableFrom !== null
                  ? t("recruiter.application.availableFrom", {
                      date: profile.profile.availableFrom,
                    })
                  : t(`profile.availability.${profile.profile.availability}`)
            }
          />
          <AppText variant="label">{t("sections.experiences.title")}</AppText>
          {profile.experiences.length === 0 ? (
            <AppText tone="muted">{t("jobs.detail.notSpecified")}</AppText>
          ) : (
            profile.experiences.map((item, index) => (
              <AppText key={`e-${String(index)}`}>
                {`${item.jobTitle}${item.companyName === null ? "" : ` — ${item.companyName}`} (${item.startMonth} → ${item.isCurrent ? t("recruiter.application.now") : (item.endMonth ?? "")})`}
              </AppText>
            ))
          )}
          <AppText variant="label">{t("sections.educations.title")}</AppText>
          {profile.educations.length === 0 ? (
            <AppText tone="muted">{t("jobs.detail.notSpecified")}</AppText>
          ) : (
            profile.educations.map((item, index) => (
              <AppText key={`f-${String(index)}`}>
                {`${item.title}${item.institution === null ? "" : ` — ${item.institution}`}`}
              </AppText>
            ))
          )}
          <Fact
            label={t("jobs.detail.skills")}
            value={
              profile.skills.length === 0
                ? t("jobs.detail.notSpecified")
                : profile.skills.map((skill) => referentialLabel(skill, language)).join(", ")
            }
          />
          <Fact
            label={t("jobs.detail.languages")}
            value={
              profile.languages.length === 0
                ? t("jobs.detail.notSpecified")
                : profile.languages
                    .map(
                      (item) =>
                        `${referentialLabel(item.language, language)} (${t(`sections.languages.levels.${item.level}`)})`,
                    )
                    .join(", ")
            }
          />
        </Card>
      )}

      <Card title={t("recruiter.application.notes")}>
        <AppText variant="caption" tone="muted">
          {t("recruiter.application.notesHint")}
        </AppText>
        {application.notes.map((item) => (
          <View key={item.id} style={styles.note}>
            <AppText>{item.body}</AppText>
            <AppText variant="caption" tone="muted">
              {`${item.author === null ? "" : `${item.author.firstName ?? ""} ${item.author.lastName ?? ""} · `}${formatDate(item.createdAt)}`}
            </AppText>
          </View>
        ))}
        <Input
          label={t("recruiter.application.newNote")}
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={2000}
        />
        <Button
          label={t("recruiter.application.addNote")}
          variant="secondary"
          loading={busy === "note"}
          disabled={busy !== null || note.trim() === ""}
          onPress={() => void addNote()}
        />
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
  note: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
});
