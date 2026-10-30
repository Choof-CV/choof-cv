import { createSingleFlight } from "../../services/singleFlight.ts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { AppText, Button, Icon, Screen, TextLink } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { authApi, describeAuthError, type AuthErrorView } from "../../services/auth/index.ts";
import { useSession } from "../../state/SessionProvider.tsx";
import { colors, colorScheme, radius, spacing } from "../../theme/tokens.ts";
import { FormError } from "./FormError.tsx";
import { haptic } from "../../services/haptics.ts";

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

export function VerifyScreen({ navigation, route }: Props) {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { signIn } = useSession();
  const { identifier } = route.params;
  const [verification, setVerification] = useState(route.params.verification);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<AuthErrorView | null>(null);
  const countdown = useCountdown(verification?.resendAvailableInSeconds ?? 0);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);

  const submit = async (value: string = code) =>
    mutation.current.run(async () => {
      if (!/^\d{6}$/.test(value)) {
        setError({
          key: "auth.errors.codeFormat",
          params: {},
          fields: {},
          needsVerification: false,
        });
        return;
      }
      setSubmitting(true);
      setError(null);
      const result = await authApi.verify(identifier, value);
      if (result.ok) {
        haptic("success");
        await signIn(result.data);
        return;
      }
      haptic("warning");
      setSubmitting(false);
      setError(describeAuthError(result.error));
    });

  const resend = async () =>
    mutation.current.run(async () => {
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
    });

  const onChangeCode = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    if (error !== null) setError(null);
    if (digits.length === 6 && !submitting) void submit(digits);
  };
  const failed = error !== null && !submitting;

  return (
    <Screen
      footer={
        <Button
          label={t("auth.verify.submit")}
          onPress={() => void submit()}
          loading={submitting}
          disabled={code.length < 6}
          style={styles.cta}
        />
      }
    >
      <View style={styles.icon}>
        <Icon
          name={/^[+\d]/.test(identifier.trim()) ? "phone" : "mail"}
          size={28}
          color={colors.primary}
        />
      </View>
      <View style={styles.head}>
        <AppText variant="h1" accessibilityRole="header">
          {t("auth.verify.title")}
        </AppText>
        <AppText tone="muted">
          {verification === undefined
            ? t("auth.verify.sentGeneric")
            : t("auth.verify.sentTo", {
                destination: verification.destination,
                minutes: Math.round(verification.expiresInSeconds / 60),
              })}
        </AppText>
        <TextLink label={t("auth.verify.edit")} onPress={() => navigation.goBack()} />
      </View>

      <Pressable
        accessibilityRole="none"
        onPress={() => inputRef.current?.focus()}
        style={styles.boxes}
      >
        {Array.from({ length: 6 }, (_, index) => {
          const digit = code[index] ?? "";
          const active =
            focused && !submitting && index === Math.min(code.length, 5) && code.length < 6;
          return (
            <View
              key={index}
              style={[
                styles.box,
                digit !== "" && styles.boxFilled,
                active && styles.boxActive,
                failed && styles.boxError,
              ]}
            >
              <AppText variant="h2" style={failed ? styles.digitError : undefined}>
                {digit}
              </AppText>
            </View>
          );
        })}
        <TextInput
          keyboardAppearance={colorScheme}
          ref={inputRef}
          value={code}
          onChangeText={onChangeCode}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          caretHidden
          accessibilityLabel={t("auth.fields.code")}
          style={styles.hiddenInput}
        />
      </Pressable>

      <FormError error={error} />
      {submitting ? (
        <View style={styles.row}>
          <ActivityIndicator color={colors.primary} />
          <AppText tone="muted">{t("auth.verify.checking")}</AppText>
        </View>
      ) : null}
      {resent ? (
        <View style={styles.row}>
          <Icon name="check" size={18} color={colors.success} strokeWidth={2.4} />
          <AppText tone="success">{t("auth.verify.resent")}</AppText>
        </View>
      ) : null}
      <View style={styles.row}>
        {countdown.remaining > 0 ? (
          <AppText tone="muted">
            {t("auth.verify.resendIn", { seconds: countdown.remaining })}
          </AppText>
        ) : (
          <>
            <AppText tone="muted">{t("auth.verify.noCode")}</AppText>
            {resending ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <TextLink label={t("auth.verify.resend")} onPress={() => void resend()} />
            )}
          </>
        )}
      </View>
      {__DEV__ ? (
        <View style={styles.devHint}>
          <Icon name="info" size={16} color={colors.accentInk} />
          <AppText variant="caption" style={styles.devHintText}>
            {t("auth.verify.devHint")}
          </AppText>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  icon: {
    width: 64,
    height: 64,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  head: {
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  boxes: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
    direction: "ltr",
  },
  // Cases du code : même langage que les champs (fond gris clair), case active en blanc à contour noir.
  box: {
    flex: 1,
    height: 60,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.surfaceMuted,
    backgroundColor: colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  boxFilled: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  boxActive: {
    borderColor: colors.primary,
    borderWidth: 2,
    backgroundColor: colors.surface,
  },
  boxError: {
    borderColor: colors.error,
    borderWidth: 2,
    backgroundColor: colors.errorTint,
  },
  digitError: {
    color: colors.error,
  },
  hiddenInput: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  devHint: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: colors.accentTint,
  },
  devHintText: {
    flex: 1,
    color: colors.accentInk,
  },
  cta: {
    flex: 1,
  },
});
