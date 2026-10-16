import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  BottomSheet,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  OptionChip,
  OptionGroup,
  Screen,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import type { ApiResult } from "../../services/api/types.ts";
import { discoveryApi } from "../../services/discovery/index.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import {
  type AttendanceAction,
  attendanceActions,
  canDecide,
  clockOf,
  describeSpeedMeetingError,
  markSpeedMeetingsChanged,
  meetingActions,
  type MeetingTransition,
  type RecruiterRegistration,
  type RecruiterSpeedMeeting,
  SPEED_MEETING_DECISIONS,
  type SpeedMeetingDecision,
  type SpeedMeetingErrorKey,
  speedMeetingsApi,
} from "../../services/speedMeetings/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import { useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import {
  ATTENDANCE_TONES,
  MEETING_STATUS_TONES,
  REGISTRATION_TONES,
  scheduleText,
} from "./SpeedMeetingParts.tsx";
import { refreshRegistrationPages } from "../../services/speedMeetings/registrationPages.ts";
import { WAITING_ROOM_POLL_MS } from "./SpeedMeetingDetailScreen.tsx";
import { LiveInterviewSheet } from "./LiveInterviewSheet.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterSpeedMeeting">;
type Load =
  | { status: "loading" }
  | { status: "error"; key: SpeedMeetingErrorKey }
  | {
      status: "ready";
      meeting: RecruiterSpeedMeeting;
      registrations: RecruiterRegistration[];
      /** Page suivante des inscriptions (pagination par curseur). */
      nextCursor: string | null;
    };

/**
 * Speed Meeting de l'entreprise (CDC §9.4) : tableau de bord (inscrits, présents, entretiens réalisés, résultats),
 * publication et alerte urgente, invitations, ouverture et clôture, annulation motivée ; déroulement : ordre de
 * passage, présence, appel, fin, absence ; décisions. Actualisation périodique pendant l'événement.
 */
export function RecruiterSpeedMeetingScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const { speedMeetingId } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const loadRef = useRef(load);
  loadRef.current = load;
  const reading = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [liveRegistration, setLiveRegistration] = useState<string | null>(null);
  const closeLive = useCallback(() => setLiveRegistration(null), []);
  const joinLive = useCallback(
    () => speedMeetingsApi.recruiterLive(token, speedMeetingId, liveRegistration ?? ""),
    [token, speedMeetingId, liveRegistration],
  );
  useEffect(() => {
    setLiveRegistration(null);
  }, [token, speedMeetingId]);

  const fetchAll = useCallback(
    async (quiet = false) => {
      if (reading.current) return;
      reading.current = true;
      try {
        const previous = loadRef.current;
        const loaded = quiet && previous.status === "ready" ? previous.registrations : [];
        if (!quiet) setLoad({ status: "loading" });
        const [meeting, registrations] = await Promise.all([
          speedMeetingsApi.get(token, speedMeetingId),
          refreshRegistrationPages(
            (cursor) => speedMeetingsApi.registrations(token, speedMeetingId, { cursor }),
            loaded,
          ),
        ]);
        if (!meeting.ok || !registrations.ok) {
          const error = !meeting.ok ? meeting.error : registrations.ok ? null : registrations.error;
          if (error === null) return;
          const view = describeSpeedMeetingError(error);
          setLiveRegistration(null);
          if (view.sessionExpired) onSessionExpired();
          if (!quiet) setLoad({ status: "error", key: view.key });
          return;
        }
        setLoad({
          status: "ready",
          meeting: meeting.data.speedMeeting,
          registrations: registrations.data.items,
          nextCursor: registrations.data.nextCursor,
        });
      } finally {
        reading.current = false;
      }
    },
    [token, speedMeetingId, onSessionExpired],
  );

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const live = load.status === "ready" && load.meeting.status === "LIVE";
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void fetchAll(true), WAITING_ROOM_POLL_MS);
    return () => clearInterval(timer);
  }, [live, fetchAll]);

  /** Appel à l'API puis relecture ; erreur : message éphémère (codes stables). */
  const run = async (key: string, call: () => Promise<ApiResult<unknown>>, done?: string) => {
    setBusy(key);
    const result = await call();
    setBusy(null);
    if (!result.ok) {
      const view = describeSpeedMeetingError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
    } else {
      markSpeedMeetingsChanged();
      if (done !== undefined) showToast(done);
    }
    await fetchAll(true);
    return result.ok;
  };

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchAll()}
        />
      </Screen>
    );
  }
  const { meeting, registrations, nextCursor } = load;
  const loadMore = async () => {
    if (nextCursor === null || reading.current) return;
    reading.current = true;
    try {
      setBusy("more");
      const result = await speedMeetingsApi.registrations(token, meeting.id, {
        cursor: nextCursor,
      });
      setBusy(null);
      if (!result.ok) {
        showToast(t(describeSpeedMeetingError(result.error).key), { icon: "alert" });
        return;
      }
      setLoad((current) =>
        current.status !== "ready"
          ? current
          : {
              ...current,
              registrations: [
                ...current.registrations,
                ...result.data.items.filter(
                  (item) => !current.registrations.some((known) => known.id === item.id),
                ),
              ],
              nextCursor: result.data.nextCursor,
            },
      );
    } finally {
      reading.current = false;
      setBusy(null);
    }
  };
  const actions = meetingActions(meeting);
  const { dashboard } = meeting;

  const transition = (name: MeetingTransition) =>
    void run(
      name,
      () => speedMeetingsApi.transition(token, meeting.id, name),
      t(`speedMeetings.recruiter.done.${name}`),
    );
  const inviteFavorites = async () => {
    setBusy("invite");
    const favorites = await discoveryApi.favorites(token);
    setBusy(null);
    if (!favorites.ok) {
      showToast(t(describeSpeedMeetingError(favorites.error).key), { icon: "alert" });
      return;
    }
    const ids = favorites.data.items.map((item) => item.candidate.id).slice(0, 50);
    if (ids.length === 0) {
      showToast(t("speedMeetings.recruiter.noFavorites"));
      return;
    }
    setBusy("invite");
    const result = await speedMeetingsApi.invite(token, meeting.id, ids);
    setBusy(null);
    if (!result.ok) {
      showToast(t(describeSpeedMeetingError(result.error).key), { icon: "alert" });
      return;
    }
    markSpeedMeetingsChanged();
    showToast(
      t("speedMeetings.recruiter.invited", {
        count: result.data.invited,
        skipped: result.data.skipped.length,
      }),
    );
    await fetchAll(true);
  };

  return (
    <Screen>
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
      <AppText variant="h1" accessibilityRole="header">
        {meeting.title}
      </AppText>
      <AppText tone="muted">
        {`${scheduleText(meeting)} · ${t(`speedMeetings.mode.${meeting.mode}`)} · ${referentialLabel(meeting.city, language)}`}
      </AppText>

      {meeting.removal === null ? null : (
        <Card title={t("speedMeetings.recruiter.removedTitle")} icon="alert">
          <AppText>
            {t("speedMeetings.recruiter.removedReason", { reason: meeting.removal.reason })}
          </AppText>
        </Card>
      )}

      <Card title={t("speedMeetings.dashboard.title")} icon="inbox">
        <View style={styles.grid}>
          {(
            [
              ["confirmed", dashboard.confirmed],
              ["waitlisted", dashboard.waitlisted],
              ["invited", dashboard.invited],
              ["checkedIn", dashboard.checkedIn],
              ["done", dashboard.done],
              ["noShow", dashboard.noShow],
            ] as const
          ).map(([key, value]) => (
            <View key={key} style={styles.metric}>
              <AppText variant="h2">{String(value)}</AppText>
              <AppText variant="caption" tone="muted">
                {t(`speedMeetings.dashboard.${key}`)}
              </AppText>
            </View>
          ))}
        </View>
        <AppText variant="caption" tone="muted">
          {t("speedMeetings.dashboard.places", { left: meeting.placesLeft, total: meeting.places })}
        </AppText>
        <AppText variant="label">{t("speedMeetings.dashboard.results")}</AppText>
        <AppText variant="bodySmall">
          {SPEED_MEETING_DECISIONS.map(
            (decision) =>
              `${t(`speedMeetings.decision.${decision}`)} : ${String(dashboard.decisions[decision])}`,
          ).join(" · ")}
        </AppText>
        {meeting.alert === null ? null : (
          <AppText variant="caption" tone="muted">
            {t("speedMeetings.dashboard.alert", { count: meeting.alert.count })}
          </AppText>
        )}
      </Card>

      <Card title={t("speedMeetings.recruiter.actions")}>
        <View style={styles.actions}>
          {actions.canEdit ? (
            <Button
              label={t("speedMeetings.recruiter.edit")}
              variant="secondary"
              size="md"
              onPress={() =>
                navigation.navigate("SpeedMeetingEditor", { speedMeetingId: meeting.id })
              }
            />
          ) : null}
          {actions.canPublish ? (
            <Button
              label={t("speedMeetings.recruiter.publish")}
              size="md"
              loading={busy === "publish"}
              onPress={() => transition("publish")}
            />
          ) : null}
          {actions.canAlert ? (
            <Button
              label={t("speedMeetings.recruiter.alert")}
              variant="secondary"
              size="md"
              icon="bell"
              loading={busy === "alert"}
              onPress={() => transition("alert")}
            />
          ) : null}
          {actions.canInvite ? (
            <Button
              label={t("speedMeetings.recruiter.inviteFavorites")}
              variant="secondary"
              size="md"
              icon="send"
              loading={busy === "invite"}
              onPress={() => void inviteFavorites()}
            />
          ) : null}
          {actions.canOpen ? (
            <Button
              label={t("speedMeetings.recruiter.open")}
              size="md"
              loading={busy === "open"}
              onPress={() => transition("open")}
            />
          ) : null}
          {actions.canClose ? (
            <Button
              label={t("speedMeetings.recruiter.close")}
              size="md"
              loading={busy === "close"}
              onPress={() => transition("close")}
            />
          ) : null}
          {actions.canCancel ? (
            <Button
              label={t("speedMeetings.recruiter.cancel")}
              variant="tertiary"
              size="md"
              onPress={() => setCancelOpen(true)}
            />
          ) : null}
        </View>
        {meeting.status === "DRAFT" && meeting.urgent ? (
          <AppText variant="caption" tone="muted">
            {t("speedMeetings.recruiter.alertHint")}
          </AppText>
        ) : null}
      </Card>

      <Card title={t("speedMeetings.recruiter.registrations")} count={registrations.length}>
        {registrations.length === 0 ? (
          <AppText tone="muted">{t("speedMeetings.recruiter.noRegistrations")}</AppText>
        ) : (
          registrations.map((registration) => (
            <RegistrationRow
              key={registration.id}
              registration={registration}
              meetingStatus={meeting.status}
              busy={busy}
              onLive={
                meeting.status === "LIVE" &&
                meeting.mode === "REMOTE" &&
                registration.attendance === "IN_INTERVIEW"
                  ? () => setLiveRegistration(registration.id)
                  : undefined
              }
              onAttendance={(action) =>
                void run(`${registration.id}:${action}`, () =>
                  speedMeetingsApi.attendance(token, meeting.id, registration.id, action),
                )
              }
              onDecision={(decision) =>
                void run(`${registration.id}:decision`, () =>
                  speedMeetingsApi.decide(token, meeting.id, registration.id, decision),
                )
              }
              onProfile={
                registration.candidate.videoCvId === null
                  ? undefined
                  : () =>
                      navigation.navigate("RecruiterCandidateDetail", {
                        videoCvId: registration.candidate.videoCvId ?? "",
                      })
              }
              language={language}
            />
          ))
        )}
        {nextCursor === null ? null : (
          <Button
            label={t("speedMeetings.recruiter.more")}
            variant="tertiary"
            size="sm"
            loading={busy === "more"}
            onPress={() => void loadMore()}
          />
        )}
      </Card>

      <BottomSheet
        visible={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={t("speedMeetings.recruiter.cancelTitle")}
        footer={
          <Button
            label={t("speedMeetings.recruiter.cancelConfirm")}
            style={styles.flex}
            disabled={reason.trim() === ""}
            loading={busy === "cancel"}
            onPress={() =>
              void run("cancel", () =>
                speedMeetingsApi.cancel(token, meeting.id, reason.trim()),
              ).then((ok) => {
                if (ok) setCancelOpen(false);
              })
            }
          />
        }
      >
        <Input
          label={t("speedMeetings.recruiter.cancelReason")}
          value={reason}
          onChangeText={setReason}
          multiline
          maxLength={1000}
        />
      </BottomSheet>
      <LiveInterviewSheet
        visible={
          liveRegistration !== null &&
          live &&
          registrations.some(
            (r) =>
              r.id === liveRegistration &&
              r.status === "CONFIRMED" &&
              r.attendance === "IN_INTERVIEW",
          )
        }
        onClose={closeLive}
        join={joinLive}
      />
    </Screen>
  );
}

function RegistrationRow({
  registration,
  meetingStatus,
  busy,
  onAttendance,
  onDecision,
  onProfile,
  onLive,
  language,
}: {
  registration: RecruiterRegistration;
  meetingStatus: RecruiterSpeedMeeting["status"];
  busy: string | null;
  onAttendance: (action: AttendanceAction) => void;
  onDecision: (decision: SpeedMeetingDecision) => void;
  onProfile?: () => void;
  onLive?: () => void;
  language: Parameters<typeof referentialLabel>[1];
}) {
  const { t } = useTranslation();
  const { candidate } = registration;
  const order =
    registration.slot === null
      ? registration.waitlistPosition === null
        ? null
        : t("speedMeetings.detail.waitlistValue", { position: registration.waitlistPosition })
      : t("speedMeetings.detail.slotValue", {
          order: registration.slot.index + 1,
          time: clockOf(registration.slot.startsAt),
        });
  return (
    <View style={styles.row}>
      <AppText variant="label">{`${candidate.firstName} ${candidate.lastName}`}</AppText>
      {candidate.headline === null ? null : (
        <AppText variant="bodySmall">{candidate.headline}</AppText>
      )}
      <AppText variant="caption" tone="muted">
        {[
          candidate.city === null ? null : referentialLabel(candidate.city, language),
          t("speedMeetings.detail.years", { count: candidate.experienceYears }),
          order,
        ]
          .filter((part): part is string => part !== null)
          .join(" · ")}
      </AppText>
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
      <View style={styles.actions}>
        {onLive ? (
          <Button label={t("speedMeetings.session.join")} size="sm" icon="video" onPress={onLive} />
        ) : null}
        {attendanceActions(registration, meetingStatus).map((action) => (
          <Button
            key={action}
            label={t(`speedMeetings.attendanceAction.${action}`)}
            size="sm"
            variant={action === "call" ? "primary" : "secondary"}
            loading={busy === `${registration.id}:${action}`}
            onPress={() => onAttendance(action)}
          />
        ))}
        {onProfile === undefined ? null : (
          <Button
            label={t("speedMeetings.recruiter.profile")}
            size="sm"
            variant="tertiary"
            onPress={onProfile}
          />
        )}
      </View>
      {canDecide(registration) ? (
        <OptionGroup>
          {SPEED_MEETING_DECISIONS.map((decision) => (
            <OptionChip
              key={decision}
              label={t(`speedMeetings.decision.${decision}`)}
              selected={registration.decision === decision}
              onPress={() => onDecision(decision)}
            />
          ))}
        </OptionGroup>
      ) : null}
    </View>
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
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: spacing.ms,
  },
  metric: {
    width: "33%",
    gap: 2,
  },
  row: {
    gap: 6,
    paddingVertical: spacing.ms,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    borderRadius: radius.sm,
  },
});
