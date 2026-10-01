import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AppText, Button, Card, Input, Screen } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { authApi, describeAuthError, type AuthErrorView } from "../../services/auth/index.ts";
import { useSession } from "../../state/SessionProvider.tsx";
import { FormError } from "./FormError.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "Login">;

export function LoginScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { signIn } = useSession();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<AuthErrorView | null>(null);

  const submit = async () => {
    if (identifier.trim() === "" || password === "") {
      setError({
        key: "auth.errors.invalidForm",
        params: {},
        fields: identifier.trim() === "" ? { identifier: "auth.errors.identifierRequired" } : {},
        needsVerification: false,
      });
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await authApi.login(identifier.trim(), password);
    if (result.ok) {
      await signIn(result.data);
      return;
    }
    const view = describeAuthError(result.error);
    if (view.needsVerification) {
      // Compte créé mais non vérifié : nouvel envoi du code, puis saisie.
      const resent = await authApi.resendCode(identifier.trim());
      setSubmitting(false);
      navigation.navigate("Verify", {
        identifier: identifier.trim(),
        verification: resent.ok ? resent.data.verification : undefined,
      });
      return;
    }
    setSubmitting(false);
    setError(view);
  };

  return (
    <Screen>
      <Card title={t("auth.login.title")}>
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
          error={error?.fields.identifier === undefined ? undefined : t(error.fields.identifier)}
        />
        <Input
          label={t("auth.fields.password")}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          onSubmitEditing={() => void submit()}
        />
        <FormError error={error} />
        <Button label={t("auth.login.submit")} onPress={() => void submit()} loading={submitting} />
      </Card>
      <AppText tone="muted">{t("auth.login.noAccount")}</AppText>
      <Button
        label={t("auth.login.toRegister")}
        variant="secondary"
        onPress={() => navigation.replace("Register")}
      />
    </Screen>
  );
}
