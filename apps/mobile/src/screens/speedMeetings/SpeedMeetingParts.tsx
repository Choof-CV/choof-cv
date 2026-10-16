import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText, Badge, type BadgeTone, SpeedMeetingAccent } from "../../components/index.ts";
import type { Language } from "../../i18n/languages.ts";
import { formatCalendarDate } from "../../services/jobs/index.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import type {
  Attendance,
  RegistrationStatus,
  SpeedMeetingStatus,
} from "../../services/speedMeetings/index.ts";
import { colors, radius, shadow, spacing } from "../../theme/tokens.ts";
import { FactChip } from "../candidate/jobs/JobParts.tsx";

// Éléments d'affichage partagés du Speed Meeting (Lot 9, CDC §9.4).

export const MEETING_STATUS_TONES: Readonly<Record<SpeedMeetingStatus, BadgeTone>> = {
  DRAFT: "neutral",
  PUBLISHED: "primary",
  LIVE: "success",
  ENDED: "neutral",
  CANCELLED: "error",
  REMOVED: "error",
};
export const REGISTRATION_TONES: Readonly<Record<RegistrationStatus, BadgeTone>> = {
  INVITED: "accent",
  CONFIRMED: "success",
  WAITLISTED: "warning",
  DECLINED: "neutral",
  CANCELLED: "neutral",
};
export const ATTENDANCE_TONES: Readonly<Record<Attendance, BadgeTone>> = {
  NONE: "neutral",
  CHECKED_IN: "info",
  IN_INTERVIEW: "success",
  DONE: "primary",
  NO_SHOW: "error",
};

interface CardMeeting {
  title: string;
  status: SpeedMeetingStatus;
  urgent: boolean;
  date: string;
  startTime: string;
  endTime: string;
  mode: "IN_PERSON" | "REMOTE";
  city: { labelFr: string; labelAr: string };
  places: number;
  placesLeft: number;
}

/** Date et horaires (heure du Maroc) : « 15/01/2027 · 10:00 – 11:00 ». */
export function scheduleText(meeting: Pick<CardMeeting, "date" | "startTime" | "endTime">): string {
  return `${formatCalendarDate(meeting.date)} · ${meeting.startTime} – ${meeting.endTime}`;
}

/** Carte d'un événement : intitulé, entreprise, urgence, statut, horaires, mode et ville, places. */
export function SpeedMeetingCard({
  meeting,
  company,
  language,
  onPress,
  children,
}: {
  meeting: CardMeeting;
  company?: string;
  language: Language;
  onPress: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <SpeedMeetingAccent>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("speedMeetings.card.open", { title: meeting.title })}
        onPress={onPress}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      >
        <View style={styles.badges}>
          {meeting.urgent ? (
            <Badge label={t("speedMeetings.urgent")} tone="accentSolid" icon="bell" />
          ) : null}
          <Badge
            label={t(`speedMeetings.status.${meeting.status}`)}
            tone={MEETING_STATUS_TONES[meeting.status]}
          />
        </View>
        {company === undefined ? null : (
          <AppText variant="label" tone="muted">
            {company}
          </AppText>
        )}
        <AppText variant="h3">{meeting.title}</AppText>
        <View style={styles.facts}>
          <FactChip icon="calendar" label={scheduleText(meeting)} />
          <FactChip
            icon={meeting.mode === "REMOTE" ? "video" : "mapPin"}
            label={`${t(`speedMeetings.mode.${meeting.mode}`)} · ${referentialLabel(meeting.city, language)}`}
          />
          <FactChip
            icon="user"
            label={t("speedMeetings.card.places", {
              left: meeting.placesLeft,
              total: meeting.places,
            })}
          />
        </View>
        {children}
      </Pressable>
    </SpeedMeetingAccent>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    ...shadow.soft,
    padding: spacing.md,
    gap: spacing.xs,
  },
  pressed: {
    opacity: 0.85,
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  facts: {
    gap: 4,
    marginTop: spacing.xs,
  },
});
