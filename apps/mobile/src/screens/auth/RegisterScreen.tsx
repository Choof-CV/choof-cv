import { usePreventRemove } from "@react-navigation/native";
import { createSingleFlight } from "../../services/singleFlight.ts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View, type ScrollViewInstance } from "react-native";
import {
  AppText,
  BottomSheet,
  Button,
  Checkbox,
  Icon,
  Input,
  Logo,
  Screen,
  TextLink,
  type IconName,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import {
  authApi,
  describeAuthError,
  type AuthErrorKey,
  type AuthErrorView,
  type Role,
} from "../../services/auth/index.ts";
import { colors, radius, shadow, spacing } from "../../theme/tokens.ts";
import { FormError } from "./FormError.tsx";
import { signupSource } from "../../services/acquisition/index.ts";
import { apiClient } from "../../services/api/index.ts";
import {
  acceptedDocuments,
  fetchConsentDocuments,
  isLocalDemoBundle,
  type ConsentSnapshot,
} from "../../services/auth/consentDocuments.ts";

type Props = NativeStackScreenProps<RootStackParamList, "Register">;
type Step = 1 | 2 | 3;
type Consent = "terms" | "privacy" | "dataProcessing";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^(\+212|0)[5-7]\d{8}$/;
const looksLikePhone = (value: string) => /^[+\d]/.test(value.trim());

/** Contrôles locaux de l'étape 2 (l'API revalide tout). */
function credentialChecks(identifier: string, password: string, confirmation: string) {
  const compact = identifier.replace(/\s/g, "");
  return {
    identifierOk: EMAIL.test(compact) || PHONE.test(compact),
    passwordOk: password.length >= 8 && password.length <= 128,
    confirmationOk: confirmation.length > 0 && confirmation === password,
  };
}

/**
 * Inscription en trois étapes (CDC §6.1, §15 « Inscription ») : type de compte, identifiants, consentements.
 * Progression visible ; le retour (bouton ou geste) revient d'abord à l'étape précédente.
 */
export function RegisterScreen({ navigation, route }: Props) {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { language } = useLanguage();
  const [step, setStep] = useState<Step>(1);
  const [role, setRole] = useState<Role | null>(route.params?.role ?? null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [touched, setTouched] = useState({
    identifier: false,
    password: false,
    confirmation: false,
  });
  const [consents, setConsents] = useState<Record<Consent, boolean>>({
    terms: false,
    privacy: false,
    dataProcessing: false,
  });
  const [consentsInvalid, setConsentsInvalid] = useState(false);
  const [legalSheet, setLegalSheet] = useState(false);
  const [documents, setDocuments] = useState<ConsentSnapshot[]>([]);
  const [displayed, setDisplayed] = useState<string[]>([]);
  const [documentError, setDocumentError] = useState<AuthErrorView | null>(null);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentRevision, setDocumentRevision] = useState(0);
  const [selectedDocument, setSelectedDocument] = useState<ConsentSnapshot>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<AuthErrorView | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Retour natif (bouton ou geste) : revenir à l’étape précédente sans retirer l’écran.
  usePreventRemove(step > 1, () => {
    setStep((current) => (current > 1 ? ((current - 1) as Step) : current));
  });
  useEffect(() => {
    navigation.setOptions({ headerBackButtonMenuEnabled: false });
  }, [navigation]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step]);
  useEffect(() => {
    if (step !== 3) return;
    let active = true;
    setDocuments([]);
    setDisplayed([]);
    setSelectedDocument(undefined);
    setDocumentError(null);
    setDocumentsLoading(true);
    setConsentsInvalid(false);
    setConsents({ terms: false, privacy: false, dataProcessing: false });
    void fetchConsentDocuments(apiClient, language).then((result) => {
      if (!active) return;
      setDocumentsLoading(false);
      if (result.ok) setDocuments(result.data.items);
      else setDocumentError(describeAuthError(result.error));
    });
    return () => {
      active = false;
    };
  }, [step, language, documentRevision]);

  const checks = credentialChecks(identifier, password, confirmation);
  const allConsents = consents.terms && consents.privacy && consents.dataProcessing;
  const phone = looksLikePhone(identifier);

  const next = async () =>
    mutation.current.run(async () => {
      setError(null);
      if (step === 1) {
        if (role !== null) setStep(2);
        return;
      }
      if (step === 2) {
        setTouched({ identifier: true, password: true, confirmation: true });
        if (checks.identifierOk && checks.passwordOk && checks.confirmationOk) setStep(3);
        return;
      }
      const consentDocuments = acceptedDocuments(documents, displayed);
      if (!allConsents || role === null || consentDocuments === null) {
        setConsentsInvalid(true);
        return;
      }
      setSubmitting(true);
      const source = await signupSource.pending();
      const result = await authApi.register({
        role,
        identifier: identifier.trim(),
        password,
        consents: { terms: true, privacy: true, dataProcessing: true },
        // Textes légaux lus dans cette langue (ContentPage, repli sur le français) : version acceptée enregistrée.
        language,
        consentDocuments,
        ...(source === null ? {} : { source }),
      });
      setSubmitting(false);
      if (result.ok) {
        void signupSource.clear();
        navigation.navigate("Verify", {
          identifier: identifier.trim(),
          verification: result.data.verification,
        });
        return;
      }
      const view = describeAuthError(result.error);
      setError(view);
      // Erreur sur un identifiant (déjà utilisé, invalide) : retour à l'étape concernée.
      if (view.fields.identifier !== undefined || view.key === "auth.errors.alreadyRegistered")
        setStep(2);
    });

  const identifierError = (): string | undefined => {
    if (error?.fields.identifier !== undefined) return t(error.fields.identifier);
    if (touched.identifier && identifier.trim() === "") return t("auth.errors.identifierRequired");
    if (touched.identifier && !checks.identifierOk) return t("auth.errors.invalidIdentifier");
    return undefined;
  };
  const fieldError = (key: AuthErrorKey | undefined) => (key === undefined ? undefined : t(key));

  const titles = [
    t("auth.register.steps.role"),
    t("auth.register.steps.credentials"),
    t("auth.register.steps.consents"),
  ];
  const cta =
    step === 3
      ? {
          label: t("auth.register.submit"),
          disabled: documentsLoading || documentError !== null || documents.length !== 3,
        }
      : { label: t("auth.register.next"), disabled: step === 1 && role === null };

  return (
    <Screen
      scrollRef={scrollRef}
      footer={
        <Button
          label={cta.label}
          onPress={() => void next()}
          loading={submitting}
          disabled={cta.disabled}
          style={styles.cta}
        />
      }
    >
      <View
        style={styles.progress}
        accessibilityRole="progressbar"
        accessibilityLabel={t("auth.register.stepOf", { current: step, total: 3 })}
      >
        <View style={styles.bars}>
          {[1, 2, 3].map((index) => (
            <View key={index} style={[styles.bar, index <= step && styles.barOn]} />
          ))}
        </View>
        <AppText variant="label" tone="muted">
          {`${t("auth.register.stepOf", { current: step, total: 3 })} · ${titles[step - 1] ?? ""}`}
        </AppText>
      </View>

      {step === 1 ? (
        <View style={styles.step}>
          <Logo size={56} />
          <AppText variant="h1" accessibilityRole="header">
            {t("auth.register.roleTitle")}
          </AppText>
          <AppText tone="muted">{t("auth.register.roleSubtitle")}</AppText>
          <View style={styles.stack} accessibilityRole="radiogroup">
            <RoleCard
              icon="video"
              title={t("auth.roles.CANDIDATE")}
              subtitle={t("auth.register.roleCandidateHint")}
              description={t("auth.register.roleCandidateDescription")}
              selected={role === "CANDIDATE"}
              onPress={() => setRole("CANDIDATE")}
            />
            <RoleCard
              icon="building"
              title={t("auth.roles.RECRUITER")}
              subtitle={t("auth.register.roleRecruiterHint")}
              description={t("auth.register.roleRecruiterDescription")}
              selected={role === "RECRUITER"}
              onPress={() => setRole("RECRUITER")}
            />
          </View>
          <View style={styles.hint}>
            <Icon name="info" size={16} color={colors.textSecondary} />
            <AppText variant="caption" tone="muted" style={styles.hintText}>
              {t("auth.register.oneSpace")}
            </AppText>
          </View>
        </View>
      ) : null}

      {step === 2 ? (
        <View style={styles.step}>
          <AppText variant="h1" accessibilityRole="header">
            {t("auth.register.credentialsTitle")}
          </AppText>
          <AppText tone="muted">{t("auth.register.credentialsSubtitle")}</AppText>
          <View style={styles.form}>
            <Input
              label={t("auth.fields.identifier")}
              placeholder={t("auth.fields.identifierPlaceholder")}
              icon={phone ? "phone" : "mail"}
              value={identifier}
              onChangeText={setIdentifier}
              onBlur={() =>
                identifier !== "" && setTouched((current) => ({ ...current, identifier: true }))
              }
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              keyboardType="email-address"
              error={identifierError()}
              helper={
                checks.identifierOk
                  ? t(phone ? "auth.register.codeBySms" : "auth.register.codeByEmail")
                  : undefined
              }
              helperSuccess={checks.identifierOk}
            />
            <Input
              label={t("auth.fields.password")}
              icon="lock"
              revealable
              value={password}
              onChangeText={setPassword}
              onBlur={() =>
                password !== "" && setTouched((current) => ({ ...current, password: true }))
              }
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              error={
                fieldError(error?.fields.password) ??
                (touched.password && !checks.passwordOk
                  ? t("auth.errors.passwordLength")
                  : undefined)
              }
            />
            <View style={styles.rules}>
              <Rule ok={password.length >= 8} label={t("auth.register.ruleLength")} />
              <Rule ok={/\d/.test(password)} label={t("auth.register.ruleDigit")} />
            </View>
            <Input
              label={t("auth.fields.passwordConfirm")}
              icon="lock"
              revealable
              value={confirmation}
              onChangeText={setConfirmation}
              onBlur={() =>
                confirmation !== "" && setTouched((current) => ({ ...current, confirmation: true }))
              }
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              error={
                touched.confirmation && !checks.confirmationOk
                  ? t("auth.errors.passwordMismatch")
                  : undefined
              }
              helper={checks.confirmationOk ? t("auth.register.passwordsMatch") : undefined}
              helperSuccess={checks.confirmationOk}
            />
          </View>
          <FormError error={error?.fields.identifier === undefined ? error : null} />
        </View>
      ) : null}

      {step === 3 ? (
        <View style={styles.step}>
          <AppText variant="h1" accessibilityRole="header">
            {t("auth.register.consentsTitle")}
          </AppText>
          <AppText tone="muted">{t("auth.register.consentsSubtitle")}</AppText>
          {isLocalDemoBundle(documents) ? (
            <AppText tone="danger">{t("auth.register.localDemo")}</AppText>
          ) : null}
          <View style={styles.stack}>
            {(
              [
                ["terms", "auth.register.consentTerms"],
                ["privacy", "auth.register.consentPrivacy"],
                ["dataProcessing", "auth.register.consentData"],
              ] as const
            ).map(([key, label]) => (
              <Checkbox
                key={key}
                card
                label={t(label)}
                checked={consents[key]}
                invalid={consentsInvalid}
                disabled={
                  documentsLoading ||
                  documentError !== null ||
                  !documents.some(
                    (page) =>
                      page.kind ===
                      { terms: "TERMS", privacy: "PRIVACY", dataProcessing: "DATA_PROCESSING" }[
                        key
                      ],
                  )
                }
                onChange={(checked) => {
                  const kind = {
                    terms: "TERMS",
                    privacy: "PRIVACY",
                    dataProcessing: "DATA_PROCESSING",
                  }[key];
                  const page = documents.find((document) => document.kind === kind);
                  if (checked && (!page || !displayed.includes(page.id))) {
                    setSelectedDocument(page);
                    if (page) setDisplayed((ids) => [...new Set([...ids, page.id])]);
                    setLegalSheet(true);
                    return;
                  }
                  setConsents({ ...consents, [key]: checked });
                  setConsentsInvalid(false);
                }}
              />
            ))}
          </View>
          <TextLink
            label={t("auth.register.readDocuments")}
            onPress={() => {
              setSelectedDocument(undefined);
              setLegalSheet(true);
            }}
          />
          {documentsLoading ? <AppText tone="muted">{t("common.loading")}</AppText> : null}
          <FormError error={documentError} />
          {!documentsLoading && documentError === null && documents.length !== 3 ? (
            <AppText tone="danger">{t("auth.register.documentsUnavailable")}</AppText>
          ) : null}
          {!documentsLoading && (documentError !== null || documents.length !== 3) ? (
            <TextLink label={t("common.retry")} onPress={() => setDocumentRevision((v) => v + 1)} />
          ) : null}
          {consentsInvalid && !allConsents ? (
            <View style={styles.hint} accessibilityRole="alert">
              <Icon name="alert" size={16} color={colors.error} />
              <AppText variant="caption" tone="danger" style={styles.hintText}>
                {t("auth.errors.consentsRequired")}
              </AppText>
            </View>
          ) : null}
          <FormError error={error} />
        </View>
      ) : null}

      <BottomSheet
        visible={legalSheet}
        onClose={() => setLegalSheet(false)}
        title={t("auth.register.documentsTitle")}
        footer={
          selectedDocument ? (
            <Button
              label={t("auth.register.acceptDocument")}
              onPress={() => {
                const key: Consent =
                  selectedDocument.kind === "TERMS"
                    ? "terms"
                    : selectedDocument.kind === "PRIVACY"
                      ? "privacy"
                      : "dataProcessing";
                if (
                  !documents.some((page) => page.id === selectedDocument.id) ||
                  !displayed.includes(selectedDocument.id)
                )
                  return;
                setConsents((current) => ({ ...current, [key]: true }));
                setConsentsInvalid(false);
                setLegalSheet(false);
              }}
              style={styles.cta}
            />
          ) : undefined
        }
      >
        {documents.length !== 3 && documentError === null && !documentsLoading ? (
          <View style={styles.notice}>
            <Icon name="info" size={18} color={colors.accentInk} />
            <AppText variant="bodySmall" style={styles.noticeText}>
              {t("auth.register.legalPending")}
            </AppText>
          </View>
        ) : null}
        {/* Render the captured immutable body; never fetch a newer current page on the reading route. */}
        {(["TERMS", "PRIVACY", "DATA_PROCESSING"] as const)
          .filter((kind) => documents.some((page) => page.kind === kind))
          .map((kind) => (
            <TextLink
              key={kind}
              label={t(`content.kinds.${kind}`)}
              onPress={() => {
                const document = documents.find((page) => page.kind === kind);
                if (document) {
                  setSelectedDocument(document);
                  setDisplayed((ids) => [...new Set([...ids, document.id])]);
                }
              }}
            />
          ))}
        {selectedDocument ? (
          <View style={styles.stack}>
            <AppText variant="h3">
              {selectedDocument.title} · {selectedDocument.language}-v{selectedDocument.version}
            </AppText>
            <AppText>{selectedDocument.body}</AppText>
          </View>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}

function RoleCard({
  icon,
  title,
  subtitle,
  description,
  selected,
  onPress,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  description: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${title}. ${subtitle}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.roleCard,
        selected && styles.roleCardSelected,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.roleIcon, selected && styles.roleIconSelected]}>
        <Icon name={icon} size={26} color={selected ? colors.onPrimary : colors.primary} />
      </View>
      <View style={styles.roleText}>
        <AppText variant="h3">{title}</AppText>
        <AppText variant="label" tone="primary">
          {subtitle}
        </AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.roleDescription}>
          {description}
        </AppText>
      </View>
      <View style={[styles.radio, selected && styles.radioSelected]} />
    </Pressable>
  );
}

function Rule({ ok, label }: { ok: boolean; label: string }) {
  return (
    <View style={styles.rule}>
      <View style={[styles.ruleDot, ok && styles.ruleDotOk]}>
        {ok ? <Icon name="check" size={12} color={colors.onPrimary} strokeWidth={3} /> : null}
      </View>
      <AppText variant="caption" tone={ok ? "success" : "muted"} style={styles.ruleText}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  progress: {
    gap: spacing.sm,
  },
  bars: {
    flexDirection: "row",
    gap: 6,
  },
  bar: {
    flex: 1,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
  },
  barOn: {
    backgroundColor: colors.primary,
  },
  step: {
    gap: spacing.ms,
  },
  stack: {
    gap: spacing.ms,
    marginTop: spacing.sm,
  },
  form: {
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  hint: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  hintText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  roleCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    padding: spacing.ml,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadow.soft,
  },
  // Rôle choisi : contour noir net, comme les tuiles de l'accueil.
  roleCardSelected: {
    borderColor: colors.primary,
  },
  pressed: {
    opacity: 0.85,
  },
  roleIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  roleIconSelected: {
    backgroundColor: colors.primary,
  },
  roleText: {
    flex: 1,
    gap: 2,
  },
  roleDescription: {
    marginTop: 6,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  radioSelected: {
    borderWidth: 6.5,
    borderColor: colors.primary,
  },
  rules: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
    marginTop: -spacing.sm,
  },
  rule: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  ruleDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  ruleDotOk: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  ruleText: {
    fontSize: 13,
  },
  notice: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: colors.accentTint,
  },
  noticeText: {
    flex: 1,
    color: colors.accentInk,
  },
  cta: {
    flex: 1,
  },
});
