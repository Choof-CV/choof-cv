import { afterEach, describe, expect, it } from "vitest";
import {
  ChannelVerificationSender,
  TwilioSmsVerificationSender,
  type VerificationMessage,
  verificationSenderFor,
  verificationSms,
} from "../src/auth/verification-sender.js";
import {
  type ErrorReport,
  type ErrorReporter,
  setErrorReporter,
} from "../src/common/errors/error-reporter.js";
import { ProblemException } from "../src/common/errors/problem.exception.js";
import { type ApiConfig, loadApiConfig, type TwilioConfig } from "../src/config/app-config.js";
import { testConfig } from "./helpers.js";

// Identifiants et numéros de TEST uniquement (aucun compte réel).
const TWILIO: TwilioConfig = {
  accountSid: `AC${"0".repeat(32)}`,
  authToken: "jeton-de-test",
  from: "+15005550006",
};
const SMS: VerificationMessage = {
  channel: "SMS",
  to: "+212600000001",
  maskedTo: "+212******01",
  code: "482913",
};
// Alphabet SMS standard (GSM 03.38, caractères de base) : un seul message de 160 caractères au plus.
const GSM_BASIC =
  /^[A-Za-z0-9 @£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà\n]*$/;

interface Call {
  url: string;
  init: RequestInit | undefined;
}
const twilio = (status: number, body: unknown = { sid: "SM1" }) => {
  const calls: Call[] = [];
  const request: typeof fetch = (url, init) => {
    calls.push({ url: String(url), init });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { calls, request };
};
const status = (error: unknown) =>
  error instanceof ProblemException ? [error.getStatus(), error.code] : error;

let previous: ErrorReporter | undefined;
afterEach(() => {
  if (previous !== undefined) setErrorReporter(previous);
  previous = undefined;
});

describe("texte du SMS", () => {
  it("code et durée, un seul SMS standard, sans lien", () => {
    for (const purpose of ["REGISTRATION", "PASSWORD_RESET"] as const) {
      const text = verificationSms({ ...SMS, purpose });
      expect(text).toContain("482913");
      expect(text).toContain("10 minutes");
      expect(text.length).toBeLessThanOrEqual(160);
      expect(text).toMatch(GSM_BASIC);
      expect(text).not.toMatch(/https?:\/\//);
    }
  });
});

describe("envoi par Twilio", () => {
  it("API REST officielle : compte, authentification Basic, destinataire, expéditeur, texte", async () => {
    const { calls, request } = twilio(201);
    await new TwilioSmsVerificationSender(TWILIO, request).send(SMS);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      `https://api.twilio.com/2010-04-01/Accounts/${TWILIO.accountSid}/Messages.json`,
    );
    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get("Authorization")).toBe(
      `Basic ${Buffer.from(`${TWILIO.accountSid}:jeton-de-test`).toString("base64")}`,
    );
    const form = new URLSearchParams(String(calls[0]?.init?.body));
    expect(form.get("To")).toBe("+212600000001");
    expect(form.get("From")).toBe("+15005550006");
    expect(form.get("Body")).toBe(verificationSms(SMS));
  });

  it("service de messagerie à la place d'un numéro", async () => {
    const { calls, request } = twilio(201);
    const messagingServiceSid = `MG${"1".repeat(32)}`;
    await new TwilioSmsVerificationSender(
      { ...TWILIO, from: undefined, messagingServiceSid },
      request,
    ).send(SMS);
    const form = new URLSearchParams(String(calls[0]?.init?.body));
    expect(form.get("MessagingServiceSid")).toBe(messagingServiceSid);
    expect(form.has("From")).toBe(false);
  });

  it("refus de Twilio : 503, code d'erreur Twilio signalé, jamais le numéro, le code ni le jeton", async () => {
    const reports: ErrorReport[] = [];
    previous = setErrorReporter({ report: (report) => reports.push(report) });
    const { request } = twilio(400, {
      code: 21608,
      message: "The number +212600000001 is unverified",
    });
    const error = await new TwilioSmsVerificationSender(TWILIO, request).send(SMS).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(status(error)).toEqual([503, "VERIFICATION_DELIVERY_UNAVAILABLE"]);
    expect(reports[0]?.context).toMatchObject({ source: "sms", status: 400, providerCode: 21608 });
    const text = JSON.stringify(reports);
    for (const secret of ["+212600000001", "482913", "jeton-de-test"])
      expect(text).not.toContain(secret);
  });

  it("réseau indisponible : 503", async () => {
    previous = setErrorReporter({ report: () => undefined });
    const sender = new TwilioSmsVerificationSender(TWILIO, () =>
      Promise.reject(new Error("ECONNREFUSED")),
    );
    expect(status(await sender.send(SMS).catch((reason: unknown) => reason))).toEqual([
      503,
      "VERIFICATION_DELIVERY_UNAVAILABLE",
    ]);
  });
});

describe("choix du fournisseur par canal", () => {
  const production: ApiConfig = { ...testConfig(), nodeEnv: "production" };

  it("Twilio configuré en production : SMS disponible ; e-mail sans SMTP toujours refusé", () => {
    const sender = verificationSenderFor({ ...production, twilio: TWILIO });
    expect(sender).toBeInstanceOf(ChannelVerificationSender);
    expect(() => sender.ensureAvailable("SMS")).not.toThrow();
    expect(() => sender.ensureAvailable("EMAIL")).toThrow(ProblemException);
  });
});

describe("configuration Twilio", () => {
  const base = { DATABASE_PASSWORD_FILE: "/pw" };
  const secrets = (path: string) => (path === "/twilio" ? "jeton-lu-du-fichier\n" : "pw\n");
  const sid = `AC${"a".repeat(32)}`;

  it("absente sans TWILIO_ACCOUNT_SID ; jeton lu depuis un fichier", () => {
    expect(loadApiConfig(base, secrets).twilio).toBeUndefined();
    expect(
      loadApiConfig(
        {
          ...base,
          TWILIO_ACCOUNT_SID: sid,
          TWILIO_AUTH_TOKEN_FILE: "/twilio",
          TWILIO_FROM: "+15005550006",
        },
        secrets,
      ).twilio,
    ).toEqual({ accountSid: sid, authToken: "jeton-lu-du-fichier", from: "+15005550006" });
  });

  it("refuse un compte sans jeton, sans expéditeur, ou avec deux expéditeurs", () => {
    const twilioBase = { ...base, TWILIO_ACCOUNT_SID: sid };
    expect(() => loadApiConfig(twilioBase, secrets)).toThrow(/TWILIO_AUTH_TOKEN_FILE/);
    const withToken = { ...twilioBase, TWILIO_AUTH_TOKEN_FILE: "/twilio" };
    expect(() => loadApiConfig(withToken, secrets)).toThrow(/exactly one/);
    expect(() =>
      loadApiConfig(
        {
          ...withToken,
          TWILIO_FROM: "+15005550006",
          TWILIO_MESSAGING_SERVICE_SID: `MG${"1".repeat(32)}`,
        },
        secrets,
      ),
    ).toThrow(/exactly one/);
    expect(() => loadApiConfig({ ...base, TWILIO_ACCOUNT_SID: "pas-un-sid" }, secrets)).toThrow(
      /TWILIO_ACCOUNT_SID/,
    );
  });
});
