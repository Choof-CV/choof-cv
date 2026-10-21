import { redactText } from "../common/errors/redaction.js";
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { reportError } from "../common/errors/error-reporter.js";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";
import { type PendingPush, NotificationsRepository } from "./notifications.repository.js";
import { PushTokenRejected } from "./native-push.js";
import { PUSH_PROVIDER, type PushMessage, type PushProvider } from "./push-provider.js";

/** Délai entre deux passages de la file (hors tests, où l'envoi est déclenché explicitement). */
export const PUSH_DISPATCH_INTERVAL_MS = 5000;
/** Essais avant abandon d'une notification (statut FAILED). */
export const PUSH_MAX_ATTEMPTS = 3;
const BATCH = 50;

/** Texte générique (français ; arabe : repli O-015), sans donnée personnelle visible sur l'écran verrouillé. */
export function pushMessageFor(notification: PendingPush): PushMessage | null {
  const data = {
    notificationId: notification.id,
    type: notification.type,
    ...(notification.conversation_id === null
      ? {}
      : { conversationId: notification.conversation_id }),
    ...(notification.invitation_id === null ? {} : { invitationId: notification.invitation_id }),
    ...(notification.speed_meeting_id === null
      ? {}
      : { speedMeetingId: notification.speed_meeting_id }),
  };
  switch (notification.type) {
    case "MESSAGE":
      return {
        title: "Nouveau message",
        body: "Vous avez reçu un nouveau message sur Choof CV.",
        data,
      };
    case "INVITATION":
      return notification.data.kind === "INTERVIEW"
        ? {
            title: "Invitation à un entretien",
            body: "Une entreprise vous invite à un entretien.",
            data,
          }
        : null;
    case "ANNOUNCEMENT":
      // Communication de l'administration : son titre et son texte (jamais de donnée personnelle).
      return notification.data.title === undefined || notification.data.body === undefined
        ? null
        : { title: notification.data.title, body: notification.data.body.slice(0, 180), data };
    case "TALENT_DIGEST":
      // Nombre seulement : aucun nom de candidat sur l'écran verrouillé.
      return notification.data.count === undefined || notification.data.count < 1
        ? null
        : {
            title: "Nouveaux talents pour vous",
            body:
              notification.data.count === 1
                ? "1 nouveau profil correspond à votre entreprise sur Choof CV."
                : `${String(notification.data.count)} nouveaux profils correspondent à votre entreprise sur Choof CV.`,
            data,
          };
    case "SPEED_MEETING":
      return SPEED_MEETING_PUSH[notification.data.kind ?? ""] === undefined
        ? null
        : { ...(SPEED_MEETING_PUSH[notification.data.kind ?? ""] as PushText), data };
    default:
      return null;
  }
}

type PushText = { title: string; body: string };
/** Push du Speed Meeting (§9.4 « notification push immédiate », « rappels automatiques ») ; décision : in-app. */
const SPEED_MEETING_PUSH: Readonly<Record<string, PushText>> = {
  ALERT: {
    title: "Recrutement urgent",
    body: "Un Speed Meeting correspond à votre profil. Confirmez votre place en un clic.",
  },
  INVITATION: {
    title: "Invitation à un Speed Meeting",
    body: "Une entreprise vous invite à un Speed Meeting.",
  },
  PROMOTED: {
    title: "Place confirmée",
    body: "Une place s'est libérée : votre créneau est réservé.",
  },
  CANCELLED: {
    title: "Speed Meeting annulé",
    body: "Un Speed Meeting auquel vous étiez inscrit est annulé.",
  },
  REMINDER_EVENT: { title: "Rappel Speed Meeting", body: "Votre Speed Meeting commence bientôt." },
  REMINDER_SLOT: {
    title: "Votre créneau approche",
    body: "Votre entretien commence dans quelques minutes.",
  },
  CALLED: { title: "C'est votre tour", body: "L'entreprise vous attend pour votre entretien." },
};

/**
 * File d'envoi push (§9.2 : nouveau message, invitation à entretien). Les notifications concernées sont créées
 * « en attente » par la base ; ce service les envoie aux appareils des sessions actives, par lots verrouillés
 * (plusieurs instances ne traitent jamais la même). Sans appareil : rien à envoyer (NONE). Échec : nouvel essai,
 * puis FAILED après `PUSH_MAX_ATTEMPTS`. Fournisseur indisponible (production sans D-015) : la file attend.
 */
@Injectable()
export class PushDispatcher implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PushDispatcher.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    @Inject(NotificationsRepository) private readonly repository: NotificationsRepository,
    @Inject(PUSH_PROVIDER) private readonly provider: PushProvider,
    @Inject(APP_CONFIG) private readonly config: ApiConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.nodeEnv === "test" || this.config.backgroundJobsEnabled === false) return;
    this.timer = setInterval(() => {
      void this.dispatchPending().catch((error: unknown) => {
        reportError(error, { source: "worker:push" });
      });
    }, PUSH_DISPATCH_INTERVAL_MS);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Un passage de la file ; renvoie le nombre de notifications par issue. */
  async dispatchPending(): Promise<{
    sent: number;
    none: number;
    failed: number;
    retried: number;
  }> {
    const result = { sent: 0, none: 0, failed: 0, retried: 0 };
    if (!this.provider.available || this.running) return result;
    this.running = true;
    try {
      await this.repository.transaction(async (db) => {
        for (const notification of await this.repository.lockPending(db, BATCH)) {
          // Push refusé par l'utilisateur pour cette catégorie (§5) : visible dans l'application seulement.
          const message = notification.push_allowed ? pushMessageFor(notification) : null;
          const devices =
            message === null ? [] : await this.repository.activeDevices(db, notification.user_id);
          if (message === null || devices.length === 0) {
            await this.repository.setPushStatus(db, notification.id, "NONE", false);
            result.none += 1;
            continue;
          }
          let failures = 0;
          let delivered = 0;
          for (const device of devices) {
            try {
              await this.provider.send(device, message);
              delivered += 1;
            } catch (error) {
              if (error instanceof PushTokenRejected) {
                // Jeton refusé définitivement (application désinstallée) : appareil oublié, pas d'échec compté.
                await this.repository.removeDevice(notification.user_id, device.token);
                continue;
              }
              failures += 1;
              this.logger.warn(
                `push non envoyé (${error instanceof Error ? redactText(error.name) : "erreur"})`,
              );
            }
          }
          if (failures === 0 && delivered === 0) {
            // Tous les jetons refusés : plus aucun appareil à joindre.
            await this.repository.setPushStatus(db, notification.id, "NONE", true);
            result.none += 1;
          } else if (failures === 0) {
            await this.repository.setPushStatus(db, notification.id, "SENT", true);
            result.sent += 1;
          } else if (notification.push_attempts + 1 >= PUSH_MAX_ATTEMPTS) {
            await this.repository.setPushStatus(db, notification.id, "FAILED", true);
            result.failed += 1;
          } else {
            await this.repository.setPushStatus(db, notification.id, "PENDING", true);
            result.retried += 1;
          }
        }
      });
    } finally {
      this.running = false;
    }
    return result;
  }
}
