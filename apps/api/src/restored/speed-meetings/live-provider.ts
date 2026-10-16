/**
 * Visio intégrée des entretiens courts (CDC §9.3, §9.4 « entretien vidéo court ») : fournisseur temps réel derrière
 * une interface (D-013 : SFU WebRTC proposé, LiveKit ; O-004 : fournisseur et région, OUVERTS). Tant qu'aucun
 * fournisseur n'est choisi, `NoLiveProvider` répond « indisponible » : l'entretien à distance passe par le lien de
 * visio fourni par l'entreprise (choix d'Omar du 05/10/2026).
 */
export interface LiveRoom {
  id: string;
  /** Jeton de participation (court, propre au participant). */
  token: string;
  serverUrl: string;
}

export interface LiveProvider {
  readonly available: boolean;
  readonly name: string | null;
  /** Salle de l'entretien d'une inscription, pour un participant ; `null` si indisponible. */
  roomFor(
    speedMeetingId: string,
    registrationId: string,
    participant: "COMPANY" | "CANDIDATE",
  ): Promise<LiveRoom | null>;
  closeRoom(speedMeetingId: string, registrationId: string): Promise<void>;
}

export const LIVE_PROVIDER = Symbol("LIVE_PROVIDER");

/** Aucun fournisseur (D-013 / O-004 ouverts) : jamais de salle, jamais d'appel externe. */
export class NoLiveProvider implements LiveProvider {
  readonly available = false;
  readonly name = null;
  roomFor(): Promise<LiveRoom | null> {
    return Promise.resolve(null);
  }
  closeRoom(): Promise<void> {
    return Promise.resolve();
  }
}
