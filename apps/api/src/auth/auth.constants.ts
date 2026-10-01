/** Paramètres de sécurité de l'authentification MVP (CDC §11 : limitation des tentatives). */
export const AUTH_LIMITS = {
  /** Durée de validité d'un code de vérification. */
  codeTtlSeconds: 10 * 60,
  /** Essais autorisés par code ; au-delà, un nouveau code est nécessaire. */
  codeMaxAttempts: 5,
  /** Délai minimal entre deux envois de code pour un même compte. */
  resendCooldownSeconds: 60,
  /** Échecs de connexion consécutifs avant verrouillage temporaire du compte. */
  loginMaxFailures: 5,
  loginLockSeconds: 15 * 60,
  /** Durée de vie d'une session (jeton révocable par la déconnexion). */
  sessionTtlSeconds: 30 * 24 * 60 * 60,
} as const;

/**
 * Version des documents acceptés à l'inscription (conditions, confidentialité, traitement des données).
 * PROVISOIRE : les textes juridiques validés n'existent pas encore ; la version réelle sera enregistrée
 * dès leur publication (avis juridique requis avant toute ouverture au public).
 */
export const LEGAL_DOCUMENTS_VERSION = "provisoire-2026-09-27";

export const ROLES = ["CANDIDATE", "RECRUITER"] as const;
export type Role = (typeof ROLES)[number];
