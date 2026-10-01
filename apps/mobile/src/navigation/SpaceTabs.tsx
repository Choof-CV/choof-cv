import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native";
import { CandidateProfileScreen } from "../screens/candidate/CandidateProfileScreen.tsx";
import { ApplicationsScreen } from "../screens/candidate/jobs/ApplicationsScreen.tsx";
import { JobsFeedScreen } from "../screens/candidate/jobs/JobsFeedScreen.tsx";
import { PlaceholderScreen, type PlaceholderFeature } from "../screens/PlaceholderScreen.tsx";
import { CompanyScreen } from "../screens/recruiter/CompanyScreen.tsx";
import { DiscoveryFeedScreen } from "../screens/recruiter/discovery/DiscoveryFeedScreen.tsx";
import { RecruiterJobsScreen } from "../screens/recruiter/RecruiterJobsScreen.tsx";
import { colors, typography } from "../theme/tokens.ts";
import type { Space, SpaceTabParamList } from "./types.ts";

const Tab = createBottomTabNavigator<SpaceTabParamList>();

type Feature = PlaceholderFeature | "discover";

const COMMON_TABS: readonly { name: keyof SpaceTabParamList; feature: Feature }[] = [
  { name: "Jobs", feature: "jobs" },
  { name: "Applications", feature: "applications" },
  { name: "Messaging", feature: "messaging" },
  { name: "Profile", feature: "profile" },
];

/** Espace recruteur : le fil de découverte des candidats (§7.2) en premier onglet. */
const TABS: Readonly<
  Record<Space, readonly { name: keyof SpaceTabParamList; feature: Feature }[]>
> = {
  candidate: COMMON_TABS,
  recruiter: [{ name: "Discover", feature: "discover" }, ...COMMON_TABS],
};

/**
 * Onglets d'un espace. Libellés sans icônes : aucune bibliothèque d'icônes n'est ajoutée au socle
 * (licences des polices à vérifier) ; l'ordre des onglets s'inverse automatiquement en RTL.
 */
function SpaceTabs({ space }: { space: Space }) {
  const { t } = useTranslation();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarIcon: () => null,
        tabBarIconStyle: { display: "none" },
        // Sans icône, le libellé est centré verticalement et dispose de toute la largeur de l'onglet :
        // les libellés (dont « Candidatures ») tiennent sur un iPhone de largeur standard.
        tabBarItemStyle: { justifyContent: "center", paddingHorizontal: 2 },
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      {TABS[space].map(({ name, feature }) => (
        <Tab.Screen key={name} name={name} options={{ title: t(`navigation.tabs.${feature}`) }}>
          {() => <TabContent space={space} feature={feature} />}
        </Tab.Screen>
      ))}
    </Tab.Navigator>
  );
}

/** Contenu d'un onglet : écrans réalisés de chaque espace, sinon écran réservé. */
function TabContent({ space, feature }: { space: Space; feature: Feature }) {
  if (feature === "discover") return <DiscoveryFeedScreen />;
  if (space === "candidate") {
    if (feature === "jobs") return <JobsFeedScreen />;
    if (feature === "applications") return <ApplicationsScreen />;
    if (feature === "profile") return <CandidateProfileScreen />;
  } else {
    if (feature === "jobs") return <RecruiterJobsScreen mode="jobs" />;
    if (feature === "applications") return <RecruiterJobsScreen mode="applications" />;
    if (feature === "profile") return <CompanyScreen />;
  }
  return <PlaceholderScreen space={space} feature={feature} />;
}

const styles = StyleSheet.create({
  tabLabel: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: "600",
  },
});

export function CandidateTabs() {
  return <SpaceTabs space="candidate" />;
}

export function RecruiterTabs() {
  return <SpaceTabs space="recruiter" />;
}
