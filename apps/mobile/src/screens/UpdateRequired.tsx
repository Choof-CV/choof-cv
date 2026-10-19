import Constants from "expo-constants";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, StatusBar, StyleSheet, View } from "react-native";
import { EmptyState } from "../components/index.ts";
import { contentApi, isBelowMinimum } from "../services/content/index.ts";
import { colors, spacing, statusBarStyle } from "../theme/tokens.ts";

/** Version de l'application installée (`app.json`). */
export function installedVersion(): string | null {
  return Constants.expoConfig?.version ?? null;
}

/**
 * Version minimale exigée par l'administration (§10 « Paramètres : … versions minimales ») : lue au démarrage ;
 * API injoignable ou version non définie : jamais bloquant.
 */
export function useUpdateRequired(): boolean {
  const [required, setRequired] = useState(false);
  useEffect(() => {
    void contentApi.appConfig().then((result) => {
      if (!result.ok) return;
      const minimum =
        Platform.OS === "ios" ? result.data.minVersion.ios : result.data.minVersion.android;
      setRequired(isBelowMinimum(installedVersion(), minimum));
    });
  }, []);
  return required;
}

/** Écran bloquant : mise à jour de l'application nécessaire. */
export function UpdateRequired() {
  const { t } = useTranslation();
  return (
    <View style={styles.screen}>
      <StatusBar barStyle={statusBarStyle} />
      <EmptyState icon="download" title={t("update.title")} message={t("update.message")} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.lg,
    backgroundColor: colors.background,
  },
});
