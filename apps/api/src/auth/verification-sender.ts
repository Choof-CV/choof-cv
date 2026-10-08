import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { createTransport } from "nodemailer";
import { reportError } from "../common/errors/error-reporter.js";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { APP_CONFIG, type ApiConfig, type SmtpConfig } from "../config/app-config.js";
import { AUTH_LIMITS } from "./auth.constants.js";

export type VerificationChannel = "EMAIL" | "SMS";

export interface VerificationMessage {
  channel: VerificationChannel;
  /** Destinataire complet (adresse ou numéro) : pour un vrai fournisseur uniquement, jamais journalisé. */
  to: string;
  /** Destinataire masqué, utilisable dans les journaux. */
  maskedTo: string;
  code: string;
  /** Usage du code (texte du message) ; inscription par défaut. */
  purpose?: "REGISTRATION" | "PASSWORD_RESET";
}

/** Envoi des codes de vérification (interface interne, D-022) ; fournisseur SMS/e-mail : O-005, O-006. */
export interface VerificationSender {
  /** Échoue (503 VERIFICATION_DELIVERY_UNAVAILABLE) si aucun envoi n'est possible sur ce canal. */
  ensureAvailable(channel: VerificationChannel): void;
  send(message: VerificationMessage): Promise<void>;
}

export const VERIFICATION_SENDER = Symbol("VERIFICATION_SENDER");

const unavailable = () =>
  new ProblemException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.VERIFICATION_DELIVERY_UNAVAILABLE);

/**
 * « Pilote journal » (roadmap LOT 09) : en l'absence de fournisseur SMS/e-mail, le code est écrit dans le
 * journal de l'API, avec le destinataire masqué. Réservé au développement : refusé en production.
 */
@Injectable()
export class JournalVerificationSender implements VerificationSender {
  private readonly logger = new Logger("VerificationJournal");

  constructor(@Inject(APP_CONFIG) private readonly config: ApiConfig) {}

  ensureAvailable(): void {
    if (this.config.nodeEnv === "production") {
      throw unavailable();
    }
  }

  send(message: VerificationMessage): Promise<void> {
    this.ensureAvailable();
    this.logger.warn(
      `[pilote journal, développement uniquement] ${
        message.purpose === "PASSWORD_RESET" ? "code de réinitialisation" : "code de vérification"
      } ${message.code} ` + `pour ${message.maskedTo} (${message.channel})`,
    );
    return Promise.resolve();
  }
}

/** Objet et texte de l'e-mail (français ; arabe : O-015). Aucun lien : le code se saisit dans l'application. */
export function verificationEmail(message: VerificationMessage): { subject: string; text: string } {
  const reset = message.purpose === "PASSWORD_RESET";
  const minutes = Math.round(AUTH_LIMITS.codeTtlSeconds / 60);
  return {
    subject: reset
      ? "Réinitialisation de votre mot de passe Choof CV"
      : "Votre code de vérification Choof CV",
    text: [
      "Bonjour,",
      "",
      reset
        ? `Votre code de réinitialisation du mot de passe Choof CV est : ${message.code}`
        : `Votre code de vérification Choof CV est : ${message.code}`,
      "",
      `Ce code expire dans ${String(minutes)} minutes. Ne le communiquez à personne.`,
      "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.",
      "",
      "L'équipe Choof CV",
    ].join("\n"),
  };
}

/** Partie de nodemailer utilisée (remplaçable dans les tests). */
export interface MailTransport {
  sendMail(mail: { from: string; to: string; subject: string; text: string }): Promise<unknown>;
}

/** Transport SMTP standard (D-058) : compatible avec tout fournisseur d'e-mail ; certificats toujours vérifiés. */
export function smtpTransport(config: SmtpConfig): MailTransport {
  return createTransport({
    host: config.host,
    port: config.port,
    secure: config.tls === "implicit",
    requireTLS: config.tls === "starttls",
    ignoreTLS: config.tls === "none",
    ...(config.auth === undefined ? {} : { auth: config.auth }),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

/**
 * Codes par e-mail via SMTP (§6.1 « vérification par code », §9.2 « courriel »). Le SMS n'est pas pris en charge
 * ici (O-005). Échec d'envoi : 503 VERIFICATION_DELIVERY_UNAVAILABLE, erreur signalée sans le destinataire ni le code.
 */
export class SmtpVerificationSender implements VerificationSender {
  private readonly logger = new Logger("VerificationEmail");

  constructor(
    private readonly config: SmtpConfig,
    private readonly transport: MailTransport = smtpTransport(config),
  ) {}

  ensureAvailable(channel: VerificationChannel): void {
    if (channel !== "EMAIL") throw unavailable();
  }

  async send(message: VerificationMessage): Promise<void> {
    this.ensureAvailable(message.channel);
    try {
      await this.transport.sendMail({
        from: this.config.from,
        to: message.to,
        ...verificationEmail(message),
      });
    } catch (error) {
      reportError(error, { source: "smtp", channel: "EMAIL" });
      throw unavailable();
    }
    this.logger.log(`code envoyé par e-mail à ${message.maskedTo}`);
  }
}

/** Un fournisseur par canal : e-mail et SMS peuvent dépendre de services différents (O-005, O-006). */
export class ChannelVerificationSender implements VerificationSender {
  constructor(
    private readonly email: VerificationSender,
    private readonly sms: VerificationSender,
  ) {}

  ensureAvailable(channel: VerificationChannel): void {
    (channel === "EMAIL" ? this.email : this.sms).ensureAvailable(channel);
  }

  send(message: VerificationMessage): Promise<void> {
    return (message.channel === "EMAIL" ? this.email : this.sms).send(message);
  }
}

/** Choix au démarrage : SMTP pour l'e-mail s'il est configuré ; sinon, et pour le SMS, le pilote journal. */
export function verificationSenderFor(config: ApiConfig): VerificationSender {
  const journal = new JournalVerificationSender(config);
  return config.smtp === undefined
    ? journal
    : new ChannelVerificationSender(new SmtpVerificationSender(config.smtp), journal);
}
