import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Card,
  ErrorState,
  IconButton,
  Loading,
  Screen,
  Tag,
  TagList,
  TextLink,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import {
  type CandidateAction,
  candidateActions,
  type CandidateSpeedMeeting,
  clockOf,
  describeSpeedMeetingError,
  markSpeedMeetingsChanged,
  type SpeedMeetingErrorView,
  speedMeetingsApi,
} from "../../services/speedMeetings/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import { Fact, useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import { ReportSheet } from "../messaging/MessagingParts.tsx";
import { LiveInterviewSheet } from "./LiveInterviewSheet.tsx";
import {
  ATTENDANCE_TONES,
  MEETING_STATUS_TONES,
  REGISTRATION_TONES,
  scheduleText,
} from "./SpeedMeetingParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "SpeedMeetingDetail">;
type Load =
  | { status: "loading" }
  | { status: "error"; error: SpeedMeetingErrorView }
  | { status: "ready"; meeting: CandidateSpeedMeeting };

/** Actualisation de la salle d'attente (temps réel par actualisation périodique, D-054). */
export const WAITING_ROOM_POLL_MS = 5000;

/**
 * Speed Meeting vu par le candidat (CDC §9.4) : informations, critères, inscription en un clic (ou confirmation
 * d'invitation), refus, désinscription, liste d'attente, créneau ; pendant l'événement à distance : salle d'attente
 * virtuelle, rang de passage, « c'est votre tour » avec le lien de visio ; décision ; signalement.
 */
export function SpeedMeetingDetailScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const { speedMeetingId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState<CandidateAction | null>(null);
  const [reporting, setReporting] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const closeLive = useCallback(() => setLiveOpen(false), []);
  const joinLive = useCallback(
    () => speedMeetingsApi.candidateLive(token, speedMeetingId),
    [token, speedMeetingId],
  );
  useEffect(() => {
    setLiveOpen(false);
  }, [token, speedMeetingId]);

  const fetchMeeting = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoad({ status: "loading" });
      const result = await speedMeetingsApi.detail(token, speedMeetingId);
      if (result.ok) {
        setLoad({ status: "ready", meeting: result.data.speedMeeting });
        return;
      }
      const view = describeSpeedMeetingError(result.error);
      setLiveOpen(false);
      if (view.sessionExpired) onSessionExpired();
      if (!quiet) setLoad({ status: "error", error: view });
    },
    [token, speedMeetingId, onSessionExpired],
  );

  useEffect(() => {
    void fetchMeeting();
  }, [fetchMeeting]);

  const meeting = load.status === "ready" ? load.meeting : null;
  const actions = meeting === null ? null : candidateActions(meeting);
  const polling = meeting?.status === "LIVE" && meeting.registration?.status === "CONFIRMED";

  // Pendant l'événement : rang de passage et appel actualisés.
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => void fetchMeeting(true), WAITING_ROOM_POLL_MS);
    return () => clearInterval(timer);
  }, [polling, fetchMeeting]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight:
        meeting === null
          ? undefined
          : () => (
              <IconButton
                icon="flag"
                label={t("speedMeetings.detail.report")}
                onPress={() => setReporting(true)}
              />
            ),
    });
  }, [navigation, meeting, t]);

  const act = async (action: CandidateAction) => {
    setBusy(action);
    const result = await speedMeetingsApi.act(token, speedMeetingId, action);
    setBusy(null);
    if (!result.ok) {
      const view = describeSpeedMeetingError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      await fetchMeeting(true);
      return;
    }
    markSpeedMeetingsChanged();
    setLoad({ status: "ready", meeting: result.data.speedMeeting });
    const status = result.data.speedMeeting.registration?.status;
    showToast(
      status === undefined ? t("speedMeetings.detail.updated") : t(`speedMeetings.toast.${status}`),
    );
  };

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.error.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchMeeting()}
        />
      </Screen>
    );
  }
  if (meeting === null || actions === null) return null;
  const registration = meeting.registration;
  const label = (ref: { labelFr: string; labelAr: string } | null) =>
    ref === null ? t("speedMeetings.detail.any") : referentialLabel(ref, language);

  const footer = actions.canRegister ? (
    <Button
      label={
        actions.confirmsInvitation
          ? t("speedMeetings.actions.confirm")
          : meeting.placesLeft > 0
            ? t("speedMeetings.actions.register")
            : t("speedMeetings.actions.waitlist")
      }
      loading={busy === "register"}
      onPress={() => void act("register")}
      style={styles.flex}
    />
  ) : actions.canCheckIn ? (
    <Button
      label={t("speedMeetings.actions.checkIn")}
      icon="video"
      loading={busy === "check-in"}
      onPress={() => void act("check-in")}
      style={styles.flex}
    />
  ) : undefined;

  return (
    <Screen footer={footer}>
      <View style={styles.badges}>
        {meeting.urgent ? (
          <Badge label={t("speedMeetings.urgent")} tone="accentSolid" icon="bell" />
        ) : null}
        <Badge
          label={t(`speedMeetings.status.${meeting.status}`)}
          tone={MEETING_STATUS_TONES[meeting.status]}
        />
        <Badge label={t(`speedMeetings.access.${meeting.access}`)} dot={false} />
      </View>
      <AppText variant="label" tone="muted">
        {meeting.company.name}
      </AppText>
      <TextLink
        label={t("companySpace.open")}
        onPress={() => navigation.navigate("CompanySpace", { companyId: meeting.company.id })}
      />
      <AppText variant="h1" accessibilityRole="header">
        {meeting.title}
      </AppText>

      {registration?.session != null ? (
        <Card title={t("speedMeetings.session.title")} icon="video">
          <AppText>{t("speedMeetings.session.yourTurn")}</AppText>
          {registration.session.live.available ? (
            <Button
              label={t("speedMeetings.session.join")}
              icon="video"
              onPress={() => setLiveOpen(true)}
            />
          ) : null}
          {registration.session.visioUrl === null ? null : (
            <Button
              label={
                registration.session.live.available
                  ? t("liveInterview.external")
                  : t("speedMeetings.session.join")
              }
              variant={registration.session.live.available ? "secondary" : "primary"}
              icon="video"
              onPress={() => void Linking.openURL(registration.session?.visioUrl ?? "")}
            />
          )}
          {registration.session.live.available ? null : (
            <AppText variant="caption" tone="muted">
              {t("speedMeetings.session.liveUnavailable")}
            </AppText>
          )}
        </Card>
      ) : null}

      {registration === null ? (
        meeting.access === "REGISTRATION" && !meeting.eligible ? (
          <Card>
            <AppText tone="muted">{t("speedMeetings.detail.notEligible")}</AppText>
          </Card>
        ) : null
      ) : (
        <Card title={t("speedMeetings.detail.myRegistration")}>
          <View style={styles.badges}>
            <Badge
              label={t(`speedMeetings.registration.${registration.status}`)}
              tone={REGISTRATION_TONES[registration.status]}
            />
            {registration.attendance === "NONE" ? null : (
              <Badge
                label={t(`speedMeetings.attendance.${registration.attendance}`)}
                tone={ATTENDANCE_TONES[registration.attendance]}
              />
            )}
          </View>
          {registration.slot === null ? null : (
            <Fact
              label={t("speedMeetings.detail.slot")}
              value={t("speedMeetings.detail.slotValue", {
                order: registration.slot.index + 1,
                time: clockOf(registration.slot.startsAt),
              })}
            />
          )}
          {registration.waitlistPosition === null ? null : (
            <Fact
              label={t("speedMeetings.detail.waitlist")}
              value={t("speedMeetings.detail.waitlistValue", {
                position: registration.waitlistPosition,
              })}
            />
          )}
          {registration.queue === null ? null : (
            <View style={styles.waiting}>
              <AppText variant="label">{t("speedMeetings.waiting.title")}</AppText>
              <AppText>
                {t("speedMeetings.waiting.position", {
                  position: registration.queue.position,
                  present: registration.queue.present,
                })}
              </AppText>
              <AppText variant="caption" tone="muted">
                {registration.queue.interviewInProgress
                  ? t("speedMeetings.waiting.inProgress")
                  : t("speedMeetings.waiting.soon")}
              </AppText>
            </View>
          )}
          {registration.decision === null ? null : (
            <Fact
              label={t("speedMeetings.detail.decision")}
              value={t(`speedMeetings.decision.${registration.decision}`)}
            />
          )}
          <View style={styles.actions}>
            {actions.canDecline ? (
              <Button
                label={t("speedMeetings.actions.decline")}
                variant="secondary"
                loading={busy === "decline"}
                onPress={() => void act("decline")}
              />
            ) : null}
            {actions.canUnregister ? (
              <Button
                label={t("speedMeetings.actions.unregister")}
                variant="tertiary"
                loading={busy === "unregister"}
                onPress={() => void act("unregister")}
              />
            ) : null}
          </View>
        </Card>
      )}

      <Card>
        <Fact label={t("speedMeetings.detail.when")} value={scheduleText(meeting)} />
        <Fact
          label={t("speedMeetings.detail.where")}
          value={[
            t(`speedMeetings.mode.${meeting.mode}`),
            referentialLabel(meeting.city, language),
            meeting.address,
          ]
            .filter((part): part is string => part !== null)
            .join(" · ")}
        />
        <Fact
          label={t("speedMeetings.detail.format")}
          value={t("speedMeetings.detail.formatValue", {
            minutes: meeting.interviewMinutes,
            left: meeting.placesLeft,
            total: meeting.places,
          })}
        />
        {meeting.cancelReason === null ? null : (
          <Fact label={t("speedMeetings.detail.cancelReason")} value={meeting.cancelReason} />
        )}
      </Card>

      <Card title={t("speedMeetings.detail.criteria")}>
        <Fact label={t("jobs.detail.occupation")} value={label(meeting.criteria.occupation)} />
        <Fact label={t("speedMeetings.detail.region")} value={label(meeting.criteria.region)} />
        <Fact
          label={t("jobs.detail.experience")}
          value={
            meeting.criteria.minExperienceYears === null
              ? t("speedMeetings.detail.any")
              : t("speedMeetings.detail.years", { count: meeting.criteria.minExperienceYears })
          }
        />
        {meeting.criteria.skills.length === 0 ? null : (
          <TagList>
            {meeting.criteria.skills.map((skill) => (
              <Tag key={skill.id} label={referentialLabel(skill, language)} kind="required" />
            ))}
          </TagList>
        )}
        {meeting.criteria.availableByEvent ? (
          <AppText variant="caption" tone="muted">
            {t("speedMeetings.detail.availableByEvent")}
          </AppText>
        ) : null}
      </Card>

      {meeting.description === null ? null : (
        <Card title={t("jobs.detail.description")}>
          <AppText>{meeting.description}</AppText>
        </Card>
      )}
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        target={{ type: "SPEED_MEETING", id: meeting.id }}
      />
      <LiveInterviewSheet
        visible={
          liveOpen && meeting.status === "LIVE" && registration?.attendance === "IN_INTERVIEW"
        }
        onClose={closeLive}
        join={joinLive}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  waiting: {
    gap: 4,
    padding: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: colors.infoTint,
  },
});
