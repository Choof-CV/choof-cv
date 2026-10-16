/** En-tête de corrélation reconnu par l'API (apps/api/src/logging/logging.module.ts). */
export const REQUEST_ID_HEADER = "x-request-id";

/** Format accepté par l'API ; un identifiant hors format est ignoré et remplacé côté serveur. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

/**
 * Identifiant de corrélation d'une requête (`mob-` + 24 caractères hexadécimaux).
 * Sert au diagnostic des logs, pas à la sécurité : Math.random suffit (aucun module natif requis).
 */
export function createRequestId(random: () => number = Math.random): string {
  let hex = "";
  for (let i = 0; i < 24; i += 1) {
    hex += Math.floor(random() * 16).toString(16);
  }
  return `mob-${hex}`;
}
