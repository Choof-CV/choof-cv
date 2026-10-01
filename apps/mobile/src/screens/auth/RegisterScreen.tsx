import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Card, Checkbox, Input, Screen } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  authApi,
  describeAuthError,
  type AuthErrorKey,
  type AuthErrorView,
  type Role,
} from "../../services/auth/index.ts";
import { spacing } from "../../theme/tokens.ts";
import { FormError } from "./FormError.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "Register">;

const ROLE_HINTS = {
  CANDIDATE: "auth.register.roleCandidateHint",
  RECRUITER: "auth.register.roleRecruiterHint",
} as const;

/** Contrôles locaux avant envoi (l'API revalide tout). */
function validate(form: {
  role: Role | null;
  identifier: string;
  password: string;
  confirmation: string;
  consents: boolean;
}): AuthErrorView | null {
  const fields: AuthErrorView["fields"] & { confirmation?: AuthErrorKey } = {};
  if (form.role === null) fields.role = "auth.errors.roleRequired";
  if (form.identifier.trim() === "") fields.identifier = "auth.errors.identifierRequired";
  if (form.password.length < 8 || form.password.length > 128)
    fields.password = "auth.errors.passwordLength";
  if (form.password !== form.confirmation) fields.confirmation = "auth.errors.passwordMismatch";
  if (!form.consents) fields.consents = "auth.errors.consentsRequired";
  return Object.keys(fields).length === 0
    ? null
    : { key: "auth.errors.invalidForm", params: {}, fields, needsVerification: false };
}

export function RegisterScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const [role, setRole] = useState<Role | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [consents, setConsents] = useState({ terms: false, privacy: false, dataProcessing: false });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<
    (AuthErrorView & { fields: { confirmation?: AuthErrorKey } }) | null
  >(null);

  const allConsents = consents.terms && consents.privacy && consents.dataProcessing;
  const fieldError = (key: AuthErrorKey | undefined) => (key === undefined ? undefined : t(key));

  const submit = async () => {
    const invalid = validate({ role, identifier, password, confirmation, consents: allConsents });
    if (invalid !== null || role === null) {
      setError(invalid);
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await authApi.register({
      role,
      identifier: identifier.trim(),
      password,
      consents: { terms: true, privacy: true, dataProcessing: true },
    });
    setSubmitting(false);
    if (result.ok) {
      navigation.navigate("Verify", {
        identifier: identifier.trim(),
        verification: result.data.verification,
      });
      return;
    }
    setError(describeAuthError(result.error));
  };

  return (
    <Screen>
      <Card title={t("auth.register.title")}>
        <AppText variant="label">{t("auth.register.roleQuestion")}</AppText>
        <View style={styles.roles}>
          {(["CANDIDATE", "RECRUITER"] as const).map((option) => (
            <View key={option} style={styles.role}>
              <Button
                label={t(`auth.roles.${option}`)}
                variant="secondary"
                selected={role === option}
                onPress={() => setRole(option)}
                accessibilityHint={t(ROLE_HINTS[option])}
              />
              <AppText variant="caption" tone="muted" style={styles.roleHint}>
                {t(ROLE_HINTS[option])}
              </AppText>
            </View>
          ))}
        </View>
        {error?.fields.role === undefined ? null : (
          <AppText variant="caption" tone="danger">
            {t(error.fields.role)}
          </AppText>
        )}
        <Input
          label={t("auth.fields.identifier")}
          placeholder={t("auth.fields.identifierPlaceholder")}
          value={identifier}
          onChangeText={setIdentifier}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          keyboardType="email-address"
          error={fieldError(error?.fields.identifier)}
        />
        <Input
          label={t("auth.fields.password")}
          placeholder={t("auth.fields.passwordHint")}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
          error={fieldError(error?.fields.password)}
        />
        <Input
          label={t("auth.fields.passwordConfirm")}
          value={confirmation}
          onChangeText={setConfirmation}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
          error={fieldError(error?.fields.confirmation)}
        />
      </Card>
      <Card title={t("auth.register.consentsTitle")}>
        <Checkbox
          label={t("auth.register.consentTerms")}
          checked={consents.terms}
          onChange={(terms) => setConsents({ ...consents, terms })}
          invalid={error?.fields.consents !== undefined}
        />
        <Checkbox
          label={t("auth.register.consentPrivacy")}
          checked={consents.privacy}
          onChange={(privacy) => setConsents({ ...consents, privacy })}
          invalid={error?.fields.consents !== undefined}
        />
        <Checkbox
          label={t("auth.register.consentData")}
          checked={consents.dataProcessing}
          onChange={(dataProcessing) => setConsents({ ...consents, dataProcessing })}
          invalid={error?.fields.consents !== undefined}
        />
        <AppText variant="caption" tone="muted">
          {t("auth.register.legalPending")}
        </AppText>
        {error?.fields.consents === undefined ? null : (
          <AppText variant="caption" tone="danger">
            {t(error.fields.consents)}
          </AppText>
        )}
      </Card>
      <FormError error={error} />
      <Button
        label={t("auth.register.submit")}
        onPress={() => void submit()}
        loading={submitting}
      />
      <AppText tone="muted">{t("auth.register.haveAccount")}</AppText>
      <Button
        label={t("auth.register.toLogin")}
        variant="secondary"
        onPress={() => navigation.replace("Login")}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  roles: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  role: {
    flex: 1,
    gap: spacing.xs,
  },
  roleHint: {
    textAlign: "center",
  },
});
