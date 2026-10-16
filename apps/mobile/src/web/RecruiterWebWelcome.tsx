import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Icon, Screen } from "../components/index.ts";
import type { RootStackParamList } from "../navigation/types.ts";
import { useSession } from "../state/SessionProvider.tsx";
import { spacing, colors } from "../theme/tokens.ts";
export function RecruiterWebWelcome({
  navigation,
}: NativeStackScreenProps<RootStackParamList, "GuestTalents">) {
  const { t } = useTranslation();
  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.hero}>
        <Icon name="building" size={48} color={colors.primary} />
        <AppText variant="h1" accessibilityRole="header">
          {t("webRecruiter.welcome")}
        </AppText>
        <AppText tone="muted">{t("webRecruiter.description")}</AppText>
        <Button label={t("auth.login.submit")} onPress={() => navigation.navigate("Login")} />
        <Button
          label={t("webRecruiter.register")}
          variant="secondary"
          onPress={() => navigation.navigate("Register", { role: "RECRUITER" })}
        />
        <AppText variant="caption" tone="muted">
          {t("webRecruiter.sameAccount")}
        </AppText>
      </View>
    </Screen>
  );
}
export function RecruiterWebRoleGate() {
  const { t } = useTranslation();
  const { signOut } = useSession();
  return (
    <Screen>
      <AppText variant="h1">{t("webRecruiter.wrongRoleTitle")}</AppText>
      <AppText>{t("webRecruiter.wrongRole")}</AppText>
      <Button label={t("webRecruiter.switchAccount")} onPress={() => void signOut()} />
    </Screen>
  );
}
const styles = StyleSheet.create({ hero: { gap: spacing.lg, paddingVertical: spacing.xl } });
