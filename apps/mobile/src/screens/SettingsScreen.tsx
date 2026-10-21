import Constants from "expo-constants";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  Loading,
  Screen,
  SegmentedControl,
} from "../components/index.ts";
import { useApiHealth } from "../hooks/useApiHealth.ts";
import { LANGUAGE_ENDONYMS, LANGUAGES, type Language } from "../i18n/languages.ts";
import type { ApiError } from "../services/api/index.ts";
import { useLanguage } from "../state/LanguageProvider.tsx";
import { useSession } from "../state/SessionProvider.tsx";
import { spacing } from "../theme/tokens.ts";
import {
  DataRightsCard,
  InformationCard,
  NotificationPreferencesCard,
  TalentDigestCard,
} from "./account/AccountSettings.tsx";

export function SettingsScreen() {
  const { t } = useTranslation();
  return (
    <Screen>
      <LanguageCard />
      <Card title={t("settings.session.title")}>
        <SessionStatus />
      </Card>
      <NotificationPreferencesCard />
      <TalentDigestCard />
      <DataRightsCard />
      <InformationCard />
      {/* Diagnostic de connexion à l'API : réservé au développement (décision de la refonte UI). */}
      {__DEV__ ? <ApiHealthCard /> : null}
    </Screen>
  );
}

function LanguageCard() {
  const { t } = useTranslation();
  const { language, setLanguage, directionPending } = useLanguage();
  const [saveFailed, setSaveFailed] = useState(false);
  return (
    <Card title={t("settings.language.title")}>
      <SegmentedControl<Language>
        label={t("settings.language.title")}
        value={language}
        onChange={(next) => {
          setSaveFailed(false);
          void setLanguage(next).catch(() => setSaveFailed(true));
        }}
        options={LANGUAGES.map((code) => ({
          value: code,
          label: LANGUAGE_ENDONYMS[code],
          lang: code,
        }))}
      />
      {saveFailed ? <AppText tone="danger">{t("settings.language.saveFailed")}</AppText> : null}
      {directionPending ? (
        <AppText variant="caption" tone="danger">
          {t("settings.language.restartRequired")}
          {Constants.appOwnership === "expo" ? "\n" : null}
          {Constants.appOwnership === "expo" ? t("settings.language.expoGoDirectionHint") : null}
        </AppText>
      ) : null}
    </Card>
  );
}

/** Compte connecté et déconnexion (révocation de la session côté API, effacement du trousseau). */
function SessionStatus() {
  const { t } = useTranslation();
  const { state, signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  if (state.status !== "signedIn") {
    return <AppText>{t("session.signedOut")}</AppText>;
  }
  return (
    <View style={styles.result}>
      <AppText selectable>
        {t("session.signedInAs", { identifier: state.user.email ?? state.user.phone ?? "" })}
      </AppText>
      <AppText tone="muted">
        {t("session.role", { role: t(`auth.roles.${state.user.role}`) })}
      </AppText>
      <Button
        label={t("session.logout")}
        variant="danger"
        icon="logOut"
        loading={signingOut}
        onPress={() => {
          setSigningOut(true);
          void signOut();
        }}
      />
    </View>
  );
}

function ApiHealthCard() {
  const { t } = useTranslation();
  const { state, check, baseUrl } = useApiHealth();
  const checking = state.status === "checking";
  return (
    <Card title={t("settings.api.title")}>
      <AppText variant="caption" tone="muted" selectable>
        {baseUrl === undefined
          ? t("settings.api.notConfigured")
          : t("settings.api.url", { url: baseUrl })}
      </AppText>
      <Button label={t("settings.api.check")} onPress={() => void check()} loading={checking} />
      {checking ? <Loading label={t("settings.api.checking")} /> : null}
      {state.status === "done" && state.result.ok ? (
        <View style={styles.result}>
          <AppText tone="success" variant="label">
            {t("settings.api.reachable")}
          </AppText>
          <AppText tone={state.result.database === "up" ? "success" : "danger"}>
            {state.result.database === "up"
              ? t("settings.api.databaseUp")
              : t("settings.api.databaseDown")}
          </AppText>
          <AppText variant="caption" tone="muted">
            {t("settings.api.duration", { ms: state.result.durationMs })}
          </AppText>
          <AppText variant="caption" tone="muted" selectable>
            {t("settings.api.requestId", { id: state.result.requestId })}
          </AppText>
        </View>
      ) : null}
      {state.status === "done" && !state.result.ok ? (
        <ErrorState
          title={t("settings.api.errors.title")}
          message={errorMessage(t, state.result.error)}
          detail={t("settings.api.requestId", { id: state.result.requestId })}
          retryLabel={t("common.retry")}
          onRetry={() => void check()}
        />
      ) : null}
    </Card>
  );
}

/** Message traduit d'une erreur du client API (jamais le texte brut renvoyé par le serveur). */
function errorMessage(t: TFunction, error: ApiError): string {
  switch (error.kind) {
    case "config":
      return t("settings.api.errors.config", { reason: error.reason });
    case "timeout":
      return t("settings.api.errors.timeout", { seconds: Math.round(error.timeoutMs / 1000) });
    case "network":
      return t("settings.api.errors.network");
    case "http":
      return t("settings.api.errors.http", { status: error.status });
    case "parse":
      return t("settings.api.errors.parse");
  }
}

const styles = StyleSheet.create({
  result: {
    gap: spacing.xs,
  },
});
