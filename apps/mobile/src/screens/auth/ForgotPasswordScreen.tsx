import { createSingleFlight } from "../../services/singleFlight.ts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Input, Screen, TextLink } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { authApi, describeAuthError, type AuthErrorView } from "../../services/auth/index.ts";
import { spacing } from "../../theme/tokens.ts";
import { FormError } from "./FormError.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "ForgotPassword">;
type Step = { kind: "request" } | { kind: "reset"; destination: string } | { kind: "done" };

const formError = (
  key: AuthErrorView["key"],
  fields: AuthErrorView["fields"] = {},
): AuthErrorView => ({
  key,
  params: {},
  fields,
  needsVerification: false,
});

/**
 * Récupération du mot de passe (CDC §9.2 « récupération », §11) : demande d'un code envoyé au téléphone ou à
 * l'adresse du compte (réponse identique si le compte n'existe pas), puis nouveau mot de passe avec ce code. Toutes
 * les sessions du compte sont fermées ; l'utilisateur se reconnecte.
 */
export function ForgotPasswordScreen({ navigation, route }: Props) {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const [identifier, setIdentifier] = useState(route.params?.identifier ?? "");
  const [step, setStep] = useState<Step>({ kind: "request" });
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<AuthErrorView | null>(null);

  const request = async () =>
    mutation.current.run(async () => {
      if (identifier.trim() === "") {
        setError(
          formError("auth.errors.invalidForm", { identifier: "auth.errors.identifierRequired" }),
        );
        return;
      }
      setSubmitting(true);
      setError(null);
      const result = await authApi.forgotPassword(identifier.trim());
      setSubmitting(false);
      if (!result.ok) {
        setError(describeAuthError(result.error));
        return;
      }
      setStep({ kind: "reset", destination: result.data.verification.destination });
    });

  const reset = async () =>
    mutation.current.run(async () => {
      if (!/^\d{6}$/.test(code)) {
        setError(formError("auth.errors.codeFormat"));
        return;
      }
      if (password.length < 8 || password.length > 128) {
        setError(
          formError("auth.errors.passwordLength", { password: "auth.errors.passwordLength" }),
        );
        return;
      }
      if (password !== confirmation) {
        setError(formError("auth.errors.passwordMismatch"));
        return;
      }
      setSubmitting(true);
      setError(null);
      const result = await authApi.resetPassword(identifier.trim(), code, password);
      setSubmitting(false);
      if (!result.ok) {
        setError(describeAuthError(result.error));
        return;
      }
      setStep({ kind: "done" });
    });

  if (step.kind === "done") {
    return (
      <Screen
        footer={
          <Button
            label={t("auth.forgot.toLogin")}
            onPress={() => navigation.replace("Login")}
            style={styles.cta}
          />
        }
      >
        <AppText variant="h1" accessibilityRole="header">
          {t("auth.forgot.doneTitle")}
        </AppText>
        <AppText tone="muted">{t("auth.forgot.doneMessage")}</AppText>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <Button
          label={step.kind === "request" ? t("auth.forgot.send") : t("auth.forgot.submit")}
          onPress={() => void (step.kind === "request" ? request() : reset())}
          loading={submitting}
          style={styles.cta}
        />
      }
    >
      <View style={styles.head}>
        <AppText variant="h1" accessibilityRole="header">
          {t("auth.forgot.title")}
        </AppText>
        <AppText tone="muted">
          {step.kind === "request"
            ? t("auth.forgot.subtitle")
            : t("auth.forgot.codeSent", { destination: step.destination })}
        </AppText>
      </View>
      <Input
        label={t("auth.fields.identifier")}
        placeholder={t("auth.fields.identifierPlaceholder")}
        icon={/^[+\d]/.test(identifier.trim()) ? "phone" : "mail"}
        value={identifier}
        onChangeText={setIdentifier}
        editable={step.kind === "request"}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        error={error?.fields.identifier === undefined ? undefined : t(error.fields.identifier)}
      />
      {step.kind === "reset" ? (
        <>
          <Input
            label={t("auth.forgot.code")}
            value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={6}
          />
          <Input
            label={t("auth.forgot.newPassword")}
            icon="lock"
            revealable
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            autoComplete="new-password"
            textContentType="newPassword"
            error={error?.fields.password === undefined ? undefined : t(error.fields.password)}
          />
          <Input
            label={t("auth.forgot.confirmPassword")}
            icon="lock"
            revealable
            secureTextEntry
            value={confirmation}
            onChangeText={setConfirmation}
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <TextLink label={t("auth.forgot.resend")} onPress={() => void request()} />
        </>
      ) : null}
      <FormError error={error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  cta: {
    flex: 1,
  },
});
