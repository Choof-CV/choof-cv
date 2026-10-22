import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  BottomSheet,
  Button,
  Card,
  Checkbox,
  Input,
  SegmentedControl,
  TextLink,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  type AccountPreferences,
  accountApi,
  describeAccountError,
  TALENT_DIGEST_FREQUENCIES,
  type TalentDigestFrequency,
} from "../../services/account/index.ts";
import { apiClient } from "../../services/api/index.ts";
import { CONTENT_KINDS } from "../../services/content/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { useSession } from "../../state/SessionProvider.tsx";
import { spacing } from "../../theme/tokens.ts";
import { openPrivateFile } from "../recruiter/recruiterDevice.ts";

// Compte de la session (Lot 10) : langue enregistrée sur le compte (§6.1, §13), push par catégorie (§5), copie des
// données et demande de suppression (§11, §15) ; liens vers les contenus de l'administration (§10).

/**
 * Langue du compte : à la connexion, la langue enregistrée sur le compte s'applique ; un changement de langue dans
 * l'application est enregistré sur le compte. Sans session : langue locale seulement.
 */
export function useAccountLanguageSync(): void {
  const { state } = useSession();
  const { language, setLanguage } = useLanguage();
  const token = state.status === "signedIn" ? state.token : null;
  const loaded = useRef<string | null>(null);
  const preferences = useRef<AccountPreferences | null>(null);

  useEffect(() => {
    if (token === null || loaded.current === token) return;
    loaded.current = token;
    void accountApi.preferences(token).then((result) => {
      if (!result.ok) return;
      preferences.current = result.data;
      if (result.data.language !== null && result.data.language !== language) {
        void setLanguage(result.data.language);
      }
    });
  }, [token, language, setLanguage]);

  useEffect(() => {
    const current = preferences.current;
    if (token === null || current === null || current.language === language) return;
    const next = { ...current, language };
    preferences.current = next;
    void accountApi.setPreferences(token, next);
  }, [token, language]);
}

export function NotificationPreferencesCard() {
  const { t } = useTranslation();
  const { state, signOut } = useSession();
  const { showToast } = useToast();
  const token = state.status === "signedIn" ? state.token : null;
  const [preferences, setPreferences] = useState<AccountPreferences | null>(null);

  useEffect(() => {
    if (token === null) return;
    void accountApi.preferences(token).then((result) => {
      if (result.ok) setPreferences(result.data);
    });
  }, [token]);

  if (token === null || preferences === null) return null;
  const toggle = async (key: keyof AccountPreferences["push"], value: boolean) => {
    const next = { ...preferences, push: { ...preferences.push, [key]: value } };
    setPreferences(next);
    const result = await accountApi.setPreferences(token, next);
    if (!result.ok) {
      setPreferences(preferences);
      const view = describeAccountError(result.error);
      if (view.sessionExpired) void signOut("expired");
      showToast(t(view.key), { icon: "alert" });
    }
  };
  return (
    <Card title={t("account.notifications.title")}>
      <AppText variant="caption" tone="muted">
        {t("account.notifications.hint")}
      </AppText>
      {(["messages", "invitations", "speedMeetings"] as const).map((key) => (
        <Checkbox
          key={key}
          label={t(`account.notifications.${key}`)}
          checked={preferences.push[key]}
          onChange={(value) => void toggle(key, value)}
        />
      ))}
    </Card>
  );
}

/**
 * Recruteur : fréquence de « Nouveaux talents pour vous » (D-074), notification des nouveaux CV vidéo compatibles
 * avec ses offres ou son entreprise (§5 « contrôle sur … ses notifications »).
 */
export function TalentDigestCard() {
  const { t } = useTranslation();
  const { state, signOut } = useSession();
  const { showToast } = useToast();
  const token = state.status === "signedIn" && state.user.role === "RECRUITER" ? state.token : null;
  const [frequency, setFrequency] = useState<TalentDigestFrequency | null>(null);

  useEffect(() => {
    if (token === null) return;
    void accountApi.talentDigest(token).then((result) => {
      if (result.ok) setFrequency(result.data.frequency);
    });
  }, [token]);

  if (token === null || frequency === null) return null;
  const change = async (next: TalentDigestFrequency) => {
    const previous = frequency;
    setFrequency(next);
    const result = await accountApi.setTalentDigest(token, next);
    if (!result.ok) {
      setFrequency(previous);
      const view = describeAccountError(result.error);
      if (view.sessionExpired) void signOut("expired");
      showToast(t(view.key), { icon: "alert" });
    }
  };
  return (
    <Card title={t("account.talentDigest.title")}>
      <AppText variant="caption" tone="muted">
        {t("account.talentDigest.hint")}
      </AppText>
      <SegmentedControl
        label={t("account.talentDigest.label")}
        value={frequency}
        onChange={(next) => void change(next)}
        options={TALENT_DIGEST_FREQUENCIES.map((value) => ({
          value,
          label: t(`account.talentDigest.${value}`),
        }))}
      />
    </Card>
  );
}

export function DataRightsCard() {
  const { t } = useTranslation();
  const { state, signOut } = useSession();
  const { showToast } = useToast();
  const [exporting, setExporting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (state.status !== "signedIn") return null;
  const { token } = state;

  const exportData = async () => {
    const base = apiClient.baseUrl;
    if (base === undefined) return;
    setExporting(true);
    try {
      const shared = await openPrivateFile(`${base}/v1/account/data-export`, token, {
        name: "choofcv-donnees.json",
        mimeType: "application/json",
        uti: "public.json",
      });
      if (!shared) showToast(t("account.data.noShare"), { icon: "alert" });
    } catch {
      showToast(t("account.errors.unexpected"), { icon: "alert" });
    } finally {
      setExporting(false);
    }
  };

  const requestDeletion = async () => {
    if (password === "") return;
    setDeleting(true);
    setError(null);
    const result = await accountApi.requestDeletion(token, password);
    setDeleting(false);
    if (!result.ok) {
      const view = describeAccountError(result.error);
      if (view.sessionExpired) {
        void signOut("expired");
        return;
      }
      setError(t(view.key));
      return;
    }
    setConfirming(false);
    showToast(t("account.data.deletionRequested"));
    // Sessions révoquées par l'API : fermeture locale (sans message « session expirée »).
    void signOut("logout");
  };

  return (
    <Card title={t("account.data.title")}>
      <AppText variant="caption" tone="muted">
        {t("account.data.hint")}
      </AppText>
      <Button
        label={t("account.data.export")}
        variant="secondary"
        icon="download"
        loading={exporting}
        onPress={() => void exportData()}
      />
      <Button
        label={t("account.data.delete")}
        variant="danger"
        icon="trash"
        onPress={() => {
          setPassword("");
          setError(null);
          setConfirming(true);
        }}
      />
      <BottomSheet
        visible={confirming}
        onClose={() => setConfirming(false)}
        title={t("account.data.deleteTitle")}
        footer={
          <Button
            label={t("account.data.deleteConfirm")}
            variant="danger"
            style={styles.flex}
            disabled={password === ""}
            loading={deleting}
            onPress={() => void requestDeletion()}
          />
        }
      >
        <AppText>{t("account.data.deleteWarning")}</AppText>
        <Input
          label={t("auth.fields.password")}
          icon="lock"
          revealable
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          autoComplete="current-password"
          textContentType="password"
          error={error ?? undefined}
        />
      </BottomSheet>
    </Card>
  );
}

/** Contenus de l'administration (FAQ, règles, aide, textes légaux), avec ou sans session. */
export function InformationCard() {
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return (
    <Card title={t("content.title")}>
      <View style={styles.links}>
        {CONTENT_KINDS.map((kind) => (
          <TextLink
            key={kind}
            label={t(`content.kinds.${kind}`)}
            onPress={() => navigation.navigate("ContentPage", { kind })}
          />
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  links: {
    gap: spacing.sm,
  },
});
