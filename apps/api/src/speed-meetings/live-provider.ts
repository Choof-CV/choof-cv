import { createHmac, randomUUID } from "node:crypto";

/**
 * Visio intégrée (CDC §9.3 « entretiens vidéo privés », §9.4 « entretien vidéo court ») : fournisseur temps réel
 * derrière une interface (D-013 : SFU WebRTC ; D-064 : LiveKit). L'API ne transporte aucune vidéo : elle délivre à
 * chaque participant autorisé un jeton court, propre à une salle, et l'application se connecte au serveur LiveKit.
 * Sans configuration, `NoLiveProvider` répond « indisponible » : l'entretien à distance passe par le lien de visio
 * fourni par l'entreprise (repli du 05/10/2026).
 */
export interface LiveRoom {
  id: string;
  /** Jeton de participation (court, propre au participant et à la salle). */
  token: string;
  /** Adresse du serveur temps réel (wss://…) à laquelle l'application se connecte. */
  url: string;
}

export interface LiveProvider {
  readonly available: boolean;
  readonly name: string | null;
  /** Salle `room` pour le participant `identity`, valable `ttlSeconds` ; `null` si indisponible. */
  join(room: string, identity: string, ttlSeconds: number): Promise<LiveRoom | null>;
  /** Salle de l'entretien d'une inscription à un Speed Meeting ; `null` si indisponible. */
  roomFor(
    speedMeetingId: string,
    registrationId: string,
    participant: "COMPANY" | "CANDIDATE",
    ttlSeconds?: number,
  ): Promise<LiveRoom | null>;
}

export const LIVE_PROVIDER = Symbol("LIVE_PROVIDER");

/** Salle d'un entretien de Speed Meeting (une par inscription) et d'un entretien vidéo privé (une par invitation). */
export const speedMeetingRoom = (registrationId: string) => `sm_${registrationId}`;
export const interviewRoom = (invitationId: string) => `iv_${invitationId}`;

/** Durée maximale d'un jeton : au-delà, l'application en redemande un. */
export const LIVE_TOKEN_MAX_SECONDS = 2 * 60 * 60;

/** Aucun fournisseur configuré : jamais de salle, jamais d'appel externe. */
export class NoLiveProvider implements LiveProvider {
  readonly available = false;
  readonly name = null;
  join(): Promise<LiveRoom | null> {
    return Promise.resolve(null);
  }
  roomFor(): Promise<LiveRoom | null> {
    return Promise.resolve(null);
  }
}

export interface LiveKitConfig {
  /** wss://… (LiveKit Cloud ou serveur auto-hébergé). */
  url: string;
  apiKey: string;
  apiSecret: string;
}

const base64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

/**
 * LiveKit (D-064) : jeton d'accès JWT HS256 signé avec la clé secrète de l'API LiveKit (format documenté par
 * LiveKit : `iss` = clé, `sub` = identité, droits `video`). Droits limités à la salle : rejoindre, publier caméra et
 * micro, recevoir ; ni création ni administration de salle, ni enregistrement.
 */
export class LiveKitProvider implements LiveProvider {
  readonly available = true;
  readonly name = "livekit";

  constructor(
    private readonly config: LiveKitConfig,
    private readonly now: () => number = Date.now,
  ) {}

  join(room: string, identity: string, ttlSeconds: number): Promise<LiveRoom | null> {
    const issuedAt = Math.floor(this.now() / 1000);
    const ttl = Math.max(60, Math.min(Math.floor(ttlSeconds), LIVE_TOKEN_MAX_SECONDS));
    const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const claims = base64url(
      JSON.stringify({
        iss: this.config.apiKey,
        sub: identity,
        jti: randomUUID(),
        nbf: issuedAt - 10,
        exp: issuedAt + ttl,
        video: {
          room,
          roomJoin: true,
          canPublish: true,
          canSubscribe: true,
          canPublishData: false,
        },
      }),
    );
    const signature = createHmac("sha256", this.config.apiSecret)
      .update(`${header}.${claims}`)
      .digest("base64url");
    return Promise.resolve({
      id: room,
      token: `${header}.${claims}.${signature}`,
      url: this.config.url,
    });
  }

  roomFor(
    _speedMeetingId: string,
    registrationId: string,
    participant: "COMPANY" | "CANDIDATE",
    ttlSeconds = 30 * 60,
  ): Promise<LiveRoom | null> {
    return this.join(
      speedMeetingRoom(registrationId),
      `${participant.toLowerCase()}_${registrationId}`,
      ttlSeconds,
    );
  }
}
