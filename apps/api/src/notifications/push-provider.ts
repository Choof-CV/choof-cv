import { Inject, Injectable, Logger } from "@nestjs/common";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";
import type { NotificationType, PushPlatform } from "./notifications.schemas.js";

/** Appareil destinataire : plateforme et jeton natif (APNs pour iOS, FCM pour Android : D-015, à valider). */
export interface PushDevice {
  platform: PushPlatform;
  token: string;
}

/**
 * Contenu d'un push : texte générique, sans donnée personnelle (écran verrouillé) ; les données permettent à
 * l'application d'ouvrir le bon écran.
 */
export interface PushMessage {
  title: string;
  body: string;
  data: {
    notificationId: string;
    type: NotificationType;
    conversationId?: string;
    invitationId?: string;
  };
}

/** Fournisseur d'envoi (interface interne obligatoire, D-022) ; implémentation réelle : après D-015. */
export interface PushProvider {
  /** `false` : aucun envoi possible dans cet environnement (les notifications restent en file). */
  readonly available: boolean;
  send(device: PushDevice, message: PushMessage): Promise<void>;
}

export const PUSH_PROVIDER = Symbol("PUSH_PROVIDER");

/** Fin du jeton seulement, pour le journal : jamais le jeton entier. */
export const maskToken = (token: string) => `…${token.slice(-6)}`;

/**
 * « Pilote journal » (même principe que les codes de vérification, LOT 09) : en l'absence de fournisseur validé
 * (D-015 : FCM HTTP v1 + APNs, identifiants Apple et Google), le push est écrit dans le journal de l'API, sans
 * contenu personnel et avec un jeton masqué. Réservé au développement : indisponible en production.
 */
@Injectable()
export class JournalPushProvider implements PushProvider {
  private readonly logger = new Logger("PushJournal");

  constructor(@Inject(APP_CONFIG) private readonly config: ApiConfig) {}

  get available(): boolean {
    return this.config.nodeEnv !== "production";
  }

  send(device: PushDevice, message: PushMessage): Promise<void> {
    this.logger.warn(
      `[pilote journal, développement uniquement] push ${message.data.type} « ${message.title} » → ` +
        `${device.platform} ${maskToken(device.token)}`,
    );
    return Promise.resolve();
  }
}
