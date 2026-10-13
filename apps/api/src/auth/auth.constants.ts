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
 * Version des documents acceptés à l'inscription (conditions, confidentialité, traitement des données) tant
 * qu'aucun texte n'est publié. PROVISOIRE : les textes juridiques validés n'existent pas encore (à fournir par
 * Choof CV, avis juridique requis avant toute ouverture au public) ; dès leur publication (§10 « Contenus »), la
 * version publiée est enregistrée et liée à son instantané figé (Lot 10.B, `content_page_versions`).
 */
export const LEGAL_DOCUMENTS_VERSION = "provisoire-2026-09-27";

/**
 * Rôles des comptes (§11 « rôles séparés pour candidats, recruteurs, modérateurs et administrateurs »). Un compte =
 * un rôle (A11). Inscription publique : candidat ou recruteur seulement ; comptes d'administration (Lot 3.K) créés
 * en ligne de commande (`db/staff.ts`), jamais par l'API.
 */
export const ROLES = ["CANDIDATE", "RECRUITER", "MODERATOR", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];
export const PUBLIC_ROLES = ["CANDIDATE", "RECRUITER"] as const;
export type PublicRole = (typeof PUBLIC_ROLES)[number];
/** Modérateur : signalements et CV vidéo ; administrateur : tout, dont comptes et entreprises. */
export const STAFF_ROLES = ["MODERATOR", "ADMIN"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
