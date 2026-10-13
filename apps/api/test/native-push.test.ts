import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ConfigError, loadApiConfig } from "../src/config/app-config.js";
import {
  apnsPayload,
  classifyApns,
  classifyFcm,
  fcmPayload,
  NativePushProvider,
  PushSendFailed,
  PushTokenRejected,
} from "../src/notifications/native-push.js";
import type { PushMessage } from "../src/notifications/push-provider.js";

// Envoi réel des notifications push (CDC §9.2, D-015) : APNs (iOS) et FCM HTTP v1 (Android), clés de TEST
// générées pour le test ; aucun appel réseau (FCM : faux serveur ; APNs : jeton et contenu seulement).

const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const p8 = ec.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const rsaPem = rsa.privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const message: PushMessage = {
  title: "Nouveau message",
  body: "Vous avez reçu un message.",
  data: { notificationId: "n-1", type: "MESSAGE", conversationId: "c-1" },
};

const decode = (part: string) =>
  JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;

const apns = {
  keyId: "ABC123DEFG",
  teamId: "TEAM123456",
  privateKey: p8,
  bundleId: "ma.choofcv.app",
  environment: "sandbox" as const,
};
const fcm = {
  projectId: "choofcv-test",
  clientEmail: "push@choofcv-test.iam.gserviceaccount.com",
  privateKey: rsaPem,
  tokenUri: "https://oauth2.googleapis.com/token",
};

describe("APNs (iOS)", () => {
  it("jeton ES256 vérifiable avec la clé publique, réutilisé 50 minutes puis renouvelé", () => {
    let now = 1_760_000_000_000;
    const provider = new NativePushProvider({ apns }, fetch, () => now);
    const first = provider.apnsAuthorization();
    const jwt = first.replace(/^bearer /, "");
    const [header = "", claims = "", signature = ""] = jwt.split(".");
    expect(decode(header)).toEqual({ alg: "ES256", kid: "ABC123DEFG" });
    expect(decode(claims)).toEqual({ iss: "TEAM123456", iat: Math.floor(now / 1000) });
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${claims}`),
        { key: ec.publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
    now += 49 * 60 * 1000;
    expect(provider.apnsAuthorization()).toBe(first);
    now += 2 * 60 * 1000;
    expect(provider.apnsAuthorization()).not.toBe(first);
  });

  it("contenu : alerte, son, données ; jamais de champ absent", () => {
    expect(apnsPayload(message)).toEqual({
      aps: {
        alert: { title: "Nouveau message", body: "Vous avez reçu un message." },
        sound: "default",
      },
      notificationId: "n-1",
      type: "MESSAGE",
      conversationId: "c-1",
    });
  });

  it("réponses : 200 envoyé ; 410 et jeton invalide refusés ; le reste réessayé", () => {
    expect(classifyApns(200, undefined)).toBe("ok");
    expect(classifyApns(410, "Unregistered")).toBe("rejected");
    expect(classifyApns(400, "BadDeviceToken")).toBe("rejected");
    expect(classifyApns(400, "PayloadTooLarge")).toBe("retry");
    expect(classifyApns(429, "TooManyRequests")).toBe("retry");
    expect(classifyApns(503, undefined)).toBe("retry");
  });
});

describe("FCM HTTP v1 (Android)", () => {
  function fakeGoogle(sendStatus: number, sendBody: unknown = { name: "projects/x/messages/1" }) {
    const calls: { url: string; init: RequestInit }[] = [];
    const http = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (String(url) === fcm.tokenUri)
        return new Response(JSON.stringify({ access_token: "jeton-acces", expires_in: 3600 }), {
          status: 200,
        });
      return new Response(JSON.stringify(sendBody), { status: sendStatus });
    }) as typeof fetch;
    return { calls, http };
  }

  it("jeton OAuth signé RS256 (vérifiable), réutilisé ; message envoyé au bon projet", async () => {
    const { calls, http } = fakeGoogle(200);
    const provider = new NativePushProvider({ fcm }, http);
    await provider.send({ platform: "ANDROID", token: "jeton-appareil" }, message);
    await provider.send({ platform: "ANDROID", token: "jeton-appareil-2" }, message);
    expect(calls.filter((c) => c.url === fcm.tokenUri)).toHaveLength(1);

    const assertion = new URLSearchParams(String(calls[0]?.init.body)).get("assertion") ?? "";
    const [header = "", claims = "", signature = ""] = assertion.split(".");
    expect(decode(header)).toEqual({ alg: "RS256", typ: "JWT" });
    expect(decode(claims)).toMatchObject({
      iss: fcm.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: fcm.tokenUri,
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${claims}`),
        rsa.publicKey,
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);

    const send = calls[1];
    expect(send?.url).toBe("https://fcm.googleapis.com/v1/projects/choofcv-test/messages:send");
    expect((send?.init.headers as Record<string, string>)["authorization"]).toBe(
      "Bearer jeton-acces",
    );
    expect(JSON.parse(String(send?.init.body))).toEqual(fcmPayload("jeton-appareil", message));
  });

  it("jeton d'appareil inconnu (404 UNREGISTERED) : refusé ; 503 : à réessayer", async () => {
    const gone = fakeGoogle(404, {
      error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] },
    });
    await expect(
      new NativePushProvider({ fcm }, gone.http).send({ platform: "ANDROID", token: "x" }, message),
    ).rejects.toBeInstanceOf(PushTokenRejected);
    const down = fakeGoogle(503, { error: { status: "UNAVAILABLE" } });
    await expect(
      new NativePushProvider({ fcm }, down.http).send({ platform: "ANDROID", token: "x" }, message),
    ).rejects.toBeInstanceOf(PushSendFailed);
    expect(classifyFcm(400, "INVALID_ARGUMENT")).toBe("retry");
  });

  it("plateforme sans identifiants : échec à réessayer, jamais un refus du jeton", async () => {
    const provider = new NativePushProvider({ apns });
    expect(provider.available).toBe(true);
    await expect(
      provider.send({ platform: "ANDROID", token: "x" }, message),
    ).rejects.toBeInstanceOf(PushSendFailed);
    expect(new NativePushProvider({}).available).toBe(false);
  });
});

describe("configuration", () => {
  const files: Record<string, string> = {
    "/s/pw": "mot-de-passe",
    "/s/apns.p8": p8,
    "/s/fcm.json": JSON.stringify({
      project_id: fcm.projectId,
      client_email: fcm.clientEmail,
      private_key: rsaPem,
    }),
    "/s/bad.json": "{pas du json",
  };
  const secret = (path: string) => {
    const value = files[path];
    if (value === undefined) throw new Error("absent");
    return value;
  };
  const base = { DATABASE_PASSWORD_FILE: "/s/pw" };
  const apnsEnv = {
    APNS_KEY_ID: "ABC123DEFG",
    APNS_TEAM_ID: "TEAM123456",
    APNS_KEY_FILE: "/s/apns.p8",
    APNS_BUNDLE_ID: "ma.choofcv.app",
    APNS_ENVIRONMENT: "production",
  };

  it("sans variables : aucun envoi réel configuré", () => {
    expect(loadApiConfig(base, secret).push).toBeUndefined();
  });

  it("APNs et FCM lus depuis des fichiers ; l'un sans l'autre possible", () => {
    const both = loadApiConfig(
      { ...base, ...apnsEnv, FCM_SERVICE_ACCOUNT_FILE: "/s/fcm.json" },
      secret,
    );
    expect(both.push?.apns).toMatchObject({ keyId: "ABC123DEFG", bundleId: "ma.choofcv.app" });
    expect(both.push?.fcm).toMatchObject({
      projectId: "choofcv-test",
      tokenUri: "https://oauth2.googleapis.com/token",
    });
    expect(
      loadApiConfig({ ...base, FCM_SERVICE_ACCOUNT_FILE: "/s/fcm.json" }, secret).push?.apns,
    ).toBeUndefined();
  });

  it("configuration incomplète ou fichier illisible : erreur explicite au démarrage", () => {
    expect(() => loadApiConfig({ ...base, APNS_KEY_ID: "ABC123DEFG" }, secret)).toThrow(
      ConfigError,
    );
    expect(() => loadApiConfig({ ...base, ...apnsEnv, APNS_KEY_FILE: "/s/pw" }, secret)).toThrow(
      /\.p8/,
    );
    expect(() =>
      loadApiConfig({ ...base, FCM_SERVICE_ACCOUNT_FILE: "/s/bad.json" }, secret),
    ).toThrow(/JSON/);
    expect(() => loadApiConfig({ ...base, FCM_SERVICE_ACCOUNT_FILE: "/s/absent" }, secret)).toThrow(
      ConfigError,
    );
  });
});
