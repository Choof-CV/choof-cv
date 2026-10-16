import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Card, Input, Screen } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  describeInvitationError,
  INTERVIEW_MODES,
  type InterviewForm,
  type InterviewFormError,
  interviewInput,
  type InvitationErrorKey,
  invitationsApi,
  markInvitationsChanged,
} from "../../../services/invitations/index.ts";
import { jobStyles, useCandidateSession } from "../../candidate/jobs/JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "ApplicationInvitation">;

/**
 * Sur une candidature reçue (Lot 3.I, CDC §7.4) : inviter à un entretien (présentiel ou téléphone, date et heure,
 * lieu ou consigne) ou demander une information (une question). Ni messagerie ni pièce jointe ; pas d'entretien
 * vidéo dans l'application (A2).
 */
export function ApplicationInvitationScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { applicationId, kind } = route.params;
  const [form, setForm] = useState<InterviewForm>({
    mode: "ON_SITE",
    date: "",
    time: "",
    details: "",
    message: "",
  });
  const [question, setQuestion] = useState("");
  const [fieldError, setFieldError] = useState<{
    field: "date" | "time" | "details";
    error: InterviewFormError;
  } | null>(null);
  const [error, setError] = useState<InvitationErrorKey | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const send = async () => {
    setError(null);
    setFieldError(null);
    let result;
    if (kind === "INTERVIEW") {
      const checked = interviewInput(form);
      if (!checked.ok) {
        setFieldError({ field: checked.field, error: checked.error });
        return;
      }
      setSending(true);
      result = await invitationsApi.inviteToInterview(token, applicationId, checked.input);
    } else {
      setSending(true);
      result = await invitationsApi.requestInfo(token, applicationId, question.trim());
    }
    setSending(false);
    if (!result.ok) {
      const view = describeInvitationError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setError(view.key);
      return;
    }
    markInvitationsChanged();
    setSent(true);
  };
  const errorOf = (field: "date" | "time" | "details") =>
    fieldError?.field === field ? t(fieldError.error) : undefined;

  if (sent) {
    return (
      <Screen>
        <Card
          title={
            kind === "INTERVIEW"
              ? t("invitations.form.sentInterview")
              : t("invitations.form.sentInfo")
          }
        >
          <View style={jobStyles.actions}>
            <Button
              label={t("invitations.application.list")}
              onPress={() => navigation.replace("RecruiterInvitations", { applicationId })}
            />
            <Button
              label={t("invitations.back")}
              variant="secondary"
              onPress={() => navigation.goBack()}
            />
          </View>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      {kind === "INTERVIEW" ? (
        <Card title={t("invitations.application.interview")}>
          <AppText variant="caption" tone="muted">
            {t("invitations.form.noVideo")}
          </AppText>
          <AppText variant="label">{t("invitations.form.mode")}</AppText>
          <View style={jobStyles.actions}>
            {INTERVIEW_MODES.map((mode) => (
              <Button
                key={mode}
                label={t(`invitations.modes.${mode}`)}
                variant="secondary"
                selected={form.mode === mode}
                onPress={() => setForm({ ...form, mode })}
              />
            ))}
          </View>
          <Input
            label={t("invitations.form.date")}
            value={form.date}
            onChangeText={(date) => setForm({ ...form, date })}
            placeholder="2026-10-15"
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            error={errorOf("date")}
          />
          <Input
            label={t("invitations.form.time")}
            value={form.time}
            onChangeText={(time) => setForm({ ...form, time })}
            placeholder="14:30"
            keyboardType="numbers-and-punctuation"
            maxLength={5}
            error={errorOf("time")}
          />
          <Input
            label={
              form.mode === "ON_SITE"
                ? t("invitations.form.place")
                : t("invitations.form.instructions")
            }
            value={form.details}
            onChangeText={(details) => setForm({ ...form, details })}
            maxLength={200}
            error={errorOf("details")}
          />
          <Input
            label={t("invitations.form.message")}
            value={form.message}
            onChangeText={(message) => setForm({ ...form, message })}
            multiline
            maxLength={1000}
          />
        </Card>
      ) : (
        <Card title={t("invitations.application.info")}>
          <Input
            label={t("invitations.form.question")}
            value={question}
            onChangeText={setQuestion}
            multiline
            maxLength={1000}
          />
        </Card>
      )}
      {error === null ? null : (
        <AppText tone="danger" accessibilityRole="alert">
          {t(error)}
        </AppText>
      )}
      <Button
        label={t("invitations.form.send")}
        loading={sending}
        disabled={sending || (kind === "INFO_REQUEST" && question.trim() === "")}
        onPress={() => void send()}
      />
    </Screen>
  );
}
