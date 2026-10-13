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
  /**
   * Salle `room` pour le participant `identity`, valable `ttlSeconds` ; `null` si indisponible. Spectateur d'un
   * direct (`publish: false`) : reçoit la vidéo, ne publie ni caméra ni micro.
   */
  join(
    room: string,
    identity: string,
    ttlSeconds: number,
    options?: { publish?: boolean },
  ): Promise<LiveRoom | null>;
  /** Fait sortir un participant exclu d'une salle (sans effet si absent ou si aucun fournisseur). */
  removeParticipant(room: string, identity: string): Promise<void>;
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
/** Salle d'un direct (événement emploi ou pitch candidat). */
export const liveEventRoom = (eventId: string) => `le_${eventId}`;

/** Durée maximale d'un jeton : au-delà, l'application en redemande un. */
export const LIVE_TOKEN_MAX_SECONDS = 2 * 60 * 60;

/** Aucun fournisseur configuré : jamais de salle, jamais d'appel externe. */
export class NoLiveProvider implements LiveProvider {
  readonly available = false;
  readonly name = null;
  join(): Promise<LiveRoom | null> {
    return Promise.resolve(null);
  }
  removeParticipant(): Promise<void> {
    return Promise.resolve();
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
    private readonly http: typeof fetch = fetch,
  ) {}

  private sign(identity: string, ttlSeconds: number, video: Record<string, unknown>): string {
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
        video,
      }),
    );
    const signature = createHmac("sha256", this.config.apiSecret)
      .update(`${header}.${claims}`)
      .digest("base64url");
    return `${header}.${claims}.${signature}`;
  }

  join(
    room: string,
    identity: string,
    ttlSeconds: number,
    options: { publish?: boolean } = {},
  ): Promise<LiveRoom | null> {
    const token = this.sign(identity, ttlSeconds, {
      room,
      roomJoin: true,
      canPublish: options.publish ?? true,
      canSubscribe: true,
      canPublishData: false,
    });
    return Promise.resolve({ id: room, token, url: this.config.url });
  }

  /**
   * Exclusion immédiate (API serveur LiveKit `RoomService/RemoveParticipant`, jeton d'administration de cette seule
   * salle, valable 1 minute). Un échec (participant absent, réseau) n'empêche pas l'exclusion côté API : aucun
   * nouveau jeton ne lui est délivré.
   */
  async removeParticipant(room: string, identity: string): Promise<void> {
    const token = this.sign("choofcv-api", 60, { room, roomAdmin: true });
    const origin = this.config.url.replace(/^wss:/, "https:").replace(/\/+$/, "");
    try {
      await this.http(`${origin}/twirp/livekit.RoomService/RemoveParticipant`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ room, identity }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Sans effet sur l'exclusion enregistrée.
    }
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
