import {
  DefaultTheme,
  NavigationContainer,
  useNavigation,
  type Theme,
} from "@react-navigation/native";
import {
  createNativeStackNavigator,
  type NativeStackNavigationProp,
} from "@react-navigation/native-stack";
import { useTranslation } from "react-i18next";
import { Pressable, StatusBar } from "react-native";
import { AppText, Loading } from "../components/index.ts";
import { LoginScreen } from "../screens/auth/LoginScreen.tsx";
import { RegisterScreen } from "../screens/auth/RegisterScreen.tsx";
import { VerifyScreen } from "../screens/auth/VerifyScreen.tsx";
import { ApplicationDetailScreen } from "../screens/candidate/jobs/ApplicationDetailScreen.tsx";
import { ApplyScreen } from "../screens/candidate/jobs/ApplyScreen.tsx";
import { InvitationDetailScreen } from "../screens/candidate/invitations/InvitationDetailScreen.tsx";
import { InvitationsScreen } from "../screens/candidate/invitations/InvitationsScreen.tsx";
import { FavoritesScreen } from "../screens/candidate/jobs/FavoritesScreen.tsx";
import { JobDetailScreen } from "../screens/candidate/jobs/JobDetailScreen.tsx";
import { CandidateDetailScreen } from "../screens/recruiter/discovery/CandidateDetailScreen.tsx";
import { CandidateFavoritesScreen } from "../screens/recruiter/discovery/CandidateFavoritesScreen.tsx";
import { ApplicationInvitationScreen } from "../screens/recruiter/invitations/ApplicationInvitationScreen.tsx";
import { InviteToApplyScreen } from "../screens/recruiter/invitations/InviteToApplyScreen.tsx";
import { SentInvitationsScreen } from "../screens/recruiter/invitations/SentInvitationsScreen.tsx";
import { ReceivedApplicationsScreen } from "../screens/recruiter/ReceivedApplicationsScreen.tsx";
import { RecruiterApplicationDetailScreen } from "../screens/recruiter/RecruiterApplicationDetailScreen.tsx";
import { RecruiterJobDetailScreen } from "../screens/recruiter/RecruiterJobDetailScreen.tsx";
import { RecruiterJobEditorScreen } from "../screens/recruiter/RecruiterJobEditorScreen.tsx";
import { SettingsScreen } from "../screens/SettingsScreen.tsx";
import { WelcomeScreen } from "../screens/WelcomeScreen.tsx";
import { useSession } from "../state/SessionProvider.tsx";
import { colors, spacing } from "../theme/tokens.ts";
import { CandidateTabs, RecruiterTabs } from "./SpaceTabs.tsx";
import type { RootStackParamList } from "./types.ts";

const Stack = createNativeStackNavigator<RootStackParamList>();

const navigationTheme: Theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.primary,
    background: colors.background,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
  },
};

/** Accès aux paramètres depuis l'en-tête des espaces. */
function SettingsHeaderButton() {
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={spacing.sm}
      onPress={() => navigation.navigate("Settings")}
    >
      <AppText variant="label" style={{ color: colors.primary }}>
        {t("navigation.settings")}
      </AppText>
    </Pressable>
  );
}

/**
 * Navigation racine (React Navigation 7). Les écrans disponibles dépendent de la session :
 * - déconnecté : accueil, connexion, inscription, vérification, paramètres ;
 * - connecté : uniquement l'espace du rôle du compte (candidat OU recruteur, A11), et les paramètres ;
 *   candidat : détail d'une offre, candidature, détail d'une candidature, favoris (Lot 3.F), invitations
 *   (Lot 3.I).
 * Un espace n'existe donc jamais dans la navigation sans session valide du bon rôle.
 */
export function RootNavigator() {
  const { t } = useTranslation();
  const { state } = useSession();

  if (state.status === "restoring") {
    return <Loading fullScreen label={t("session.restoring")} />;
  }

  return (
    <NavigationContainer theme={navigationTheme}>
      <StatusBar barStyle="dark-content" />
      <Stack.Navigator>
        {state.status === "signedIn" ? (
          state.user.role === "CANDIDATE" ? (
            <>
              <Stack.Screen
                name="Candidate"
                component={CandidateTabs}
                options={{ title: t("navigation.candidate"), headerRight: SettingsHeaderButton }}
              />
              <Stack.Screen
                name="JobDetail"
                component={JobDetailScreen}
                options={{ title: t("navigation.jobDetail") }}
              />
              <Stack.Screen
                name="Apply"
                component={ApplyScreen}
                options={{ title: t("navigation.apply") }}
              />
              <Stack.Screen
                name="ApplicationDetail"
                component={ApplicationDetailScreen}
                options={{ title: t("navigation.applicationDetail") }}
              />
              <Stack.Screen
                name="Favorites"
                component={FavoritesScreen}
                options={{ title: t("navigation.favorites") }}
              />
              <Stack.Screen
                name="Invitations"
                component={InvitationsScreen}
                options={{ title: t("navigation.invitations") }}
              />
              <Stack.Screen
                name="InvitationDetail"
                component={InvitationDetailScreen}
                options={{ title: t("navigation.invitationDetail") }}
              />
            </>
          ) : (
            <>
              <Stack.Screen
                name="Recruiter"
                component={RecruiterTabs}
                options={{ title: t("navigation.recruiter"), headerRight: SettingsHeaderButton }}
              />
              <Stack.Screen
                name="RecruiterJobDetail"
                component={RecruiterJobDetailScreen}
                options={{ title: t("navigation.recruiterJobDetail") }}
              />
              <Stack.Screen
                name="RecruiterJobEditor"
                component={RecruiterJobEditorScreen}
                options={{ title: t("navigation.recruiterJobEditor") }}
              />
              <Stack.Screen
                name="ReceivedApplications"
                component={ReceivedApplicationsScreen}
                options={{ title: t("navigation.receivedApplications") }}
              />
              <Stack.Screen
                name="RecruiterApplicationDetail"
                component={RecruiterApplicationDetailScreen}
                options={{ title: t("navigation.recruiterApplicationDetail") }}
              />
              <Stack.Screen
                name="RecruiterCandidateDetail"
                component={CandidateDetailScreen}
                options={{ title: t("navigation.recruiterCandidateDetail") }}
              />
              <Stack.Screen
                name="RecruiterCandidateFavorites"
                component={CandidateFavoritesScreen}
                options={{ title: t("navigation.recruiterCandidateFavorites") }}
              />
              <Stack.Screen
                name="RecruiterInvitations"
                component={SentInvitationsScreen}
                options={{ title: t("navigation.recruiterInvitations") }}
              />
              <Stack.Screen
                name="InviteToApply"
                component={InviteToApplyScreen}
                options={{ title: t("navigation.inviteToApply") }}
              />
              <Stack.Screen
                name="ApplicationInvitation"
                component={ApplicationInvitationScreen}
                options={{ title: t("navigation.applicationInvitation") }}
              />
            </>
          )
        ) : (
          <>
            <Stack.Screen
              name="Welcome"
              component={WelcomeScreen}
              // En-tête masqué, mais le titre traduit sert de libellé au bouton retour des écrans suivants.
              options={{ headerShown: false, title: t("navigation.welcome") }}
            />
            <Stack.Screen
              name="Login"
              component={LoginScreen}
              options={{ title: t("navigation.login") }}
            />
            <Stack.Screen
              name="Register"
              component={RegisterScreen}
              options={{ title: t("navigation.register") }}
            />
            <Stack.Screen
              name="Verify"
              component={VerifyScreen}
              options={{ title: t("navigation.verify") }}
            />
          </>
        )}
        <Stack.Screen
          name="Settings"
          component={SettingsScreen}
          options={{ title: t("navigation.settings") }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
