import { createSingleFlight } from "../../services/singleFlight.ts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Input, Logo, Screen, TextLink } from "../../components/index.ts";
import { spacing } from "../../theme/tokens.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { authApi, describeAuthError, type AuthErrorView } from "../../services/auth/index.ts";
import { useSession } from "../../state/SessionProvider.tsx";
import { FormError } from "./FormError.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "Login">;

export function LoginScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { signIn } = useSession();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<AuthErrorView | null>(null);

  const submit = async () =>
    mutation.current.run(async () => {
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
    });

  return (
    <Screen
      footer={
        <Button
          label={t("auth.login.submit")}
          onPress={() => void submit()}
          loading={submitting}
          style={styles.cta}
        />
      }
    >
      <View style={styles.head}>
        <Logo size={56} />
        <AppText variant="h1" accessibilityRole="header">
          {t("auth.login.title")}
        </AppText>
        <AppText tone="muted">{t("auth.login.subtitle")}</AppText>
      </View>
      <Input
        label={t("auth.fields.identifier")}
        placeholder={t("auth.fields.identifierPlaceholder")}
        icon={/^[+\d]/.test(identifier.trim()) ? "phone" : "mail"}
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
        icon="lock"
        revealable
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <FormError error={error} />
      <TextLink
        label={t("auth.login.forgot")}
        onPress={() => navigation.navigate("ForgotPassword", { identifier: identifier.trim() })}
      />
      <View style={styles.switch}>
        <AppText tone="muted">{t("auth.login.noAccount")}</AppText>
        <TextLink
          label={t("auth.login.toRegister")}
          onPress={() => navigation.replace("Register")}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.ms,
  },
  switch: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  cta: {
    flex: 1,
  },
});
