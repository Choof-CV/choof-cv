import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Screen } from "../components/index.ts";
import type { RootStackParamList } from "../navigation/types.ts";
import { spacing } from "../theme/tokens.ts";

type Props = NativeStackScreenProps<RootStackParamList, "Welcome">;

export function WelcomeScreen({ navigation }: Props) {
  const { t } = useTranslation();
  return (
    <Screen edges={["top", "bottom", "left", "right"]}>
      <View style={styles.header}>
        <AppText variant="title" accessibilityRole="header">
          {t("common.appName")}
        </AppText>
        <AppText variant="subtitle" tone="muted">
          {t("common.tagline")}
        </AppText>
        <AppText tone="muted">{t("welcome.description")}</AppText>
      </View>
      <View style={styles.actions}>
        <Button label={t("welcome.signUp")} onPress={() => navigation.navigate("Register")} />
        <Button
          label={t("welcome.signIn")}
          variant="secondary"
          onPress={() => navigation.navigate("Login")}
        />
        <Button
          label={t("welcome.settings")}
          variant="secondary"
          onPress={() => navigation.navigate("Settings")}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexGrow: 1,
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
  actions: {
    gap: spacing.sm,
  },
});
