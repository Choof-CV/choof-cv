import {
  createBottomTabNavigator,
  type BottomTabNavigationOptions,
} from "@react-navigation/bottom-tabs";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Icon, type IconName, useNavigationFont } from "../components/index.ts";
import { CandidateProfileScreen } from "../screens/candidate/CandidateProfileScreen.tsx";
import { ApplicationsScreen } from "../screens/candidate/jobs/ApplicationsScreen.tsx";
import { JobsFeedScreen } from "../screens/candidate/jobs/JobsFeedScreen.tsx";
import { ConversationsScreen } from "../screens/messaging/ConversationsScreen.tsx";
import { CompanyScreen } from "../screens/recruiter/CompanyScreen.tsx";
import { DiscoveryFeedScreen } from "../screens/recruiter/discovery/DiscoveryFeedScreen.tsx";
import { RecruiterJobsScreen } from "../screens/recruiter/RecruiterJobsScreen.tsx";
import { haptic } from "../services/haptics.ts";
import { useNotificationCounts } from "../state/NotificationsProvider.tsx";
import { colors, radius } from "../theme/tokens.ts";
import type { Space, SpaceTabParamList } from "./types.ts";

const Tab = createBottomTabNavigator<SpaceTabParamList>();

type Feature = "discover" | "jobs" | "applications" | "messaging" | "profile" | "company";

interface TabDefinition {
  name: keyof SpaceTabParamList;
  feature: Feature;
  icon: IconName;
}

/**
 * Onglets de chaque espace (pictogramme + libellé). Espace recruteur : le fil de découverte des candidats
 * (§7.2) en premier. Messagerie (§9.1, lot 3.J) : nombre de conversations non lues. L'ordre s'inverse en RTL.
 */
const TABS: Readonly<Record<Space, readonly TabDefinition[]>> = {
  candidate: [
    { name: "Jobs", feature: "jobs", icon: "briefcase" },
    { name: "Applications", feature: "applications", icon: "inbox" },
    { name: "Messages", feature: "messaging", icon: "message" },
    { name: "Profile", feature: "profile", icon: "user" },
  ],
  recruiter: [
    { name: "Discover", feature: "discover", icon: "playSquare" },
    { name: "Jobs", feature: "jobs", icon: "briefcase" },
    { name: "Applications", feature: "applications", icon: "inbox" },
    { name: "Messages", feature: "messaging", icon: "message" },
    { name: "Profile", feature: "company", icon: "building" },
  ],
};

/** Barre sombre et translucide au-dessus du fil vidéo (Talents). */
const DARK_TAB: BottomTabNavigationOptions = {
  tabBarStyle: { backgroundColor: colors.video, borderTopColor: "rgba(255, 255, 255, 0.08)" },
  tabBarActiveTintColor: colors.onPrimary,
  tabBarInactiveTintColor: "rgba(255, 255, 255, 0.6)",
};

function SpaceTabs({ space }: { space: Space }) {
  const { t } = useTranslation();
  const { counts } = useNotificationCounts();
  const labelFont = useNavigationFont("label", "600");
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        // Libellés dans la police de l'application (IBM Plex Sans, ou arabe), comme le reste du texte.
        tabBarLabelStyle: { fontSize: 11, letterSpacing: 0.2, marginTop: 2, ...labelFont },
        tabBarItemStyle: { paddingTop: 4 },
        // Pastille de non-lus en noir et blanc, comme le reste de l'interface.
        tabBarBadgeStyle: {
          backgroundColor: colors.primary,
          color: colors.onPrimary,
          fontSize: 11,
          borderWidth: 1.5,
          borderColor: colors.surface,
        },
      }}
    >
      {TABS[space].map(({ name, feature, icon }) => (
        <Tab.Screen
          key={name}
          name={name}
          options={{
            title: t(`navigation.tabs.${feature}`),
            // Onglet actif : pastille derrière le pictogramme (repérable d'un coup d'œil, sans couleur).
            tabBarIcon: ({ color, focused }) => (
              <View
                style={[
                  styles.pill,
                  focused && (feature === "discover" ? styles.pillDark : styles.pillLight),
                ]}
              >
                <Icon name={icon} size={22} color={color} strokeWidth={focused ? 2.1 : 1.75} />
              </View>
            ),
            ...(feature === "discover" ? DARK_TAB : null),
            ...(feature === "messaging" && counts.unreadMessages > 0
              ? { tabBarBadge: counts.unreadMessages > 99 ? "99+" : counts.unreadMessages }
              : null),
          }}
          listeners={{ tabPress: () => haptic("select") }}
        >
          {() => <TabContent space={space} feature={feature} />}
        </Tab.Screen>
      ))}
    </Tab.Navigator>
  );
}

/** Contenu d'un onglet selon l'espace. */
function TabContent({ space, feature }: { space: Space; feature: Feature }) {
  if (feature === "discover") return <DiscoveryFeedScreen />;
  if (feature === "company") return <CompanyScreen />;
  if (feature === "messaging") return <ConversationsScreen />;
  if (space === "candidate") {
    if (feature === "jobs") return <JobsFeedScreen />;
    if (feature === "applications") return <ApplicationsScreen />;
    return <CandidateProfileScreen />;
  }
  return <RecruiterJobsScreen mode={feature === "applications" ? "applications" : "jobs"} />;
}

const styles = StyleSheet.create({
  pill: {
    width: 56,
    height: 30,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  pillLight: {
    backgroundColor: colors.primaryTintStrong,
  },
  pillDark: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
});

export function CandidateTabs() {
  return <SpaceTabs space="candidate" />;
}

export function RecruiterTabs() {
  return <SpaceTabs space="recruiter" />;
}
