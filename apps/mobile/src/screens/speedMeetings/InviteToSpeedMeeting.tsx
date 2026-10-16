import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native";
import {
  AppText,
  BottomSheet,
  Button,
  Card,
  Loading,
  useToast,
  SpeedMeetingAccent,
} from "../../components/index.ts";
import {
  describeSpeedMeetingError,
  markSpeedMeetingsChanged,
  type RecruiterSpeedMeeting,
  speedMeetingsApi,
} from "../../services/speedMeetings/index.ts";
import { spacing } from "../../theme/tokens.ts";
import { useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import { scheduleText } from "./SpeedMeetingParts.tsx";

/**
 * Invitation individuelle d'un candidat du fil des talents à un Speed Meeting publié ou en cours (CDC §9.4
 * « Invitation individuelle ou collective ») ; le candidat confirme en un clic.
 */
export function InviteToSpeedMeeting({ videoCvId }: { videoCvId: string }) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [meetings, setMeetings] = useState<RecruiterSpeedMeeting[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const show = async () => {
    setOpen(true);
    setMeetings(null);
    const result = await speedMeetingsApi.list(token);
    if (!result.ok) {
      setOpen(false);
      const view = describeSpeedMeetingError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    setMeetings(
      result.data.items.filter((item) => item.status === "PUBLISHED" || item.status === "LIVE"),
    );
  };

  const invite = async (meeting: RecruiterSpeedMeeting) => {
    setBusy(meeting.id);
    const result = await speedMeetingsApi.invite(token, meeting.id, [videoCvId]);
    setBusy(null);
    if (!result.ok) {
      const view = describeSpeedMeetingError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    const skipped = result.data.skipped[0]?.reason;
    markSpeedMeetingsChanged();
    setOpen(false);
    showToast(
      skipped === undefined
        ? t("speedMeetings.invite.sent")
        : t(
            `speedMeetings.invite.skipped.${skipped === "declined" ? "declined" : skipped === "already" ? "already" : "not_visible"}`,
          ),
    );
  };

  return (
    <SpeedMeetingAccent>
      <Card>
        <Button
          label={t("speedMeetings.invite.button")}
          variant="secondary"
          icon="speedMeeting"
          onPress={() => void show()}
        />
        <BottomSheet
          visible={open}
          onClose={() => setOpen(false)}
          title={t("speedMeetings.invite.title")}
        >
          {meetings === null ? (
            <Loading label={t("speedMeetings.feed.loading")} />
          ) : meetings.length === 0 ? (
            <AppText tone="muted">{t("speedMeetings.invite.none")}</AppText>
          ) : (
            meetings.map((meeting) => (
              <Button
                key={meeting.id}
                label={`${meeting.title} · ${scheduleText(meeting)}`}
                variant="secondary"
                loading={busy === meeting.id}
                onPress={() => void invite(meeting)}
                style={styles.option}
              />
            ))
          )}
        </BottomSheet>
      </Card>
    </SpeedMeetingAccent>
  );
}

const styles = StyleSheet.create({
  option: {
    marginBottom: spacing.xs,
  },
});
