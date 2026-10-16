import { Database } from "../database/database.js";
import { accountSchema, freshState, stateSchema, type MeetingState } from "./model.js";
import type { MeetingRepository } from "./store.js";

/** PostgreSQL is the source of truth. An advisory transaction lock protects capacity across processes. */
export class PostgresMeetingStore implements MeetingRepository {
  constructor(private readonly db: Database) {}
  transaction<T>(operation: (state: MeetingState) => T): Promise<T> {
    return this.db.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(731012)");
      await client.query(
        "SELECT id FROM users WHERE verified_at IS NOT NULL AND status='active' FOR SHARE",
      );
      await client.query("SELECT owner_id FROM companies FOR SHARE");
      const state: MeetingState = freshState();
      state.accounts = [];
      const accounts = await client.query(
        `SELECT u.id,u.name,u.role,p.city,p.skills,p.urgent_consent,c.city AS company_city,c.name AS company_name,c.verification_status FROM users u LEFT JOIN candidate_profiles p ON p.user_id=u.id LEFT JOIN companies c ON c.owner_id=u.id WHERE u.verified_at IS NOT NULL AND u.status='active'`,
      );
      state.accounts = accounts.rows.map((row) =>
        accountSchema.parse({
          id: row.id,
          name: row.name,
          role: row.role,
          city: row.city ?? row.company_city ?? "",
          skills: row.skills ?? [],
          urgentConsent: row.urgent_consent ?? false,
          companyVerified: row.verification_status === "verified",
          companyName: row.company_name ?? "",
        }),
      );
      const events = await client.query<{ data: unknown }>(
        "SELECT data FROM live_events ORDER BY starts_at,id",
      );
      const registrations = await client.query<{ event_id: string; data: unknown }>(
        "SELECT event_id,data FROM live_registrations ORDER BY data->>'registeredAt',id",
      );
      state.meetings = events.rows.map((row) => {
        const event = row.data as MeetingState["meetings"][number];
        return {
          ...event,
          registrations: registrations.rows
            .filter((item) => item.event_id === event.id)
            .map((item) => item.data as MeetingState["meetings"][number]["registrations"][number]),
        };
      });
      state.notices = (
        await client.query<{ data: unknown }>(
          "SELECT data FROM live_notifications ORDER BY data->>'createdAt',id",
        )
      ).rows.map((row) => row.data as MeetingState["notices"][number]);
      state.audit = (
        await client.query<{ at: Date; actor_id: string; action: string; event_id: string }>(
          "SELECT at,actor_id,action,event_id FROM live_audit ORDER BY id",
        )
      ).rows.map((row) => ({
        at: row.at.toISOString(),
        actor: row.actor_id,
        action: row.action,
        meetingId: row.event_id,
      }));
      const parsed = stateSchema.parse(state);
      const before = structuredClone(parsed);
      const value = operation(parsed);
      for (const meeting of parsed.meetings) {
        const old = before.meetings.find((item) => item.id === meeting.id);
        if (JSON.stringify(old) === JSON.stringify(meeting)) continue;
        const { registrations: roster, ...data } = meeting;
        await client.query(
          "INSERT INTO live_events(id,owner_id,starts_at,ends_at,capacity,status,data) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET status=excluded.status,data=excluded.data",
          [
            meeting.id,
            meeting.ownerId,
            meeting.startsAt,
            meeting.endsAt,
            meeting.capacity,
            meeting.status,
            JSON.stringify(data),
          ],
        );
        if (!old)
          for (let slot = 0; slot < meeting.capacity; slot++) {
            const starts = Date.parse(meeting.startsAt) + slot * meeting.durationMinutes * 60_000;
            await client.query(
              "INSERT INTO live_slots(event_id,slot_index,starts_at,ends_at) VALUES($1,$2,$3,$4)",
              [
                meeting.id,
                slot,
                new Date(starts),
                new Date(starts + meeting.durationMinutes * 60_000),
              ],
            );
          }
        // Release withdrawn rows before assigning their slot to the waitlist head.
        for (const item of [
          ...roster.filter((item) => item.status === "withdrawn"),
          ...roster.filter((item) => item.status !== "withdrawn"),
        ]) {
          if (
            JSON.stringify(
              old?.registrations.find((registration) => registration.id === item.id),
            ) === JSON.stringify(item)
          )
            continue;
          await client.query(
            "INSERT INTO live_registrations(id,event_id,candidate_id,slot_index,status,data) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET slot_index=excluded.slot_index,status=excluded.status,data=excluded.data",
            [item.id, meeting.id, item.candidateId, item.slot, item.status, JSON.stringify(item)],
          );
        }
      }
      for (const notice of parsed.notices)
        if (
          JSON.stringify(before.notices.find((item) => item.id === notice.id)) !==
          JSON.stringify(notice)
        ) {
          await client.query(
            "INSERT INTO live_notifications(id,account_id,event_id,notice_key,data) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
            [notice.id, notice.accountId, notice.meetingId, notice.key, JSON.stringify(notice)],
          );
        }
      for (const audit of parsed.audit.slice(before.audit.length))
        await client.query(
          "INSERT INTO live_audit(event_id,actor_id,action,at) VALUES($1,$2,$3,$4)",
          [audit.meetingId, audit.actor, audit.action, audit.at],
        );
      return structuredClone(value);
    });
  }
}
