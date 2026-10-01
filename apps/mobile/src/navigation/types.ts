import type { NavigatorScreenParams } from "@react-navigation/native";
import type { VerificationPending } from "../services/auth/types.ts";

/** Espaces par rôle (CDC §6 candidat, §7 recruteur) : une seule application, deux espaces. */
export type Space = "candidate" | "recruiter";

/** Onglets des espaces ; le contenu diffère selon le rôle (« Discover » : espace recruteur seulement). */
export type SpaceTabParamList = {
  Discover: undefined;
  Jobs: undefined;
  Applications: undefined;
  Messaging: undefined;
  Profile: undefined;
};

export type RootStackParamList = {
  Welcome: undefined;
  Login: undefined;
  Register: undefined;
  /** Saisie du code : identifiant saisi et, si connu, détails de l'envoi (destinataire masqué). */
  Verify: { identifier: string; verification?: VerificationPending["verification"] };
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
};
