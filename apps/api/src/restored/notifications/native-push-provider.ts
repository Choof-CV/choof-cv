import { createPrivateKey, createSign, sign } from "node:crypto";
import { connect } from "node:http2";
import type { ApiConfig } from "../config/app-config.js";

export type NativeDevice = { platform: "IOS" | "ANDROID"; token: string };
export type NativeMessage = { title: string; body: string; data: Record<string, string> };
export class NativePushError extends Error {
  constructor(
    readonly invalidDevice: boolean,
    readonly retryable: boolean,
    readonly invalidSince?: number,
  ) {
    super("Native push request failed");
  }
}
export interface NativePushProvider {
  readonly available: boolean;
  supports(platform: NativeDevice["platform"]): boolean;
  send(device: NativeDevice, message: NativeMessage): Promise<void>;
}
export const NATIVE_PUSH_PROVIDER = Symbol("NATIVE_PUSH_PROVIDER");
type HttpReply = { status: number; body: unknown };
export type ApnsTransport = (
  authority: string,
  headers: Record<string, string>,
  payload: string,
) => Promise<HttpReply>;
export const sendApns: ApnsTransport = (authority, headers, payload) =>
  new Promise((resolve, reject) => {
    const connection = connect(authority);
    connection.on("error", () => reject(new NativePushError(false, true)));
    const request = connection.request(headers);
    let status = 0,
      body = "";
    request.setEncoding("utf8");
    request.setTimeout(10_000, () => {
      request.close();
      connection.destroy();
      reject(new NativePushError(false, true));
    });
    request.on("response", (h) => {
      status = Number(h[":status"]);
    });
    request.on("data", (chunk: string) => {
      body += chunk;
      if (body.length > 16_384) request.close();
    });
    request.on("error", () => {
      connection.destroy();
      reject(new NativePushError(false, true));
    });
    request.on("end", () => {
      connection.close();
      try {
        resolve({ status, body: body ? JSON.parse(body) : {} });
      } catch {
        reject(new NativePushError(false, true));
      }
    });
    request.end(payload);
  });

/** Real FCM HTTP v1 / APNs transports; credentials never leave the server. */
export class FcmApnsProvider implements NativePushProvider {
  private oauth?: { value: string; expires: number };
  private oauthPending?: Promise<string>;
  private apnsJwt?: { value: string; expires: number };
  constructor(
    private readonly config: ApiConfig["nativePush"],
    private readonly http: typeof fetch = fetch,
    private readonly apple: ApnsTransport = sendApns,
    private readonly now: () => number = Date.now,
  ) {
    try {
      if (config?.fcm && createPrivateKey(config.fcm.privateKey).asymmetricKeyType !== "rsa")
        throw new Error();
      if (
        config?.apns &&
        createPrivateKey(config.apns.privateKey).asymmetricKeyDetails?.namedCurve !== "prime256v1"
      )
        throw new Error();
    } catch {
      throw new Error("Native push credential key is invalid");
    }
  }
  get available() {
    return !!(this.config?.fcm || this.config?.apns);
  }
  supports(platform: NativeDevice["platform"]) {
    return platform === "IOS" ? !!this.config?.apns : !!this.config?.fcm;
  }
  async send(device: NativeDevice, message: NativeMessage) {
    if (!this.supports(device.platform)) throw new NativePushError(false, true);
    if (device.platform === "IOS" && !/^[a-fA-F0-9]{64,200}$/.test(device.token))
      throw new NativePushError(true, false);
    if (device.platform === "ANDROID") await this.android(device.token, message);
    else await this.ios(device.token, message);
  }
  private async accessToken() {
    if (this.oauth && this.oauth.expires > this.now()) return this.oauth.value;
    if (this.oauthPending) return this.oauthPending;
    this.oauthPending = this.authorizeGoogle();
    try {
      return await this.oauthPending;
    } finally {
      this.oauthPending = undefined;
    }
  }
  private async authorizeGoogle() {
    const config = this.config?.fcm;
    if (!config) throw new NativePushError(false, true);
    const now = Math.floor(this.now() / 1000);
    const body = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
      iss: config.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })}`;
    const signer = createSign("RSA-SHA256");
    signer.update(body);
    const assertion = `${body}.${signer.sign(config.privateKey).toString("base64url")}`;
    const response = await this.http("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    const value = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!response.ok || !value.access_token || !Number.isFinite(value.expires_in))
      throw new NativePushError(false, true);
    this.oauth = {
      value: value.access_token,
      expires: this.now() + Math.max(1, (value.expires_in ?? 0) - 60) * 1000,
    };
    return value.access_token;
  }
  private async android(token: string, message: NativeMessage) {
    const config = this.config?.fcm;
    if (!config) throw new NativePushError(false, true);
    const response = await this.http(
      `https://fcm.googleapis.com/v1/projects/${config.projectId}/messages:send`,
      {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: `Bearer ${await this.accessToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: message.title, body: message.body },
            data: message.data,
            android: { priority: "HIGH", ttl: "300s", notification: { channel_id: "default" } },
          },
        }),
      },
    );
    const value = (await response.json()) as {
      name?: string;
      error?: { details?: { errorCode?: string }[] };
    };
    if (response.ok && value.name) return;
    if (response.status === 401) this.oauth = undefined;
    const invalid = value.error?.details?.some((d) => d.errorCode === "UNREGISTERED") ?? false;
    throw new NativePushError(
      invalid,
      response.status === 401 || response.status === 429 || response.status >= 500,
    );
  }
  private async ios(token: string, message: NativeMessage) {
    const config = this.config?.apns;
    if (!config) throw new NativePushError(false, true);
    if (!this.apnsJwt || this.apnsJwt.expires <= this.now()) {
      const body = `${encode({ alg: "ES256", kid: config.keyId })}.${encode({ iss: config.teamId, iat: Math.floor(this.now() / 1000) })}`;
      this.apnsJwt = {
        value: `${body}.${sign("sha256", Buffer.from(body), { key: config.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`,
        expires: this.now() + 50 * 60_000,
      };
    }
    const reply = await this.apple(
      config.sandbox ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com",
      {
        ":method": "POST",
        ":path": `/3/device/${token}`,
        authorization: `bearer ${this.apnsJwt.value}`,
        "apns-topic": config.topic,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-expiration": String(Math.floor(this.now() / 1000) + 300),
        "content-type": "application/json",
      },
      JSON.stringify({
        aps: { alert: { title: message.title, body: message.body }, sound: "default" },
        ...message.data,
      }),
    );
    if (reply.status === 200) return;
    const data = reply.body as { reason?: string; timestamp?: number };
    if (data.reason === "ExpiredProviderToken") this.apnsJwt = undefined;
    throw new NativePushError(
      data.reason === "Unregistered" || data.reason === "BadDeviceToken",
      reply.status === 429 || reply.status >= 500 || data.reason === "ExpiredProviderToken",
      data.timestamp,
    );
  }
}
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
