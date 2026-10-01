// Contrat de l'API d'authentification (apps/api/src/auth/auth.schemas.ts, OpenAPI `/v1/auth`).

export const ROLES = ["CANDIDATE", "RECRUITER"] as const;
export type Role = (typeof ROLES)[number];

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
}
