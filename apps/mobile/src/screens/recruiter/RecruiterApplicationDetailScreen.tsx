import { showConfirmation } from "../../services/confirmation.ts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import {
  AppText,
  Avatar,
  Badge,
  BottomSheet,
  Button,
  Card,
  ErrorState,
  Icon,
  IconButton,
  Input,
  Loading,
  Screen,
  Tag,
  TagList,
  useToast,
  type IconName,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  APPLICATION_STATUS_TONES,
  formatDate,
  type ApplicationStatus,
} from "../../services/jobs/index.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import {
  applicationPipeline,
  describeRecruiterError,
  markRecruiterChanged,
  primaryTransition,
  type PipelineStepState,
  type ReceivedApplicationDetail,
  recruiterApi,
  type RecruiterErrorKey,
  type RecruiterStatus,
} from "../../services/recruiter/index.ts";
import { formatDuration } from "../../services/videoCv/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import { FactChip, useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import { useOpenConversation } from "../messaging/MessagingParts.tsx";
import { VideoPlayer } from "../candidate/video/VideoCvParts.tsx";
import { matchingApi } from "../../services/matching/index.ts";
import { MatchPanel, useMatch } from "../matching/MatchParts.tsx";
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
 * changement de statut (transitions permises), notes internes non visibles du candidat ; score de correspondance
 * du candidat pour l'offre et ses raisons (§8).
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
  const [actionsOpen, setActionsOpen] = useState(false);
  const { showToast } = useToast();
  const conversation = useOpenConversation();
  // Score de correspondance du candidat pour l'offre (§8), calculé par l'API.
  const match = useMatch(
    useCallback(() => matchingApi.applicationMatch(token, applicationId), [token, applicationId]),
    describeRecruiterError,
    onSessionExpired,
  );

  // Ouverture de la conversation refusée par l'API (blocage, retrait, limite) : message éphémère.
  useEffect(() => {
    if (conversation.error !== null) showToast(conversation.error, { icon: "alert" });
  }, [conversation.error, showToast]);

  // Succès : message éphémère ; erreurs : affichées sur l'écran.
  useEffect(() => {
    if (message?.ok === true) {
      showToast(t(message.key));
      setMessage(null);
    }
  }, [message, showToast, t]);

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
    showConfirmation(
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
  const name =
    profile === null
      ? t("recruiter.applications.withdrawnCandidate")
      : `${profile.profile.firstName} ${profile.profile.lastName}`;
  const pipeline = applicationPipeline(application.status, application.history);
  const primary = primaryTransition(application.allowedStatuses);
  const canReject = application.allowedStatuses.includes("REJECTED");
  const final = application.allowedStatuses.length === 0;
  const others = application.allowedStatuses.filter(
    (status) => status !== "VIEWED" && status !== "REJECTED" && status !== primary,
  );
  const notSpecified = t("jobs.detail.notSpecified");

  const footer = final ? (
    <>
      <View style={styles.flex}>
        <AppText variant="caption" tone="muted">
          {withdrawn
            ? t("recruiter.application.withdrawnShort")
            : t("recruiter.application.decisionSaved")}
        </AppText>
        <Badge
          label={t(`jobs.status.${application.status}`)}
          tone={APPLICATION_STATUS_TONES[application.status]}
        />
      </View>
      <Button
        label={t("recruiter.application.moreActions")}
        variant="secondary"
        size="md"
        icon="more"
        onPress={() => setActionsOpen(true)}
      />
    </>
  ) : (
    <>
      {canReject ? (
        <Button
          label={t("recruiter.application.actions.REJECTED")}
          variant="danger"
          size="md"
          disabled={busy !== null}
          loading={busy === "REJECTED"}
          onPress={() => confirmStatus("REJECTED")}
        />
      ) : null}
      {primary === null ? null : (
        <Button
          label={t(`recruiter.application.actions.${primary}`)}
          iconEnd="arrowRight"
          disabled={busy !== null}
          loading={busy === primary}
          onPress={() => confirmStatus(primary)}
          style={styles.flex}
        />
      )}
      <IconButton
        icon="more"
        variant="tinted"
        label={t("recruiter.application.moreActions")}
        onPress={() => setActionsOpen(true)}
      />
    </>
  );

  return (
    <Screen footer={footer}>
      <View style={styles.context}>
        <View style={styles.contextIcon}>
          <Icon name="briefcase" size={18} color={colors.primary} />
        </View>
        <View style={styles.flex}>
          <AppText variant="caption" tone="muted">
            {t("recruiter.application.forJob")}
          </AppText>
          <AppText variant="label" numberOfLines={1}>
            {application.job.title}
          </AppText>
        </View>
      </View>

      <View style={styles.candidate}>
        <Avatar
          name={name}
          size={64}
          source={
            profile?.hasPhoto === true && photoUrl !== null
              ? { uri: photoUrl, headers: { Authorization: `Bearer ${token}` } }
              : undefined
          }
        />
        <View style={styles.flex}>
          <AppText variant="h2" accessibilityRole="header">
            {name}
          </AppText>
          {profile?.profile.headline == null ? null : (
            <AppText style={styles.strong}>{profile.profile.headline}</AppText>
          )}
          {profile?.profile.city == null ? null : (
            <FactChip icon="mapPin" label={referentialLabel(profile.profile.city, language)} />
          )}
        </View>
      </View>
      <View style={styles.statusRow}>
        <Badge
          label={t(`jobs.status.${application.status}`)}
          tone={APPLICATION_STATUS_TONES[application.status]}
        />
        <AppText variant="caption" tone="muted">
          {t("recruiter.application.receivedOn", { date: formatDate(application.createdAt) })}
        </AppText>
      </View>

      <Card padded={false}>
        <View style={styles.pipeline} accessibilityLabel={t(`jobs.status.${application.status}`)}>
          {pipeline.steps.map((step, index) => (
            <PipelineStepView
              key={step.status}
              first={index === 0}
              state={step.state}
              label={t(`recruiter.application.pipeline.${step.status}`)}
            />
          ))}
          <PipelineStepView
            first={false}
            state={pipeline.decision === null ? "upcoming" : "done"}
            decision={pipeline.decision}
            label={
              pipeline.decision === null
                ? t("recruiter.application.pipeline.DECISION")
                : t(`jobs.status.${pipeline.decision}`)
            }
          />
        </View>
      </Card>

      {withdrawn ? null : <MatchPanel state={match.state} onRetry={() => void match.reload()} />}

      {withdrawn ? (
        <View style={styles.notice}>
          <Icon name="info" size={18} color={colors.textSecondary} />
          <AppText variant="bodySmall" tone="muted" style={styles.flex}>
            {t("recruiter.application.withdrawnHint")}
          </AppText>
        </View>
      ) : (
        <Card title={t("recruiter.application.video")} icon="video">
          {videoUrl === null ? null : (
            <VideoPlayer
              uri={videoUrl}
              token={token}
              width={application.video.width}
              height={application.video.height}
            />
          )}
          <View>
            <AppText variant="label">{application.video.title}</AppText>
            <AppText variant="caption" tone="muted">
              {t("recruiter.application.videoSent", {
                duration: formatDuration(application.video.durationMs),
              })}
            </AppText>
          </View>
          {application.cv === null ? (
            <View style={styles.doc}>
              <Icon name="fileText" size={18} color={colors.textSecondary} />
              <AppText variant="bodySmall" tone="muted">
                {t("jobs.applications.cvNone")}
              </AppText>
            </View>
          ) : (
            <Button
              label={t("recruiter.application.openCv", { filename: application.cv.filename })}
              variant="secondary"
              size="md"
              icon="fileText"
              loading={busy === "cv"}
              disabled={busy !== null}
              onPress={() => void openCv()}
            />
          )}
        </Card>
      )}

      {profile === null ? null : (
        <>
          <Card padded={false}>
            <View style={styles.grid}>
              <InfoCell
                icon="calendar"
                label={t("profile.sections.availability")}
                value={
                  profile.profile.availability === null
                    ? notSpecified
                    : profile.profile.availability === "FROM_DATE" &&
                        profile.profile.availableFrom !== null
                      ? t("recruiter.application.availableFrom", {
                          date: profile.profile.availableFrom,
                        })
                      : t(`profile.availability.${profile.profile.availability}`)
                }
              />
              <InfoCell
                icon="globe"
                label={t("profile.fields.mobility")}
                value={
                  profile.profile.mobilityRegions.length === 0
                    ? notSpecified
                    : profile.profile.mobilityRegions
                        .map((region) => referentialLabel(region, language))
                        .join(", ")
                }
              />
              <InfoCell
                icon="clock"
                label={t("profile.fields.workTypes")}
                value={
                  profile.profile.workTypes.length === 0
                    ? notSpecified
                    : profile.profile.workTypes
                        .map((type) => (isWorkType(type) ? t(`profile.workTypes.${type}`) : type))
                        .join(", ")
                }
              />
              <InfoCell
                icon="languages"
                label={t("jobs.detail.languages")}
                value={
                  profile.languages.length === 0
                    ? notSpecified
                    : profile.languages
                        .map(
                          (item) =>
                            `${referentialLabel(item.language, language)} (${t(`sections.languages.levels.${item.level}`)})`,
                        )
                        .join(", ")
                }
              />
            </View>
          </Card>

          <View style={styles.section}>
            <AppText variant="h3" accessibilityRole="header">
              {t("jobs.detail.skills")}
            </AppText>
            {profile.skills.length === 0 ? (
              <AppText tone="muted">{notSpecified}</AppText>
            ) : (
              <TagList>
                {profile.skills.map((skill) => (
                  <Tag key={skill.id} label={referentialLabel(skill, language)} />
                ))}
              </TagList>
            )}
          </View>

          <Card title={t("sections.experiences.title")} icon="briefcase">
            {profile.experiences.length === 0 ? (
              <AppText tone="muted">{notSpecified}</AppText>
            ) : (
              profile.experiences.map((item, index) => (
                <View
                  key={`e-${String(index)}`}
                  style={[styles.entry, index > 0 && styles.entryBorder]}
                >
                  <AppText variant="label">{item.jobTitle}</AppText>
                  <AppText variant="caption" tone="muted">
                    {[
                      item.companyName,
                      `${item.startMonth} → ${item.isCurrent ? t("recruiter.application.now") : (item.endMonth ?? "")}`,
                    ]
                      .filter((part): part is string => part !== null)
                      .join(" · ")}
                  </AppText>
                </View>
              ))
            )}
          </Card>

          <Card title={t("sections.educations.title")} icon="grad">
            {profile.educations.length === 0 ? (
              <AppText tone="muted">{notSpecified}</AppText>
            ) : (
              profile.educations.map((item, index) => (
                <View
                  key={`f-${String(index)}`}
                  style={[styles.entry, index > 0 && styles.entryBorder]}
                >
                  <AppText variant="label">{item.title}</AppText>
                  {item.institution === null ? null : (
                    <AppText variant="caption" tone="muted">
                      {item.institution}
                    </AppText>
                  )}
                </View>
              ))
            )}
          </Card>
        </>
      )}

      <Card
        title={t("recruiter.application.notes")}
        icon="note"
        titleAside={
          <View style={styles.private}>
            <Icon name="lock" size={14} color={colors.textSecondary} />
            <AppText variant="caption" tone="muted">
              {t("recruiter.application.notesHint")}
            </AppText>
          </View>
        }
      >
        {application.notes.map((item) => (
          <View key={item.id} style={styles.note}>
            <AppText variant="caption" tone="muted" style={styles.strong}>
              {`${item.author === null ? "" : `${item.author.firstName ?? ""} ${item.author.lastName ?? ""} · `}${formatDate(item.createdAt)}`}
            </AppText>
            <AppText variant="bodySmall">{item.body}</AppText>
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
          size="md"
          icon="plus"
          loading={busy === "note"}
          disabled={busy !== null || note.trim() === ""}
          onPress={() => void addNote()}
        />
      </Card>

      <Card title={t("jobs.applications.history")} icon="clock">
        {[...application.history].reverse().map((entry, index, list) => (
          <View key={`${entry.to}-${String(index)}`} style={styles.timelineItem}>
            <View style={styles.timelineRail}>
              <View style={[styles.timelineDot, { backgroundColor: TIMELINE_COLORS[entry.to] }]} />
              {index === list.length - 1 ? null : <View style={styles.timelineLine} />}
            </View>
            <View style={styles.timelineText}>
              <AppText variant="label">{t(`jobs.status.${entry.to}`)}</AppText>
              <AppText variant="caption" tone="muted">
                {[
                  formatDate(entry.at),
                  entry.by === null ? null : t(`recruiter.application.byLong.${entry.by}`),
                ]
                  .filter((part): part is string => part !== null)
                  .join(" · ")}
              </AppText>
            </View>
          </View>
        ))}
      </Card>

      {message === null ? null : (
        <AppText tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(message.key)}
        </AppText>
      )}

      <BottomSheet
        visible={actionsOpen}
        onClose={() => setActionsOpen(false)}
        title={t("recruiter.application.moreActions")}
      >
        {/* Messagerie (§9.1) : sur une candidature reçue non retirée ; l'API contrôle la relation et le blocage. */}
        {application.status === "WITHDRAWN" ? null : (
          <ActionRow
            icon="message"
            label={t("messaging.writeToCandidate")}
            onPress={() => {
              setActionsOpen(false);
              void conversation.open({ applicationId: application.id });
            }}
          />
        )}
        {others.map((status) => (
          <ActionRow
            key={status}
            icon="arrowRight"
            label={t(`recruiter.application.actions.${status}`)}
            onPress={() => {
              setActionsOpen(false);
              confirmStatus(status);
            }}
          />
        ))}
        {final ? null : (
          <>
            <ActionRow
              icon="calendar"
              label={t("invitations.application.interview")}
              onPress={() => {
                setActionsOpen(false);
                navigation.navigate("ApplicationInvitation", {
                  applicationId: application.id,
                  kind: "INTERVIEW",
                });
              }}
            />
            <ActionRow
              icon="message"
              label={t("invitations.application.info")}
              onPress={() => {
                setActionsOpen(false);
                navigation.navigate("ApplicationInvitation", {
                  applicationId: application.id,
                  kind: "INFO_REQUEST",
                });
              }}
            />
          </>
        )}
        <ActionRow
          icon="send"
          label={t("invitations.application.list")}
          onPress={() => {
            setActionsOpen(false);
            navigation.navigate("RecruiterInvitations", { applicationId: application.id });
          }}
        />
      </BottomSheet>
    </Screen>
  );
}

const WORK_TYPE_KEYS = ["FULL_TIME", "PART_TIME", "INTERNSHIP", "MISSION"] as const;
const isWorkType = (value: string): value is (typeof WORK_TYPE_KEYS)[number] =>
  (WORK_TYPE_KEYS as readonly string[]).includes(value);

const TIMELINE_COLORS: Record<ApplicationStatus, string> = {
  SENT: colors.textTertiary,
  VIEWED: colors.info,
  SHORTLISTED: colors.primary,
  INTERVIEW: colors.accent,
  HIRED: colors.success,
  REJECTED: colors.error,
  WITHDRAWN: colors.textTertiary,
};

/** Une étape de la frise : pastille (franchie, en cours, à venir, décision) et libellé. */
function PipelineStepView({
  first,
  state,
  label,
  decision = null,
}: {
  first: boolean;
  state: PipelineStepState;
  label: string;
  decision?: "HIRED" | "REJECTED" | "WITHDRAWN" | null;
}) {
  const decided = decision !== null;
  const tone =
    decision === "HIRED"
      ? colors.success
      : decision === "REJECTED"
        ? colors.error
        : decision === "WITHDRAWN"
          ? colors.textTertiary
          : colors.primary;
  const reached = state !== "upcoming";
  return (
    <View style={styles.step}>
      {first ? null : <View style={[styles.stepLine, reached && { backgroundColor: tone }]} />}
      <View
        style={[
          styles.stepDot,
          state === "done" && { backgroundColor: tone, borderColor: tone },
          state === "current" && styles.stepDotCurrent,
        ]}
      >
        {state === "done" ? (
          <Icon
            name={decided && decision !== "HIRED" ? "x" : "check"}
            size={13}
            color={colors.onPrimary}
            strokeWidth={3}
          />
        ) : state === "current" ? (
          <View style={styles.stepInner} />
        ) : null}
      </View>
      <AppText
        variant="caption"
        tone={reached ? "default" : "subtle"}
        style={[styles.stepLabel, decided && { color: tone }]}
        numberOfLines={2}
      >
        {label}
      </AppText>
    </View>
  );
}

function InfoCell({ icon, label, value }: { icon: IconName; label: string; value: string }) {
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

function ActionRow({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
    >
      <View style={styles.actionIcon}>
        <Icon name={icon} size={20} color={colors.text} />
      </View>
      <AppText style={[styles.flex, styles.strong]}>{label}</AppText>
      <Icon name="chevronRight" size={18} color={colors.textTertiary} flipRtl />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  strong: {
    fontWeight: "600",
  },
  context: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    padding: spacing.ms,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  contextIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  candidate: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: -spacing.xs,
  },
  pipeline: {
    flexDirection: "row",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
  },
  step: {
    flex: 1,
    alignItems: "center",
    gap: 6,
  },
  stepLine: {
    position: "absolute",
    top: 11,
    end: "50%",
    width: "100%",
    height: 2,
    backgroundColor: colors.border,
  },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDotCurrent: {
    borderColor: colors.primary,
  },
  stepInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  stepLabel: {
    textAlign: "center",
    fontWeight: "600",
  },
  notice: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  doc: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.ms,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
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
  private: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  note: {
    gap: spacing.xs,
    padding: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: "#FBF6EC",
    borderWidth: 1,
    borderColor: "#F0E4CC",
  },
  timelineItem: {
    flexDirection: "row",
    gap: spacing.ms,
  },
  timelineRail: {
    width: 12,
    alignItems: "center",
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
  },
  timelineLine: {
    flex: 1,
    width: 2,
    marginTop: 4,
    backgroundColor: colors.border,
  },
  timelineText: {
    flex: 1,
    paddingBottom: spacing.ms,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 56,
    paddingVertical: spacing.sm,
  },
  pressed: {
    opacity: 0.7,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
});
