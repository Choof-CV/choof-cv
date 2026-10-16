import { useLanguage } from "../state/LanguageProvider.tsx";
import { RecruiterWebLayout } from "../web/RecruiterWebLayout.tsx";
import { RecruiterWebRoleGate, RecruiterWebWelcome } from "../web/RecruiterWebWelcome.tsx";
import { recruiterWebLinking } from "../web/linking.ts";
import { RECRUITER_WEB } from "../web/portalMode.ts";
import { TeamScreen } from "../screens/recruiter/team/TeamScreen.tsx";
import { TeamSharesScreen } from "../screens/recruiter/team/TeamSharesScreen.tsx";
import {
  CandidateCampaignsScreen,
  RecruiterCampaignsScreen,
} from "../screens/campaigns/CampaignsScreen.tsx";
import { CampaignEditorScreen } from "../screens/campaigns/CampaignEditorScreen.tsx";
import {
  DefaultTheme,
  NavigationContainer,
  type Theme,
  useNavigationContainerRef,
} from "@react-navigation/native";
import {
  createNativeStackNavigator,
  type NativeStackNavigationOptions,
} from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { I18nManager, StatusBar, StyleSheet, View } from "react-native";
import { Button, ErrorState, Loading, useToast } from "../components/index.ts";
import { LoginScreen } from "../screens/auth/LoginScreen.tsx";
import { RegisterScreen } from "../screens/auth/RegisterScreen.tsx";
import { VerifyScreen } from "../screens/auth/VerifyScreen.tsx";
import { ApplicationDetailScreen } from "../screens/candidate/jobs/ApplicationDetailScreen.tsx";
import { ApplyScreen } from "../screens/candidate/jobs/ApplyScreen.tsx";
import { InvitationDetailScreen } from "../screens/candidate/invitations/InvitationDetailScreen.tsx";
import { InvitationsScreen } from "../screens/candidate/invitations/InvitationsScreen.tsx";
import { FavoritesScreen } from "../screens/candidate/jobs/FavoritesScreen.tsx";
import { JobDetailScreen } from "../screens/candidate/jobs/JobDetailScreen.tsx";
import { ConversationScreen } from "../screens/messaging/ConversationScreen.tsx";
import { NotificationsScreen } from "../screens/notifications/NotificationsScreen.tsx";
import { CompanySpaceScreen } from "../screens/companySpace/CompanySpaceScreen.tsx";
import { RecruiterSpeedMeetingScreen } from "../screens/speedMeetings/RecruiterSpeedMeetingScreen.tsx";
import { RecruiterSpeedMeetingsScreen } from "../screens/speedMeetings/RecruiterSpeedMeetingsScreen.tsx";
import { SpeedMeetingDetailScreen } from "../screens/speedMeetings/SpeedMeetingDetailScreen.tsx";
import { SpeedMeetingEditorScreen } from "../screens/speedMeetings/SpeedMeetingEditorScreen.tsx";
import { usePushNavigation } from "../screens/notifications/usePushNavigation.ts";
import { CandidateDetailScreen } from "../screens/recruiter/discovery/CandidateDetailScreen.tsx";
import { CandidateFavoritesScreen } from "../screens/recruiter/discovery/CandidateFavoritesScreen.tsx";
import { ApplicationInvitationScreen } from "../screens/recruiter/invitations/ApplicationInvitationScreen.tsx";
import { InviteToApplyScreen } from "../screens/recruiter/invitations/InviteToApplyScreen.tsx";
import { SentInvitationsScreen } from "../screens/recruiter/invitations/SentInvitationsScreen.tsx";
import { ReceivedApplicationsScreen } from "../screens/recruiter/ReceivedApplicationsScreen.tsx";
import { RecruiterApplicationDetailScreen } from "../screens/recruiter/RecruiterApplicationDetailScreen.tsx";
import { RecruiterJobDetailScreen } from "../screens/recruiter/RecruiterJobDetailScreen.tsx";
import { RecruiterJobEditorScreen } from "../screens/recruiter/RecruiterJobEditorScreen.tsx";
import { ContentPageScreen } from "../screens/ContentPageScreen.tsx";
import { useAccountLanguageSync } from "../screens/account/AccountSettings.tsx";
import { UpdateRequired, useUpdateRequired } from "../screens/UpdateRequired.tsx";
import { SettingsScreen } from "../screens/SettingsScreen.tsx";
import { ForgotPasswordScreen } from "../screens/auth/ForgotPasswordScreen.tsx";
import { CandidateDismissalsScreen } from "../screens/recruiter/discovery/CandidateDismissalsScreen.tsx";
import { GuestTalentsScreen } from "../screens/talents/GuestTalentsScreen.tsx";
import { WelcomeScreen } from "../screens/WelcomeScreen.tsx";
import { sessionAccess } from "../services/auth/session.ts";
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

/** En-têtes natifs de la refonte : fond clair sans ombre, titre centré, bouton retour sans libellé. */
const screenOptions: NativeStackNavigationOptions = {
  headerStyle: { backgroundColor: colors.background },
  headerShadowVisible: false,
  headerTintColor: colors.text,
  headerTitleStyle: { fontSize: 16, fontWeight: "700", color: colors.text },
  headerTitleAlign: "center",
  headerBackButtonDisplayMode: "minimal",
  contentStyle: { backgroundColor: colors.background },
};

/** Démarrage sans réponse de l'API : la session enregistrée est conservée, l'utilisateur choisit la suite. */
function SessionUnreachable() {
  const { t } = useTranslation();
  const { retryRestore, continueSignedOut } = useSession();
  return (
    <View style={styles.unreachable}>
      <StatusBar barStyle="dark-content" />
      <ErrorState
        title={t("session.unreachableTitle")}
        message={t("session.unreachableMessage")}
        retryLabel={t("common.retry")}
        onRetry={retryRestore}
      />
      <Button
        label={t("session.continueSignedOut")}
        variant="tertiary"
        size="md"
        onPress={continueSignedOut}
      />
    </View>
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
  const { language } = useLanguage();
  const { showToast } = useToast();
  const access = sessionAccess(state);
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const [webRoute, setWebRoute] = useState("Discover");
  const updateWebRoute = () => setWebRoute(navigationRef.getCurrentRoute()?.name ?? "Discover");
  usePushNavigation(
    navigationRef,
    state.status === "signedIn" ? state.user.role : null,
    state.status === "signedIn" ? state.user.id : null,
  );
  // Langue enregistrée sur le compte (Lot 10, §13) ; version minimale de l'application (§10 « Paramètres »).
  useAccountLanguageSync();
  const updateRequired = useUpdateRequired();
  const notified = useRef<typeof state | null>(null);

  // Session refusée par l'API (expirée ou révoquée) : retour à l'accueil avec un message, une seule fois.
  useEffect(() => {
    if (state.status === "signedOut" && state.notice === "expired" && notified.current !== state) {
      notified.current = state;
      showToast(t("auth.errors.sessionExpired"), { icon: "info" });
    }
  }, [state, showToast, t]);

  if (access === "loading") {
    return <Loading fullScreen label={t("session.restoring")} />;
  }
  if (access === "unreachable") {
    return <SessionUnreachable />;
  }
  if (updateRequired) {
    return <UpdateRequired />;
  }

  if (RECRUITER_WEB && access === "CANDIDATE") return <RecruiterWebRoleGate />;

  return (
    <NavigationContainer
      ref={navigationRef}
      linking={RECRUITER_WEB ? recruiterWebLinking(access === "RECRUITER") : undefined}
      onReady={updateWebRoute}
      onStateChange={updateWebRoute}
      theme={navigationTheme}
      direction={(RECRUITER_WEB ? language === "ar" : I18nManager.isRTL) ? "rtl" : "ltr"}
    >
      <StatusBar barStyle="dark-content" />
      <RecruiterWebLayout navigation={navigationRef} currentRoute={webRoute}>
        <Stack.Navigator screenOptions={screenOptions}>
          {access !== "access" ? (
            access === "CANDIDATE" ? (
              <>
                <Stack.Screen
                  name="Candidate"
                  component={CandidateTabs}
                  options={{ title: t("navigation.candidate"), headerShown: false }}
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
                <Stack.Screen
                  name="Conversation"
                  component={ConversationScreen}
                  options={{ title: t("navigation.conversation") }}
                />
                <Stack.Screen
                  name="Notifications"
                  component={NotificationsScreen}
                  options={{ title: t("navigation.notifications") }}
                />
                <Stack.Screen
                  name="SpeedMeetingDetail"
                  component={SpeedMeetingDetailScreen}
                  options={{ title: t("navigation.speedMeeting") }}
                />
                <Stack.Screen
                  name="CandidateCampaigns"
                  component={CandidateCampaignsScreen}
                  options={{ title: t("campaigns.title") }}
                />
                <Stack.Screen
                  name="CompanySpace"
                  component={CompanySpaceScreen}
                  options={{ title: t("navigation.companySpace") }}
                />
              </>
            ) : (
              <>
                <Stack.Screen
                  name="Recruiter"
                  component={RecruiterTabs}
                  options={{ title: t("navigation.recruiter"), headerShown: false }}
                />
                <Stack.Screen
                  name="RecruiterTeam"
                  component={TeamScreen}
                  options={{ title: t("team.title") }}
                />
                <Stack.Screen
                  name="RecruiterTeamShares"
                  component={TeamSharesScreen}
                  options={{ title: t("team.shares") }}
                />
                <Stack.Screen
                  name="RecruiterJobDetail"
                  component={RecruiterJobDetailScreen}
                  options={{ title: t("navigation.recruiterJobDetail") }}
                />
                <Stack.Screen
                  name="RecruiterJobEditor"
                  initialParams={{}}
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
                  name="RecruiterCandidateDismissals"
                  component={CandidateDismissalsScreen}
                  options={{ title: t("navigation.recruiterCandidateDismissals") }}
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
                <Stack.Screen
                  name="Conversation"
                  component={ConversationScreen}
                  options={{ title: t("navigation.conversation") }}
                />
                <Stack.Screen
                  name="Notifications"
                  component={NotificationsScreen}
                  options={{ title: t("navigation.notifications") }}
                />
                <Stack.Screen
                  name="RecruiterCampaigns"
                  component={RecruiterCampaignsScreen}
                  options={{ title: t("campaigns.title") }}
                />
                <Stack.Screen
                  name="CampaignEditor"
                  initialParams={{}}
                  component={CampaignEditorScreen}
                  options={{ title: t("campaigns.create") }}
                />
                <Stack.Screen
                  name="RecruiterSpeedMeetings"
                  component={RecruiterSpeedMeetingsScreen}
                  options={{ title: t("navigation.speedMeetings") }}
                />
                <Stack.Screen
                  name="RecruiterSpeedMeeting"
                  component={RecruiterSpeedMeetingScreen}
                  options={{ title: t("navigation.speedMeeting") }}
                />
                <Stack.Screen
                  name="SpeedMeetingEditor"
                  initialParams={{}}
                  component={SpeedMeetingEditorScreen}
                  options={{ title: t("navigation.speedMeetingEditor") }}
                />
              </>
            )
          ) : (
            <>
              <Stack.Screen
                name="GuestTalents"
                component={RECRUITER_WEB ? RecruiterWebWelcome : GuestTalentsScreen}
                options={{ headerShown: false }}
              />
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
              <Stack.Screen
                name="ForgotPassword"
                component={ForgotPasswordScreen}
                options={{ title: t("navigation.forgotPassword") }}
              />
            </>
          )}
          <Stack.Screen
            name="Settings"
            component={SettingsScreen}
            options={{ title: t("navigation.settings") }}
          />
          <Stack.Screen
            name="ContentPage"
            component={ContentPageScreen}
            options={{ title: t("navigation.contentPage") }}
          />
        </Stack.Navigator>
      </RecruiterWebLayout>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  unreachable: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.background,
  },
});
