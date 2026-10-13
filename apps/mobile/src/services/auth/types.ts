// Contrat de l'API d'authentification (apps/api/src/auth/auth.schemas.ts, OpenAPI `/v1/auth`).

export const ROLES = ["CANDIDATE", "RECRUITER"] as const;
export type Role = (typeof ROLES)[number];
/** Comptes d'administration (Lot 3.K) : jamais utilisés dans l'application mobile (console : D-020). */
export const STAFF_ROLES = ["MODERATOR", "ADMIN"] as const;

export interface User {
  id: string;
  role: Role;
  email: string | null;
  phone: string | null;
  createdAt: string;
}

/** Réponse d'inscription ou de renvoi : un code a été envoyé (destinataire masqué). */
export interface VerificationPending {
  verification: {
    channel: "EMAIL" | "SMS";
    destination: string;
    expiresInSeconds: number;
    resendAvailableInSeconds: number;
  };
}

/** Session ouverte (vérification ou connexion). */
export interface SessionGrant {
  session: { token: string; expiresAt: string };
  user: User;
}

export interface RegisterInput {
  role: Role;
  identifier: string;
  password: string;
  consents: { terms: true; privacy: true; dataProcessing: true };
  /** Langue des textes légaux affichés : l'API enregistre la version acceptée dans cette langue (Lot 10.B). */
  language?: "fr" | "ar";
  consentDocuments?: import("./consentDocuments.ts").ConsentDocuments;
  /** Code de source du lien d'inscription (§14, A14), s'il y en a un. */
  source?: string;
}
