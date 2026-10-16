import type { LinkingOptions } from "@react-navigation/native";
import type { RootStackParamList } from "../navigation/types.ts";
/** Only screens present for the current role can be restored from a browser URL. */
export function recruiterWebLinking(signedIn: boolean): LinkingOptions<RootStackParamList> {
  return {
    prefixes: [],
    config: {
      screens: {
        ...(signedIn
          ? {
              Recruiter: {
                path: "recruteur",
                screens: {
                  Discover: "talents",
                  Jobs: "offres",
                  Applications: "candidatures",
                  Messages: "messages",
                  Profile: "entreprise",
                },
              },
              RecruiterTeam: "recruteur/equipe",
              RecruiterTeamShares: "recruteur/partages",
              RecruiterCandidateFavorites: "recruteur/favoris",
              RecruiterCandidateDismissals: "recruteur/ignores",
              RecruiterCandidateDetail: "recruteur/talents/:videoCvId",
              RecruiterJobDetail: "recruteur/offres/:jobId",
              RecruiterJobEditor: "recruteur/offre-edition",
              ReceivedApplications: "recruteur/offres/:jobId/candidatures",
              RecruiterApplicationDetail: "recruteur/candidatures/:applicationId",
              RecruiterInvitations: "recruteur/invitations",
              InviteToApply: "recruteur/talents/:videoCvId/inviter",
              ApplicationInvitation: "recruteur/candidatures/:applicationId/inviter/:kind",
              RecruiterSpeedMeetings: "recruteur/speed-meetings",
              RecruiterSpeedMeeting: "recruteur/speed-meetings/:speedMeetingId",
              SpeedMeetingEditor: "recruteur/speed-meeting-edition",
              RecruiterCampaigns: "recruteur/annonces",
              CampaignEditor: "recruteur/annonce-edition",
              Conversation: "recruteur/messages/:conversationId",
              Notifications: "recruteur/notifications",
            }
          : {
              GuestTalents: "",
              Welcome: "accueil",
              Login: "connexion",
              Register: "inscription",
              Verify: "verification",
              ForgotPassword: "mot-de-passe",
            }),
        Settings: "parametres",
        ContentPage: "informations/:kind",
      },
    },
  };
}
