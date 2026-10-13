import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { connect, type ClientHttp2Session } from "node:http2";
import type { PushDevice, PushMessage, PushProvider } from "./push-provider.js";

/**
 * Envoi réel des notifications push (CDC §9.2, D-015) : APNs (Apple, HTTP/2, jeton JWT ES256 d'une clé .p8) pour
 * iOS et FCM HTTP v1 (Google, jeton OAuth 2 d'un compte de service) pour Android. Aucune bibliothèque ajoutée :
 * modules `node:crypto`, `node:http2` et `fetch`. Actif seulement quand les identifiants de Choof CV sont
 * configurés ; sinon le pilote journal (développement) reste utilisé.
 */

export interface ApnsConfig {
  keyId: string;
  teamId: string;
  /** Contenu de la clé .p8 (PEM). */
  privateKey: string;
  /** Identifiant de l'application (bundle id), ex. ma.choofcv.app. */
  bundleId: string;
  environment: "production" | "sandbox";
}

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  /** Clé privée du compte de service (PEM). */
  privateKey: string;
  tokenUri: string;
}

export interface NativePushConfig {
  apns?: ApnsConfig;
  fcm?: FcmConfig;
}

/** Jeton refusé définitivement par Apple ou Google (application désinstallée, jeton expiré) : à oublier. */
export class PushTokenRejected extends Error {
  override readonly name = "PushTokenRejected";
}

/** Échec d'envoi à réessayer plus tard (réseau, quota, service indisponible). */
export class PushSendFailed extends Error {
  override readonly name = "PushSendFailed";
}

const base64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

/** Jeton JWT signé (ES256 pour APNs, RS256 pour Google). */
export function signJwt(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  key: KeyObject,
): string {
  const input = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature =
    header["alg"] === "ES256"
      ? sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" })
      : sign("sha256", Buffer.from(input), key);
  return `${input}.${base64url(signature)}`;
}

/** Données du push en texte (FCM n'accepte que des chaînes) ; aucun champ absent. */
export function pushData(message: PushMessage): Record<string, string> {
  return Object.fromEntries(
    Object.entries(message.data).filter(([, value]) => typeof value === "string"),
  ) as Record<string, string>;
}

/** Corps APNs : alerte, son par défaut, données pour ouvrir le bon écran. */
export function apnsPayload(message: PushMessage): Record<string, unknown> {
  return {
    aps: { alert: { title: message.title, body: message.body }, sound: "default" },
    ...pushData(message),
  };
}

/** Corps FCM HTTP v1. */
export function fcmPayload(token: string, message: PushMessage): Record<string, unknown> {
  return {
    message: {
      token,
      notification: { title: message.title, body: message.body },
      data: pushData(message),
      android: { priority: "HIGH" },
    },
  };
}

/** Réponse APNs → refus définitif du jeton, nouvel essai, ou succès. */
export function classifyApns(
  status: number,
  reason: string | undefined,
): "ok" | "rejected" | "retry" {
  if (status === 200) return "ok";
  if (status === 410) return "rejected";
  if (status === 400 && (reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic"))
    return "rejected";
  return "retry";
}

/** Réponse FCM → refus définitif du jeton, nouvel essai, ou succès. */
export function classifyFcm(
  status: number,
  errorCode: string | undefined,
): "ok" | "rejected" | "retry" {
  if (status === 200) return "ok";
  // 400 (message ou jeton mal formé) n'est pas un refus certain du jeton : nouvel essai, puis échec (plafond).
  if (status === 404 || errorCode === "UNREGISTERED") return "rejected";
  return "retry";
}

type Fetch = typeof fetch;

export class NativePushProvider implements PushProvider {
  private apnsJwt: { value: string; expiresAt: number } | undefined;
  private fcmToken: { value: string; expiresAt: number } | undefined;
  private apnsSession: ClientHttp2Session | undefined;
  private readonly apnsKey: KeyObject | undefined;
  private readonly fcmKey: KeyObject | undefined;

  constructor(
    private readonly config: NativePushConfig,
    private readonly http: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    this.apnsKey = config.apns ? createPrivateKey(config.apns.privateKey) : undefined;
    this.fcmKey = config.fcm ? createPrivateKey(config.fcm.privateKey) : undefined;
  }

  get available(): boolean {
    return this.config.apns !== undefined || this.config.fcm !== undefined;
  }

  async send(device: PushDevice, message: PushMessage): Promise<void> {
    if (device.platform === "IOS") return this.sendApns(device.token, message);
    return this.sendFcm(device.token, message);
  }

  close(): void {
    this.apnsSession?.close();
    this.apnsSession = undefined;
  }

  /** Jeton d'authentification APNs : valable une heure chez Apple, renouvelé toutes les 50 minutes. */
  apnsAuthorization(): string {
    const apns = this.config.apns;
    if (apns === undefined || this.apnsKey === undefined)
      throw new PushSendFailed("APNs non configuré");
    if (this.apnsJwt === undefined || this.now() >= this.apnsJwt.expiresAt) {
      const issuedAt = Math.floor(this.now() / 1000);
      this.apnsJwt = {
        value: signJwt(
          { alg: "ES256", kid: apns.keyId },
          { iss: apns.teamId, iat: issuedAt },
          this.apnsKey,
        ),
        expiresAt: this.now() + 50 * 60 * 1000,
      };
    }
    return `bearer ${this.apnsJwt.value}`;
  }

  private async sendApns(token: string, message: PushMessage): Promise<void> {
    const apns = this.config.apns;
    if (apns === undefined) throw new PushSendFailed("APNs non configuré");
    const origin =
      apns.environment === "production"
        ? "https://api.push.apple.com"
        : "https://api.sandbox.push.apple.com";
    if (this.apnsSession === undefined || this.apnsSession.closed || this.apnsSession.destroyed) {
      const session = connect(origin);
      session.on("error", () => session.destroy());
      session.on("close", () => {
        if (this.apnsSession === session) this.apnsSession = undefined;
      });
      session.unref();
      this.apnsSession = session;
    }
    const session = this.apnsSession;
    const body = JSON.stringify(apnsPayload(message));
    const { status, reason } = await new Promise<{ status: number; reason?: string }>(
      (resolve, reject) => {
        const request = session.request({
          ":method": "POST",
          ":path": `/3/device/${encodeURIComponent(token)}`,
          authorization: this.apnsAuthorization(),
          "apns-topic": apns.bundleId,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "content-type": "application/json",
        });
        let status = 0;
        let text = "";
        request.setEncoding("utf8");
        request.setTimeout(15_000, () => request.close());
        request.on("response", (headers) => {
          status = Number(headers[":status"] ?? 0);
        });
        request.on("data", (chunk: string) => {
          text += chunk;
        });
        request.on("end", () => {
          let reason: string | undefined;
          try {
            reason = (JSON.parse(text || "{}") as { reason?: string }).reason;
          } catch {
            reason = undefined;
          }
          resolve(reason === undefined ? { status } : { status, reason });
        });
        request.on("error", reject);
        request.end(body);
      },
    ).catch(() => {
      throw new PushSendFailed("APNs injoignable");
    });
    const outcome = classifyApns(status, reason);
    if (outcome === "rejected")
      throw new PushTokenRejected(`APNs ${status} ${reason ?? ""}`.trim());
    if (outcome === "retry") throw new PushSendFailed(`APNs ${status} ${reason ?? ""}`.trim());
  }

  /** Jeton d'accès Google (OAuth 2, compte de service), réutilisé jusqu'à une minute avant son expiration. */
  async fcmAccessToken(): Promise<string> {
    const fcm = this.config.fcm;
    if (fcm === undefined || this.fcmKey === undefined)
      throw new PushSendFailed("FCM non configuré");
    if (this.fcmToken !== undefined && this.now() < this.fcmToken.expiresAt)
      return this.fcmToken.value;
    const issuedAt = Math.floor(this.now() / 1000);
    const assertion = signJwt(
      { alg: "RS256", typ: "JWT" },
      {
        iss: fcm.clientEmail,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: fcm.tokenUri,
        iat: issuedAt,
        exp: issuedAt + 3600,
      },
      this.fcmKey,
    );
    let response: Response;
    try {
      response = await this.http(fcm.tokenUri, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion,
        }).toString(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new PushSendFailed("Google OAuth injoignable");
    }
    const data = (await response.json().catch(() => ({}))) as {
      access_token?: unknown;
      expires_in?: unknown;
    };
    if (!response.ok || typeof data.access_token !== "string")
      throw new PushSendFailed(`Google OAuth ${response.status}`);
    const lifetime = typeof data.expires_in === "number" ? data.expires_in : 3600;
    this.fcmToken = {
      value: data.access_token,
      expiresAt: this.now() + Math.max(lifetime - 60, 60) * 1000,
    };
    return data.access_token;
  }

  private async sendFcm(token: string, message: PushMessage): Promise<void> {
    const fcm = this.config.fcm;
    if (fcm === undefined) throw new PushSendFailed("FCM non configuré");
    const accessToken = await this.fcmAccessToken();
    let response: Response;
    try {
      response = await this.http(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcm.projectId)}/messages:send`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify(fcmPayload(token, message)),
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch {
      throw new PushSendFailed("FCM injoignable");
    }
    if (response.status === 401) this.fcmToken = undefined;
    const data = (await response.json().catch(() => ({}))) as {
      error?: { status?: string; details?: { errorCode?: string }[] };
    };
    const errorCode =
      data.error?.details?.find((d) => d.errorCode)?.errorCode ?? data.error?.status;
    const outcome = classifyFcm(response.status, errorCode);
    if (outcome === "rejected")
      throw new PushTokenRejected(`FCM ${response.status} ${errorCode ?? ""}`.trim());
    if (outcome === "retry")
      throw new PushSendFailed(`FCM ${response.status} ${errorCode ?? ""}`.trim());
  }
}
