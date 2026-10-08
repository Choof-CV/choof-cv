import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { ErrorCode } from "../common/errors/problem-details.js";
import { ProblemException } from "../common/errors/problem.exception.js";
import { APP_CONFIG, type ApiConfig } from "../config/app-config.js";

export interface VerificationMessage {
  channel: "EMAIL" | "SMS";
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
  /** Échoue (503 VERIFICATION_DELIVERY_UNAVAILABLE) si aucun envoi n'est possible dans cet environnement. */
  ensureAvailable(): void;
  send(message: VerificationMessage): Promise<void>;
}

export const VERIFICATION_SENDER = Symbol("VERIFICATION_SENDER");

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
      throw new ProblemException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.VERIFICATION_DELIVERY_UNAVAILABLE,
      );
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
