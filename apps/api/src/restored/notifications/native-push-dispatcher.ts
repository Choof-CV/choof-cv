import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type pg from "pg";
import { createHash } from "node:crypto";
import { IdentityService } from "../../identity/service.js";
import { APP_CONFIG, type ApiConfig } from "../config/app-config.js";
import { DATABASE_POOL } from "../database/database.module.js";
import type { PendingPush } from "./notifications.repository.js";
import {
  NATIVE_PUSH_PROVIDER,
  NativePushError,
  type NativeMessage,
  type NativePushProvider,
} from "./native-push-provider.js";

type Pending = PendingPush & {
  language: string | null;
  active: boolean;
  push_allowed: boolean;
  version: string;
};
export function nativePushMessage(n: Pending): NativeMessage | null {
  const ar = n.language === "ar";
  const messages: Record<string, [string, string]> = {
    MESSAGE: ["Nouveau message", "Vous avez reçu un message sur Choof CV."],
    INVITATION: ["Invitation à un entretien", "Vous avez reçu une invitation sur Choof CV."],
    ALERT: ["Recrutement urgent", "Un Speed Meeting correspond à votre profil."],
    SPEED_INVITATION: [
      "Invitation à un Speed Meeting",
      "Confirmez votre participation sur Choof CV.",
    ],
    PROMOTED: ["Place confirmée", "Votre créneau de Speed Meeting est réservé."],
    CANCELLED: ["Speed Meeting annulé", "Consultez votre événement sur Choof CV."],
    REMINDER_EVENT: ["Rappel Speed Meeting", "Votre Speed Meeting commence bientôt."],
    REMINDER_SLOT: ["Votre créneau approche", "Votre entretien commence bientôt."],
    CALLED: ["C'est votre tour", "L'entreprise vous attend pour votre entretien."],
  };
  const key =
    n.type === "SPEED_MEETING"
      ? n.data.kind === "INVITATION"
        ? "SPEED_INVITATION"
        : (n.data.kind ?? "")
      : n.type;
  if (n.type === "INVITATION" && n.data.kind !== "INTERVIEW") return null;
  const text = messages[key];
  if (!text) return null;
  return {
    title: ar ? "إشعار جديد من شوف سي في" : text[0],
    body: ar ? "لديك تحديث جديد، افتح التطبيق للاطلاع على التفاصيل." : text[1],
    data: {
      notificationId: n.id,
      recipientId: n.user_id,
      type: n.type,
      ...(n.conversation_id ? { conversationId: n.conversation_id } : {}),
      ...(n.invitation_id ? { invitationId: n.invitation_id } : {}),
      ...(n.speed_meeting_id ? { speedMeetingId: n.speed_meeting_id } : {}),
    },
  };
}

/** Notification row locks serialize replicas; per-device acknowledgements survive partial retries. */
@Injectable()
export class NativePushDispatcher implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private readonly logger = new Logger(NativePushDispatcher.name);
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(DATABASE_POOL) private readonly business: pg.Pool,
    @Inject(APP_CONFIG) private readonly config: ApiConfig,
    @Inject(NATIVE_PUSH_PROVIDER) private readonly provider: NativePushProvider,
  ) {}
  onApplicationBootstrap() {
    if (
      this.config.nodeEnv === "test" ||
      this.config.backgroundJobsEnabled === false ||
      !this.provider.available
    )
      return;
    this.timer = setInterval(() => {
      void this.dispatchPending().catch(() => this.logger.error("Native push queue unavailable"));
    }, 5000);
    this.timer.unref();
  }
  onApplicationShutdown() {
    clearInterval(this.timer);
  }
  async dispatchPending() {
    const outcome = { accepted: 0, skipped: 0, retried: 0, failed: 0 };
    if (!this.provider.available || this.running) return outcome;
    this.running = true;
    let client: pg.PoolClient | undefined;
    try {
      const schema = await this.identity.db.schemaName();
      client = await this.business.connect();
      await client.query("BEGIN");
      const rows = (
        await client.query<Pending>(`SELECT n.id,n.notified_at::text AS version,n.user_id,n.type,n.data,n.conversation_id,n.invitation_id,n.speed_meeting_id,n.push_attempts,u.preferred_language AS language,
        (u.status='ACTIVE' AND u.deletion_requested_at IS NULL) AS active,
        (CASE n.type WHEN 'MESSAGE' THEN u.push_messages WHEN 'INVITATION' THEN u.push_invitations
          WHEN 'SPEED_MEETING' THEN u.push_speed_meetings ELSE false END
          AND (n.type<>'SPEED_MEETING' OR n.data->>'kind'<>'ALERT' OR EXISTS(SELECT 1 FROM candidate_profiles p WHERE p.user_id=u.id AND p.urgent_alerts_consent))
          AND NOT EXISTS(SELECT 1 FROM speed_meetings m JOIN blocks b ON b.company_id=m.company_id WHERE m.id=n.speed_meeting_id AND b.candidate_user_id=u.id)
          AND NOT EXISTS(SELECT 1 FROM conversations c JOIN blocks b ON b.company_id=c.company_id AND b.candidate_user_id=c.candidate_user_id WHERE c.id=n.conversation_id)
          AND NOT EXISTS(SELECT 1 FROM invitations i JOIN blocks b ON b.company_id=i.company_id AND b.candidate_user_id=i.candidate_user_id WHERE i.id=n.invitation_id)) AS push_allowed
        FROM notifications n JOIN users u ON u.id=n.user_id
        LEFT JOIN ${schema}.mobile_push_retries r ON r.notification_id=n.id AND r.notification_at=n.notified_at
        WHERE n.push_status='PENDING' AND (r.next_attempt_at IS NULL OR r.next_attempt_at<=now())
        ORDER BY n.notified_at,n.id LIMIT 10 FOR UPDATE OF n SKIP LOCKED`)
      ).rows;
      for (const row of rows) {
        const message = row.active && row.push_allowed ? nativePushMessage(row) : null;
        const devices = message
          ? (
              await this.identity.db.pool.query<{
                token: string;
                platform: "IOS" | "ANDROID";
                updated_at: Date;
              }>(
                `SELECT d.token,d.platform,d.updated_at FROM mobile_devices d JOIN auth_sessions s ON s.token_hash=d.session_hash
           JOIN users u ON u.id=d.user_id WHERE d.user_id=$1 AND s.user_id=d.user_id AND s.expires_at>now() AND u.status='active' AND u.verified_at IS NOT NULL`,
                [row.user_id],
              )
            ).rows
          : [];
        if (!message || devices.length === 0) {
          await client.query("UPDATE notifications SET push_status='NONE' WHERE id=$1", [row.id]);
          outcome.skipped++;
          continue;
        }
        let failures = 0,
          deferred = false,
          permanent = false,
          delivered = 0;
        for (const device of devices) {
          const deviceHash = createHash("sha256")
            .update(`${device.platform}:${device.token}`)
            .digest("hex");
          if (
            (
              await this.identity.db.pool.query(
                "SELECT 1 FROM mobile_push_deliveries WHERE notification_id=$1 AND notification_at=$2 AND device_hash=$3",
                [row.id, row.version, deviceHash],
              )
            ).rowCount
          ) {
            delivered++;
            continue;
          }
          if (!this.provider.supports(device.platform)) {
            deferred = true;
            continue;
          }
          try {
            await this.provider.send(device, message);
            await this.identity.db.pool.query(
              "INSERT INTO mobile_push_deliveries(notification_id,notification_at,device_hash)VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
              [row.id, row.version, deviceHash],
            );
            delivered++;
          } catch (error) {
            if (error instanceof NativePushError && error.invalidDevice) {
              if (
                error.invalidSince === undefined ||
                device.updated_at.getTime() <= error.invalidSince
              )
                await this.identity.db.pool.query(
                  "DELETE FROM mobile_devices WHERE user_id=$1 AND token=$2 AND updated_at=$3",
                  [row.user_id, device.token, device.updated_at],
                );
              else deferred = true;
            } else {
              failures++;
              if (error instanceof NativePushError && !error.retryable) permanent = true;
            }
          }
        }
        if (failures || deferred) {
          const attempts = row.push_attempts + (failures ? 1 : 0);
          const failed = permanent || attempts >= 5;
          await client.query(
            "UPDATE notifications SET push_status=$2,push_attempts=$3 WHERE id=$1",
            [row.id, failed ? "FAILED" : "PENDING", attempts],
          );
          if (failed) outcome.failed++;
          else {
            await this.identity.db.pool.query(
              "INSERT INTO mobile_push_retries(notification_id,notification_at,next_attempt_at)VALUES($1,$2,now()+$3::int*interval '1 second') ON CONFLICT(notification_id) DO UPDATE SET notification_at=excluded.notification_at,next_attempt_at=excluded.next_attempt_at",
              [row.id, row.version, Math.min(3600, 30 * 2 ** attempts)],
            );
            outcome.retried++;
          }
        } else {
          await client.query(
            "UPDATE notifications SET push_status=$2,push_attempts=push_attempts+1 WHERE id=$1",
            [row.id, delivered ? "SENT" : "NONE"],
          );
          if (delivered) outcome.accepted++;
          else outcome.skipped++;
          await this.identity.db.pool.query(
            "DELETE FROM mobile_push_retries WHERE notification_id=$1",
            [row.id],
          );
        }
      }
      await client.query("COMMIT");
      return outcome;
    } catch (error) {
      if (client) await client.query("ROLLBACK");
      throw error;
    } finally {
      client?.release();
      this.running = false;
    }
  }
}
