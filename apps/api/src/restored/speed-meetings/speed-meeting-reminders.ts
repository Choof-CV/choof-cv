import { redactText } from "../common/errors/redaction.js";
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { type ApiConfig, APP_CONFIG } from "../config/app-config.js";
import { SpeedMeetingsRepository } from "./speed-meetings.repository.js";
import { SpeedMeetingsService } from "./speed-meetings.service.js";

/** Rappel avant l'ouverture de l'événement (O-050, valeur provisoire). */
export const REMINDER_EVENT_BEFORE = "24 hours";
/** Rappel avant le créneau du candidat (O-050, valeur provisoire). */
export const REMINDER_SLOT_BEFORE = "15 minutes";
export const REMINDER_INTERVAL_MS = 60_000;

/**
 * Rappels automatiques (CDC §9.4 « avant l'ouverture et avant le créneau du candidat ») : notification dans
 * l'application et push en attente (envoi réel : D-015). Chaque rappel est marqué envoyé dans la même transaction :
 * jamais deux fois, même avec plusieurs instances. Hors tests : un passage par minute.
 */
@Injectable()
export class SpeedMeetingReminders implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SpeedMeetingReminders.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(SpeedMeetingsRepository) private readonly meetings: SpeedMeetingsRepository,
    @Inject(SpeedMeetingsService) private readonly meetingsService: SpeedMeetingsService,
    @Inject(APP_CONFIG) private readonly config: ApiConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.nodeEnv === "test" || this.config.backgroundJobsEnabled === false) return;
    this.timer = setInterval(() => {
      // Clôture automatique des événements échus (SM-5), puis rappels.
      void this.meetingsService
        .closeExpired()
        .then(() => this.sendDue())
        .catch((error: unknown) => {
          this.logger.error(
            `rappels Speed Meeting : ${error instanceof Error ? redactText(error.message) : "erreur"}`,
          );
        });
    }, REMINDER_INTERVAL_MS);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Un passage : rappels dus à l'instant `now` ; renvoie le nombre de rappels envoyés par type. */
  async sendDue(now: Date = new Date()): Promise<{ event: number; slot: number }> {
    return this.meetings.transaction(async (db) => {
      const events = await this.meetings.dueEventReminders(db, now, REMINDER_EVENT_BEFORE);
      const slots = await this.meetings.dueSlotReminders(db, now, REMINDER_SLOT_BEFORE);
      for (const [kind, rows] of [
        ["REMINDER_EVENT", events],
        ["REMINDER_SLOT", slots],
      ] as const) {
        const byMeeting = new Map<string, string[]>();
        for (const row of rows)
          byMeeting.set(row.meeting_id, [...(byMeeting.get(row.meeting_id) ?? []), row.user_id]);
        for (const [meetingId, users] of byMeeting) {
          await this.meetings.notify(
            db,
            meetingId,
            users.map((userId) => ({ userId, kind })),
            true,
          );
        }
      }
      return { event: events.length, slot: slots.length };
    });
  }
}
