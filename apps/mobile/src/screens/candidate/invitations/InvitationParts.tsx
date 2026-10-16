import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AppText } from "../../../components/index.ts";
import {
  formatDateTime,
  type InvitationInterview,
  invitationsChangeVersion,
} from "../../../services/invitations/index.ts";
import { Fact } from "../jobs/JobParts.tsx";

/** Au retour sur l'écran, recharge seulement si une invitation a changé ailleurs. */
export function useRefreshOnInvitationChanges(refresh: () => Promise<void>) {
  const seen = useRef(invitationsChangeVersion());
  useFocusEffect(
    useCallback(() => {
      const version = invitationsChangeVersion();
      if (version === seen.current) return;
      seen.current = version;
      void refresh();
    }, [refresh]),
  );
}

/** Modalité, date et heure, lieu ou consigne d'un entretien. */
export function InterviewFacts({ interview }: { interview: InvitationInterview }) {
  const { t } = useTranslation();
  return (
    <>
      <Fact
        label={t("invitations.interviewMode")}
        value={t(`invitations.modes.${interview.mode}`)}
      />
      <Fact label={t("invitations.interviewAt")} value={formatDateTime(interview.scheduledAt)} />
      {interview.details === null ? null : (
        <Fact
          label={
            interview.mode === "ON_SITE" ? t("invitations.place") : t("invitations.instructions")
          }
          value={interview.details}
        />
      )}
    </>
  );
}

/** Texte d'un bloc (message, question, réponse) avec son libellé. */
export function TextBlock({ label, text }: { label: string; text: string }) {
  return (
    <>
      <AppText variant="label">{label}</AppText>
      <AppText>{text}</AppText>
    </>
  );
}
