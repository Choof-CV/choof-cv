import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppText, Button, Card, Input, Screen } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { authApi, describeAuthError, type AuthErrorView } from "../../services/auth/index.ts";
import { useSession } from "../../state/SessionProvider.tsx";
import { FormError } from "./FormError.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "Verify">;

/** Secondes restantes avant de pouvoir redemander un code (décompte local, l'API fait foi). */
function useCountdown(initialSeconds: number) {
  const [deadline, setDeadline] = useState(() => Date.now() + initialSeconds * 1000);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  return { remaining, restart: (seconds: number) => setDeadline(Date.now() + seconds * 1000) };
}

export function VerifyScreen({ route }: Props) {
  const { t } = useTranslation();
  const { signIn } = useSession();
  const { identifier } = route.params;
  const [verification, setVerification] = useState(route.params.verification);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<AuthErrorView | null>(null);
  const countdown = useCountdown(verification?.resendAvailableInSeconds ?? 0);

  const submit = async () => {
    if (!/^\d{6}$/.test(code)) {
      setError({ key: "auth.errors.codeFormat", params: {}, fields: {}, needsVerification: false });
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await authApi.verify(identifier, code);
    if (result.ok) {
      await signIn(result.data);
      return;
    }
    setSubmitting(false);
    setError(describeAuthError(result.error));
  };

  const resend = async () => {
    setResending(true);
    setError(null);
    setResent(false);
    const result = await authApi.resendCode(identifier);
    setResending(false);
    if (result.ok) {
      setVerification(result.data.verification);
      setCode("");
      setResent(true);
      countdown.restart(result.data.verification.resendAvailableInSeconds);
      return;
    }
    const view = describeAuthError(result.error);
    if (view.key === "auth.errors.tooManyRequests") {
      countdown.restart(view.params["seconds"] ?? 60);
    }
    setError(view);
  };

  return (
    <Screen>
      <Card title={t("auth.verify.title")}>
        <AppText>
          {verification === undefined
            ? t("auth.verify.sentGeneric")
            : t("auth.verify.sentTo", {
                destination: verification.destination,
                minutes: Math.round(verification.expiresInSeconds / 60),
              })}
        </AppText>
        {__DEV__ ? (
          <AppText variant="caption" tone="muted">
            {t("auth.verify.devHint")}
          </AppText>
        ) : null}
        <Input
          label={t("auth.fields.code")}
          value={code}
          onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={6}
          onSubmitEditing={() => void submit()}
        />
        <FormError error={error} />
        {resent ? <AppText tone="success">{t("auth.verify.resent")}</AppText> : null}
        <Button
          label={t("auth.verify.submit")}
          onPress={() => void submit()}
          loading={submitting}
        />
      </Card>
      <Button
        label={t("auth.verify.resend")}
        variant="secondary"
        onPress={() => void resend()}
        loading={resending}
        disabled={countdown.remaining > 0}
      />
      {countdown.remaining > 0 ? (
        <AppText variant="caption" tone="muted">
          {t("auth.verify.resendIn", { seconds: countdown.remaining })}
        </AppText>
      ) : null}
    </Screen>
  );
}
