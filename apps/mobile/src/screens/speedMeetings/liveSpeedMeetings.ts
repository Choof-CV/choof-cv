/** Rafraîchissement du compteur « en direct » tant que l'écran est affiché. */
export const LIVE_REFRESH_MS = 60_000;

/** Libellé court du compteur : 1 à 9, puis « 9+ ». */
export function liveCountLabel(count: number): string {
  return count > 9 ? "9+" : String(Math.max(0, Math.floor(count)));
}
