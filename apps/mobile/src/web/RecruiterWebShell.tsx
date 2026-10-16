import { recruiterSection } from "./navigation.ts";
import type { NavigationContainerRefWithCurrent } from "@react-navigation/native";
import type { ReactNode } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { AppText, Button, Icon } from "../components/index.ts";
import type { RootStackParamList } from "../navigation/types.ts";
import { useLanguage } from "../state/LanguageProvider.tsx";
import { useSession } from "../state/SessionProvider.tsx";
import { colors, radius, spacing } from "../theme/tokens.ts";

const ITEMS = [
  ["Discover", "navigation.tabs.discover", "playSquare"],
  ["Jobs", "navigation.tabs.jobs", "briefcase"],
  ["Applications", "navigation.tabs.applications", "inbox"],
  ["Messages", "navigation.tabs.messaging", "message"],
  ["Profile", "navigation.tabs.company", "building"],
  ["RecruiterTeam", "team.title", "user"],
  ["RecruiterTeamShares", "team.shares", "send"],
  ["RecruiterCandidateFavorites", "navigation.recruiterCandidateFavorites", "bookmark"],
  ["RecruiterSpeedMeetings", "navigation.speedMeetings", "calendar"],
  ["RecruiterCampaigns", "campaigns.title", "flag"],
  ["Notifications", "navigation.notifications", "bell"],
  ["Settings", "navigation.settings", "gear"],
] as const;

export function RecruiterWebShell({
  children,
  navigation,
  currentRoute,
}: {
  children: ReactNode;
  navigation: NavigationContainerRefWithCurrent<RootStackParamList>;
  currentRoute: string;
}) {
  const { t } = useTranslation();
  const { state, signOut } = useSession();
  const { language, setLanguage } = useLanguage();
  const { width } = useWindowDimensions();
  const [menuOpen, setMenuOpen] = useState(false);
  const desktop = width >= 1050;
  const signedIn = state.status === "signedIn" && state.user.role === "RECRUITER";
  const go = (target: (typeof ITEMS)[number][0]) => {
    setMenuOpen(false);
    if (!navigation.isReady()) return;
    if (
      target === "Discover" ||
      target === "Jobs" ||
      target === "Applications" ||
      target === "Messages" ||
      target === "Profile"
    ) {
      navigation.navigate("Recruiter", { screen: target });
    } else navigation.navigate(target);
  };
  return (
    <View style={[styles.root, { direction: language === "ar" ? "rtl" : "ltr" }]}>
      <View style={styles.top}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("webRecruiter.home")}
          onPress={() =>
            navigation.isReady() &&
            (signedIn ? go("Discover") : navigation.navigate("GuestTalents"))
          }
        >
          <AppText variant="h2" tone="primary">
            CHOOF CV
          </AppText>
          <AppText variant="caption" tone="muted">
            {t("webRecruiter.title")}
          </AppText>
        </Pressable>
        <View style={styles.topActions}>
          {signedIn && !desktop ? (
            <Button
              variant="secondary"
              size="sm"
              icon="more"
              label={t("webRecruiter.menu")}
              onPress={() => setMenuOpen((v) => !v)}
            />
          ) : null}
          <Button
            size="sm"
            variant="tertiary"
            label={language === "fr" ? "العربية" : "Français"}
            onPress={() => void setLanguage(language === "fr" ? "ar" : "fr")}
          />
          {signedIn ? (
            <Button
              size="sm"
              variant="secondary"
              icon="logOut"
              label={t("webRecruiter.logout")}
              onPress={() => void signOut()}
            />
          ) : null}
        </View>
      </View>
      <View style={[styles.body, desktop && styles.desktopBody]}>
        {signedIn && (desktop || menuOpen) ? (
          <ScrollView
            accessibilityLabel={t("webRecruiter.menu")}
            style={[styles.menu, desktop ? styles.sidebar : styles.mobileMenu]}
            contentContainerStyle={styles.menuContent}
          >
            <AppText variant="caption" tone="muted" style={styles.name}>
              {state.status === "signedIn" ? (state.user.email ?? state.user.phone ?? "") : ""}
            </AppText>
            {ITEMS.map(([target, label, icon]) => {
              const selected = recruiterSection(currentRoute) === target;
              return (
                <Pressable
                  key={target}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => go(target)}
                  style={({ pressed }) => [
                    styles.menuItem,
                    selected && styles.selected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Icon
                    name={icon}
                    size={20}
                    color={selected ? colors.primary : colors.textSecondary}
                  />
                  <AppText
                    variant="label"
                    tone={selected ? "primary" : "default"}
                    style={styles.menuLabel}
                  >
                    {t(label)}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        <View style={styles.workspace}>
          <View
            style={[
              styles.main,
              !signedIn && styles.authMain,
              signedIn && currentRoute === "Discover" && styles.discoveryMain,
            ]}
          >
            {children}
          </View>
        </View>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  top: {
    minHeight: 80,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    flexWrap: "wrap",
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  topActions: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  body: { flex: 1, minHeight: 0 },
  desktopBody: { flexDirection: "row" },
  menu: { backgroundColor: colors.surface },
  sidebar: { width: 256, flexGrow: 0, borderEndWidth: 1, borderColor: colors.border },
  mobileMenu: { maxHeight: 320, borderBottomWidth: 1, borderColor: colors.border },
  menuContent: { padding: spacing.md, gap: spacing.xs },
  name: { padding: spacing.sm },
  menuItem: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    paddingHorizontal: spacing.ms,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  menuLabel: { flex: 1 },
  selected: { backgroundColor: colors.primaryTint },
  pressed: { backgroundColor: colors.surfaceMuted },
  workspace: { flex: 1, minWidth: 0, alignItems: "center" },
  main: { flex: 1, minWidth: 0, width: "100%", maxWidth: 1160 },
  authMain: {
    maxWidth: 520,
    marginVertical: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  discoveryMain: { maxWidth: 720 },
});
