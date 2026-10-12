import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ConfigError, loadApiConfig } from "../src/config/app-config.js";
import {
  interviewRoom,
  LIVE_TOKEN_MAX_SECONDS,
  LiveKitProvider,
  NoLiveProvider,
  speedMeetingRoom,
} from "../src/speed-meetings/live-provider.js";

// Vidéo en direct (CDC §9.3, §9.4, D-064) : jetons LiveKit de TEST, aucun serveur contacté.

const secret = "secret-de-test-livekit-0123456789abcdef";
const decode = (part: string) =>
  JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;

describe("LiveKit", () => {
  const now = 1_760_000_000_000;
  const provider = new LiveKitProvider(
    { url: "wss://live.example.test", apiKey: "APItest", apiSecret: secret },
    () => now,
  );

  it("jeton HS256 signé avec la clé secrète ; droits limités à la salle", async () => {
    const room = await provider.join("iv_1", "candidate_u1", 900);
    expect(room).toMatchObject({ id: "iv_1", url: "wss://live.example.test" });
    const [header = "", body = "", signature = ""] = room?.token.split(".") ?? [];
    expect(decode(header)).toEqual({ alg: "HS256", typ: "JWT" });
    expect(createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url")).toBe(
      signature,
    );
    const claims = decode(body);
    expect(claims).toMatchObject({
      iss: "APItest",
      sub: "candidate_u1",
      nbf: now / 1000 - 10,
      exp: now / 1000 + 900,
      video: {
        room: "iv_1",
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
      },
    });
    expect(claims["video"]).not.toHaveProperty("roomAdmin");
    expect(claims["video"]).not.toHaveProperty("roomRecord");
  });

  it("durée bornée : 1 minute au moins, 2 heures au plus", async () => {
    const short = await provider.join("r", "x", 5);
    const long = await provider.join("r", "x", 24 * 3600);
    expect(decode(short?.token.split(".")[1] ?? "")["exp"]).toBe(now / 1000 + 60);
    expect(decode(long?.token.split(".")[1] ?? "")["exp"]).toBe(
      now / 1000 + LIVE_TOKEN_MAX_SECONDS,
    );
  });

  it("Speed Meeting : une salle par inscription, identités distinctes", async () => {
    const company = await provider.roomFor("m1", "reg1", "COMPANY");
    const candidate = await provider.roomFor("m1", "reg1", "CANDIDATE");
    expect(company?.id).toBe(speedMeetingRoom("reg1"));
    expect(candidate?.id).toBe(company?.id);
    expect(decode(company?.token.split(".")[1] ?? "")["sub"]).toBe("company_reg1");
    expect(decode(candidate?.token.split(".")[1] ?? "")["sub"]).toBe("candidate_reg1");
    expect(interviewRoom("inv1")).toBe("iv_inv1");
  });

  it("sans fournisseur : jamais de salle", async () => {
    const none = new NoLiveProvider();
    expect(none.available).toBe(false);
    expect(await none.join()).toBeNull();
  });
});

describe("configuration LiveKit", () => {
  const files: Record<string, string> = {
    "/s/pw": "mot-de-passe",
    "/s/lk": secret,
    "/s/court": "abc",
  };
  const read = (path: string) => {
    const value = files[path];
    if (value === undefined) throw new Error("absent");
    return value;
  };
  const base = { DATABASE_PASSWORD_FILE: "/s/pw" };
  const env = {
    LIVEKIT_URL: "wss://choofcv.livekit.cloud",
    LIVEKIT_API_KEY: "APIabc123",
    LIVEKIT_API_SECRET_FILE: "/s/lk",
  };

  it("absente : visio par lien externe ; complète : clé secrète lue depuis le fichier", () => {
    expect(loadApiConfig(base, read).live).toBeUndefined();
    expect(loadApiConfig({ ...base, ...env }, read).live).toEqual({
      url: "wss://choofcv.livekit.cloud",
      apiKey: "APIabc123",
      apiSecret: secret,
    });
  });

  it("incomplète, non chiffrée (ws://) ou clé trop courte : erreur au démarrage", () => {
    expect(() => loadApiConfig({ ...base, LIVEKIT_URL: env.LIVEKIT_URL }, read)).toThrow(
      ConfigError,
    );
    expect(() => loadApiConfig({ ...base, ...env, LIVEKIT_URL: "ws://x.test" }, read)).toThrow();
    expect(() =>
      loadApiConfig({ ...base, ...env, LIVEKIT_API_SECRET_FILE: "/s/court" }, read),
    ).toThrow(/too short/);
  });
});
