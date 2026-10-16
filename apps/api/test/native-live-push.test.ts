import { generateKeyPairSync, verify } from "node:crypto";
import { RoomServiceClient, TokenVerifier } from "livekit-server-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveKitProvider } from "../src/restored/speed-meetings/livekit-provider.js";
import {
  FcmApnsProvider,
  NativePushError,
  type ApnsTransport,
} from "../src/restored/notifications/native-push-provider.js";
import { loadApiConfig } from "../src/restored/config/app-config.js";

const message = {
  title: "Votre tour",
  body: "Ouvrez Choof CV.",
  data: { type: "SPEED_MEETING", speedMeetingId: "event" },
};
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = (key: typeof rsa.privateKey) => key.export({ type: "pkcs8", format: "pem" }).toString();
const fcm = {
  projectId: "choofcv-test",
  clientEmail: "test@choofcv-test.iam.gserviceaccount.com",
  privateKey: pem(rsa.privateKey),
};
const apns = {
  privateKey: pem(ec.privateKey),
  keyId: "ABCDEFGHIJ",
  teamId: "KLMNOPQRST",
  topic: "ma.choofcv.test",
  sandbox: true,
};
afterEach(() => vi.restoreAllMocks());

describe("native video access", () => {
  it("signs distinct camera/microphone-only room grants with 120-second validity", async () => {
    vi.spyOn(RoomServiceClient.prototype, "createRoom").mockResolvedValue(
      {} as Awaited<ReturnType<RoomServiceClient["createRoom"]>>,
    );
    const config = {
      url: "wss://video.choofcv.example",
      apiKey: "test-key",
      apiSecret: "a".repeat(40),
    };
    const provider = new LiveKitProvider(config);
    const candidate = await provider.roomFor("event", "registration", "CANDIDATE");
    const recruiter = await provider.roomFor("event", "registration", "COMPANY");
    expect(candidate.id).toBe(recruiter.id);
    const verifier = new TokenVerifier(config.apiKey, config.apiSecret);
    const claims = await verifier.verify(candidate.token);
    expect(claims.sub).toBe("candidate");
    expect(typeof claims.exp).toBe("number");
    expect(typeof claims.nbf).toBe("number");
    expect((claims.exp ?? Infinity) - (claims.nbf ?? 0)).toBeLessThanOrEqual(120);
    expect(claims.video).toMatchObject({
      room: candidate.id,
      roomJoin: true,
      canPublishData: false,
      canPublishSources: ["camera", "microphone"],
    });
    expect((await verifier.verify(recruiter.token)).sub).toBe("company");
    expect(RoomServiceClient.prototype.createRoom).toHaveBeenCalledWith(
      expect.objectContaining({ name: candidate.id, maxParticipants: 2 }),
    );
    await expect(
      new TokenVerifier(config.apiKey, "b".repeat(40)).verify(candidate.token),
    ).rejects.toThrow();
    vi.spyOn(RoomServiceClient.prototype, "deleteRoom").mockResolvedValue(undefined);
    await provider.closeRoom("event", "registration");
    expect(RoomServiceClient.prototype.deleteRoom).toHaveBeenCalledWith(candidate.id);
  });
});

describe("native push transports", () => {
  it("authorizes FCM with a valid RSA assertion, caches OAuth and sends deep-link IDs", async () => {
    const calls: { url: string; options?: RequestInit }[] = [];
    const http: typeof fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(
        JSON.stringify(
          String(url).includes("oauth2")
            ? { access_token: "test-access", expires_in: 3600 }
            : { name: "projects/test/messages/id" },
        ),
        { status: 200 },
      );
    };
    const provider = new FcmApnsProvider({ fcm }, http);
    await provider.send({ platform: "ANDROID", token: "device-one" }, message);
    await provider.send({ platform: "ANDROID", token: "device-two" }, message);
    expect(calls).toHaveLength(3);
    const assertion = new URLSearchParams(calls[0]?.options?.body as URLSearchParams).get(
      "assertion",
    );
    expect(assertion).toBeTruthy();
    const parts = (assertion ?? "").split(".");
    expect(
      verify(
        "RSA-SHA256",
        Buffer.from(`${parts[0]}.${parts[1]}`),
        rsa.publicKey,
        Buffer.from(parts[2] ?? "", "base64url"),
      ),
    ).toBe(true);
    const claims = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString());
    expect(claims.scope).toBe("https://www.googleapis.com/auth/firebase.messaging");
    expect(calls[1]?.url).toBe("https://fcm.googleapis.com/v1/projects/choofcv-test/messages:send");
    expect(JSON.parse(calls[1]?.options?.body as string).message.data).toEqual(message.data);
  });
  it("deletes only an explicitly unregistered FCM token and retries transient failures", async () => {
    let status = 404,
      errorCode = "UNREGISTERED";
    const http: typeof fetch = async (url) =>
      new Response(
        JSON.stringify(
          String(url).includes("oauth2")
            ? { access_token: "test", expires_in: 3600 }
            : { error: { details: [{ errorCode }] } },
        ),
        { status: String(url).includes("oauth2") ? 200 : status },
      );
    const provider = new FcmApnsProvider({ fcm }, http);
    await expect(
      provider.send({ platform: "ANDROID", token: "device" }, message),
    ).rejects.toMatchObject({ invalidDevice: true });
    status = 400;
    errorCode = "INVALID_ARGUMENT";
    await expect(
      provider.send({ platform: "ANDROID", token: "device" }, message),
    ).rejects.toMatchObject({ invalidDevice: false, retryable: false });
    status = 503;
    errorCode = "UNAVAILABLE";
    await expect(
      provider.send({ platform: "ANDROID", token: "device" }, message),
    ).rejects.toMatchObject({ invalidDevice: false, retryable: true });
  });
  it("signs APNs P-256 tokens, uses the configured topic and rejects unsafe device paths", async () => {
    let sent: { authority: string; headers: Record<string, string>; payload: string } | undefined;
    const apple: ApnsTransport = async (authority, headers, payload) => {
      sent = { authority, headers, payload };
      return { status: 200, body: {} };
    };
    const provider = new FcmApnsProvider({ apns }, fetch, apple);
    await provider.send({ platform: "IOS", token: "a".repeat(64) }, message);
    expect(sent?.authority).toBe("https://api.sandbox.push.apple.com");
    expect(sent?.headers["apns-topic"]).toBe(apns.topic);
    const parts = (sent?.headers.authorization?.slice(7) ?? "").split(".");
    expect(
      verify(
        "sha256",
        Buffer.from(`${parts[0]}.${parts[1]}`),
        { key: ec.publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(parts[2] ?? "", "base64url"),
      ),
    ).toBe(true);
    expect(JSON.parse(sent?.payload ?? "{}").speedMeetingId).toBe("event");
    await expect(
      provider.send({ platform: "IOS", token: "../other" }, message),
    ).rejects.toBeInstanceOf(NativePushError);
    const disabled = new FcmApnsProvider(undefined);
    expect(disabled.available).toBe(false);
    expect(disabled.supports("ANDROID")).toBe(false);
  });
  it("accepts the existing local API key variable and gives a key file precedence", () => {
    const env = {
      DATABASE_PASSWORD_FILE: "db",
      LIVEKIT_URL: "wss://video.choofcv.example",
      LIVEKIT_API_KEY: "existing-test-key",
      LIVEKIT_API_SECRET_FILE: "secret",
    };
    const read = (path: string) =>
      path === "secret" ? "a".repeat(40) : path === "key" ? "file-test-key" : "test-password";
    expect(loadApiConfig(env, read).livekit?.apiKey).toBe("existing-test-key");
    expect(loadApiConfig({ ...env, LIVEKIT_API_KEY_FILE: "key" }, read).livekit?.apiKey).toBe(
      "file-test-key",
    );
  });
  it("rejects partial configuration without printing credential content", () => {
    expect(() =>
      loadApiConfig(
        { DATABASE_PASSWORD_FILE: "db", LIVEKIT_URL: "wss://video.example" },
        () => "private-value",
      ),
    ).toThrow("both LiveKit credential files");
    expect(() =>
      loadApiConfig(
        { DATABASE_PASSWORD_FILE: "db", PUSH_APNS_KEY_ID: apns.keyId },
        () => "private-value",
      ),
    ).toThrow("All PUSH_APNS");
  });
});
