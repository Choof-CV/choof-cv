import { afterEach, describe, expect, it } from "vitest";
import {
  type ErrorReport,
  type ErrorReporter,
  setErrorReporter,
} from "../src/common/errors/error-reporter.js";
import { ProblemException } from "../src/common/errors/problem.exception.js";
import {
  ConfigError,
  loadApiConfig,
  type ApiConfig,
  type SmtpConfig,
} from "../src/config/app-config.js";
import {
  ChannelVerificationSender,
  JournalVerificationSender,
  type MailTransport,
  SmtpVerificationSender,
  type VerificationMessage,
  verificationEmail,
  verificationSenderFor,
} from "../src/auth/verification-sender.js";
import { testConfig } from "./helpers.js";

// Adresses et codes de TEST uniquement (domaine réservé example.com).
const SMTP: SmtpConfig = {
  host: "smtp.example.com",
  port: 587,
  tls: "starttls",
  from: "Choof CV <no-reply@example.com>",
};
const EMAIL: VerificationMessage = {
  channel: "EMAIL",
  to: "alice@example.com",
  maskedTo: "a***@example.com",
  code: "482913",
};

class FakeTransport implements MailTransport {
  readonly sent: Parameters<MailTransport["sendMail"]>[0][] = [];
  failWith: Error | null = null;
  sendMail(mail: Parameters<MailTransport["sendMail"]>[0]): Promise<unknown> {
    if (this.failWith !== null) return Promise.reject(this.failWith);
    this.sent.push(mail);
    return Promise.resolve({ messageId: "test" });
  }
}

const status = (error: unknown) =>
  error instanceof ProblemException ? [error.getStatus(), error.code] : error;

let previous: ErrorReporter | undefined;
afterEach(() => {
  if (previous !== undefined) setErrorReporter(previous);
  previous = undefined;
});

describe("e-mail du code de vérification", () => {
  it("inscription : code, durée de validité, aucun lien", () => {
    const { subject, text } = verificationEmail(EMAIL);
    expect(subject).toBe("Votre code de vérification Choof CV");
    expect(text).toContain("Votre code de vérification Choof CV est : 482913");
    expect(text).toContain("expire dans 10 minutes");
    expect(text).not.toMatch(/https?:\/\//);
  });

  it("réinitialisation du mot de passe : objet et texte dédiés", () => {
    const { subject, text } = verificationEmail({ ...EMAIL, purpose: "PASSWORD_RESET" });
    expect(subject).toBe("Réinitialisation de votre mot de passe Choof CV");
    expect(text).toContain("code de réinitialisation du mot de passe Choof CV est : 482913");
  });
});

describe("envoi SMTP", () => {
  it("envoie au destinataire depuis l'expéditeur configuré", async () => {
    const transport = new FakeTransport();
    await new SmtpVerificationSender(SMTP, transport).send(EMAIL);
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]).toMatchObject({
      from: "Choof CV <no-reply@example.com>",
      to: "alice@example.com",
      subject: "Votre code de vérification Choof CV",
    });
  });

  it("échec du serveur : 503, erreur signalée sans destinataire ni code", async () => {
    const reports: ErrorReport[] = [];
    previous = setErrorReporter({ report: (report) => reports.push(report) });
    const transport = new FakeTransport();
    transport.failWith = new Error("550 mailbox unavailable: alice@example.com (code 482913)");
    const sender = new SmtpVerificationSender(SMTP, transport);
    const error = await sender.send(EMAIL).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(status(error)).toEqual([503, "VERIFICATION_DELIVERY_UNAVAILABLE"]);
    expect(reports).toHaveLength(1);
    expect(reports[0]?.context).toEqual({ source: "smtp", channel: "EMAIL" });
    expect(JSON.stringify(reports)).not.toContain("alice@example.com");
    expect(JSON.stringify(reports)).not.toContain("482913");
  });

  it("le SMS n'est pas envoyé par e-mail : 503 (fournisseur SMS : O-005)", () => {
    const sender = new SmtpVerificationSender(SMTP, new FakeTransport());
    expect(status(catchError(() => sender.ensureAvailable("SMS")))).toEqual([
      503,
      "VERIFICATION_DELIVERY_UNAVAILABLE",
    ]);
    expect(() => sender.ensureAvailable("EMAIL")).not.toThrow();
  });
});

describe("choix du fournisseur par canal", () => {
  const production: ApiConfig = { ...testConfig(), nodeEnv: "production" };

  it("sans SMTP : pilote journal (développement), envoi refusé en production", () => {
    expect(verificationSenderFor(testConfig({ nodeEnv: "development" }))).toBeInstanceOf(
      JournalVerificationSender,
    );
    expect(
      status(catchError(() => verificationSenderFor(production).ensureAvailable("EMAIL"))),
    ).toEqual([503, "VERIFICATION_DELIVERY_UNAVAILABLE"]);
  });

  it("avec SMTP en production : e-mail disponible, SMS toujours refusé", () => {
    const sender = verificationSenderFor({ ...production, smtp: SMTP });
    expect(sender).toBeInstanceOf(ChannelVerificationSender);
    expect(() => sender.ensureAvailable("EMAIL")).not.toThrow();
    expect(status(catchError(() => sender.ensureAvailable("SMS")))).toEqual([
      503,
      "VERIFICATION_DELIVERY_UNAVAILABLE",
    ]);
  });

  it("chaque message part par le fournisseur de son canal", async () => {
    const email = new FakeTransport();
    const sms: VerificationMessage[] = [];
    const sender = new ChannelVerificationSender(new SmtpVerificationSender(SMTP, email), {
      ensureAvailable: () => undefined,
      send: (message) => {
        sms.push(message);
        return Promise.resolve();
      },
    });
    await sender.send(EMAIL);
    await sender.send({ ...EMAIL, channel: "SMS", to: "+212600000000" });
    expect(email.sent.map((mail) => mail.to)).toEqual(["alice@example.com"]);
    expect(sms.map((message) => message.to)).toEqual(["+212600000000"]);
  });
});

describe("configuration SMTP", () => {
  const base = { DATABASE_PASSWORD_FILE: "/pw" };
  const secrets = (path: string) => (path === "/smtp" ? "mot-de-passe-smtp-test\n" : "pw\n");

  it("absente sans SMTP_HOST", () => {
    expect(loadApiConfig(base, secrets).smtp).toBeUndefined();
  });

  it("STARTTLS sur 587 par défaut, TLS implicite sur 465, mot de passe lu depuis un fichier", () => {
    const smtp = { ...base, SMTP_HOST: "smtp.example.com", SMTP_FROM: "no-reply@example.com" };
    expect(loadApiConfig(smtp, secrets).smtp).toEqual({
      host: "smtp.example.com",
      port: 587,
      tls: "starttls",
      from: "no-reply@example.com",
    });
    expect(
      loadApiConfig(
        { ...smtp, SMTP_TLS: "implicit", SMTP_USER: "api", SMTP_PASSWORD_FILE: "/smtp" },
        secrets,
      ).smtp,
    ).toMatchObject({
      port: 465,
      tls: "implicit",
      auth: { user: "api", pass: "mot-de-passe-smtp-test" },
    });
  });

  it("refuse une configuration incomplète ou non chiffrée en production", () => {
    const smtp = { ...base, SMTP_HOST: "smtp.example.com" };
    expect(() => loadApiConfig(smtp, secrets)).toThrow(/SMTP_FROM/);
    const from = { ...smtp, SMTP_FROM: "no-reply@example.com" };
    expect(() => loadApiConfig({ ...from, SMTP_USER: "api" }, secrets)).toThrow(
      /SMTP_USER and SMTP_PASSWORD_FILE/,
    );
    expect(() =>
      loadApiConfig({ ...from, SMTP_TLS: "none", NODE_ENV: "production" }, secrets),
    ).toThrow(ConfigError);
    expect(loadApiConfig({ ...from, SMTP_TLS: "none" }, secrets).smtp?.tls).toBe("none");
  });
});

function catchError(run: () => void): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}
