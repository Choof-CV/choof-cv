import type { NavigatorScreenParams } from "@react-navigation/native";
import type { Role, VerificationPending } from "../services/auth/types.ts";

/** Espaces par rôle (CDC §6 candidat, §7 recruteur) : une seule application, deux espaces. */
export type Space = "candidate" | "recruiter";

/**
 * Onglets des espaces ; le contenu diffère selon le rôle (« Discover » : espace recruteur seulement).
 * Messagerie : onglet affiché depuis le lot 3.J.
 */
export type SpaceTabParamList = {
  Discover: undefined;
  Jobs: undefined;
  Applications: undefined;
  Messages: undefined;
  Profile: undefined;
};

export type RootStackParamList = {
  RecruiterCampaigns: undefined;
  CandidateCampaigns: { companyId?: string } | undefined;
  CampaignEditor: { campaignId?: string };
  /** Accueil sans compte : fil public des CV vidéo (opt-in des candidats). */
  GuestTalents: undefined;
  Welcome: undefined;
  Login: undefined;
  /** Inscription : rôle déjà choisi sur l'accueil (facultatif, modifiable à l'étape 1). */
  Register: { role?: Role } | undefined;
  /** Saisie du code : identifiant saisi et, si connu, détails de l'envoi (destinataire masqué). */
  Verify: { identifier: string; verification?: VerificationPending["verification"] };
  /** Récupération du mot de passe (Lot 10, §9.2) : identifiant déjà saisi à la connexion, s'il y en a un. */
  ForgotPassword: { identifier?: string } | undefined;
  /** Contenus de l'administration (FAQ, règles, aide, textes légaux), lisibles avec ou sans session. */
  ContentPage: { kind: "FAQ" | "RULES" | "HELP" | "TERMS" | "PRIVACY" | "DATA_PROCESSING" };
  /** Profils ignorés par le recruteur (Lot 10, §7.2). */
  RecruiterCandidateDismissals: undefined;
  Candidate: NavigatorScreenParams<SpaceTabParamList> | undefined;
  Recruiter: NavigatorScreenParams<SpaceTabParamList> | undefined;
  Settings: undefined;
  /** Espace candidat (Lot 3.F) : identifiants d'offre ou de candidature, jamais de candidat. */
  JobDetail: { jobId: string };
  Apply: { jobId: string };
  ApplicationDetail: { applicationId: string };
  Favorites: undefined;
  /** Espace recruteur (Lot 4) : identifiants d'offre ou de candidature, jamais d'entreprise. */
  RecruiterJobDetail: { jobId: string };
  RecruiterJobEditor: { jobId?: string };
  ReceivedApplications: { jobId: string; title: string };
  RecruiterApplicationDetail: { applicationId: string };
  /** Fil de découverte (Lot 3.H) : candidat désigné par son CV vidéo publié. */
  RecruiterCandidateDetail: { videoCvId: string };
  RecruiterCandidateFavorites: undefined;
  /** Invitations (Lot 3.I) : identifiants d'invitation, de candidature ou de CV vidéo, jamais de compte. */
  Invitations: undefined;
  InvitationDetail: { invitationId: string };
  RecruiterInvitations: { applicationId?: string } | undefined;
  InviteToApply: { videoCvId: string; name: string };
  ApplicationInvitation: { applicationId: string; kind: "INTERVIEW" | "INFO_REQUEST" };
  /** Messagerie et notifications (Lot 3.J) : identifiant de conversation, jamais de compte. */
  Conversation: { conversationId: string };
  Notifications: undefined;
  /** Speed Meetings (Lot 9) : identifiant d'événement, jamais de compte ni d'entreprise. */
  SpeedMeetingDetail: { speedMeetingId: string };
  /** Entretien vidéo dans l'application (§9.3, §9.4) : Speed Meeting ou invitation à un entretien vidéo. */
  /** Directs (§9.3) : liste et programmation, puis un direct. */
  /** Équipe de l'entreprise et partage de profils (§7.2). */
  RecruiterTeam: undefined;
  TeamShare: { videoCvId: string; candidateName: string };
  LiveEvents: undefined;
  LiveEvent: { eventId: string };
  LiveCall: { source: import("../services/live/live.ts").LiveSource };
  RecruiterSpeedMeetings: undefined;
  RecruiterSpeedMeeting: { speedMeetingId: string };
  SpeedMeetingEditor: { speedMeetingId?: string };
  /** Espace de l'entreprise vu par le candidat (§7.1, §9.4). */
  CompanySpace: { companyId: string };
};
