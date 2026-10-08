import { NestFactory } from "@nestjs/core";
import type { INestApplicationContext } from "@nestjs/common";
import { Logger } from "nestjs-pino";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { WorkerModule } from "../../src/worker/worker.module.js";
import { WorkerLifecycleService } from "../../src/worker/worker-lifecycle.service.js";
import { CandidateVideoService } from "../../src/candidate-profile/candidate-video.service.js";
import { SpeedMeetingReminders } from "../../src/speed-meetings/speed-meeting-reminders.js";
import { migrate } from "../../db/migrator.js";
import { LogCapture, testConfig } from "../helpers.js";
import { startPostgres, connect, connectionConfig } from "./database.js";
describe("dedicated jobs without API HTTP server (disposable PostgreSQL)", () => {
  let worker: INestApplicationContext | undefined,
    db: pg.Client | undefined,
    container: StartedPostgreSqlContainer | undefined,
    start: Date;
  const sql = () => {
    if (!db) throw Error("DB missing");
    return db;
  };
  const context = () => {
    if (!worker) throw Error("Worker missing");
    return worker;
  };
  beforeAll(async () => {
    container = await startPostgres();
    await migrate({ direction: "up", count: Infinity, database: connectionConfig(container) });
    db = await connect(container);
    const c = await sql().query<{ id: string }>(
      "INSERT INTO users(role,email,password_hash,status,verified_at) VALUES('CANDIDATE','worker@example.com','scrypt$test','ACTIVE',now()) RETURNING id",
    );
    const user = c.rows[0]?.id;
    await sql().query(
      "INSERT INTO candidate_profiles(user_id,first_name,last_name,visibility) VALUES($1,'Candidate','Worker','HIDDEN')",
      [user],
    );
    const company = await sql().query<{ id: string }>(
      "INSERT INTO companies(name) VALUES('Worker test company') RETURNING id",
    );
    const region = await sql().query<{ id: string }>(
      "INSERT INTO regions(code,label_fr,label_ar) VALUES('TEST_WORKER_REGION','Region test','منطقة اختبار') RETURNING id",
    );
    const city = await sql().query<{ id: string }>(
      "INSERT INTO cities(code,label_fr,label_ar,region_id,latitude,longitude) VALUES('TEST_WORKER_CITY','City test','مدينة اختبار',$1,0,0) RETURNING id",
      [region.rows[0]?.id],
    );
    const meeting = await sql().query<{ id: string; starts_at: Date }>(
      "INSERT INTO speed_meetings(company_id,title,city_id,mode,access,starts_at,ends_at,interview_minutes,places,status,published_at) VALUES($1,'Worker reminder',$2,'REMOTE','PUBLIC',date_trunc('day',now())+interval '1 day 12 hours',date_trunc('day',now())+interval '1 day 13 hours',10,6,'PUBLISHED',now()) RETURNING id,starts_at",
      [company.rows[0]?.id, city.rows[0]?.id],
    );
    start = meeting.rows[0]?.starts_at ?? new Date();
    await sql().query(
      "INSERT INTO speed_meeting_registrations(speed_meeting_id,candidate_user_id,status,slot_index) VALUES($1,$2,'CONFIRMED',0)",
      [meeting.rows[0]?.id, user],
    );
    const logs = new LogCapture();
    worker = await NestFactory.createApplicationContext(
      WorkerModule.register(
        testConfig({
          database: connectionConfig(container) as ReturnType<typeof testConfig>["database"],
        }),
        logs,
      ),
      { bufferLogs: true },
    );
    worker.useLogger(worker.get(Logger));
    await worker.init();
  });
  afterAll(async () => {
    await worker?.close();
    await db?.end();
    await container?.stop();
  });
  it("has no HTTP listener and owns real processor services", () => {
    expect("getHttpServer" in context()).toBe(false);
    expect(context().get(WorkerLifecycleService).running).toBe(true);
    expect(context().get(CandidateVideoService)).toBeInstanceOf(CandidateVideoService);
  });
  it("creates the event reminder once without any API process", async () => {
    const reminders = context().get(SpeedMeetingReminders);
    const now = new Date(start.getTime() - 23 * 60 * 60 * 1000);
    expect(await reminders.sendDue(now)).toEqual({ event: 1, slot: 0 });
    expect(await reminders.sendDue(now)).toEqual({ event: 0, slot: 0 });
    expect(
      (await sql().query("SELECT type,data->>'kind' AS kind FROM notifications")).rows,
    ).toEqual([{ type: "SPEED_MEETING", kind: "REMINDER_EVENT" }]);
  });
  it("creates the slot reminder once and can read the real video queue", async () => {
    const reminders = context().get(SpeedMeetingReminders);
    const now = new Date(start.getTime() - 10 * 60 * 1000);
    expect(await reminders.sendDue(now)).toEqual({ event: 0, slot: 1 });
    expect(await reminders.sendDue(now)).toEqual({ event: 0, slot: 0 });
    await context().get(CandidateVideoService).processPending(0);
    expect((await sql().query("SELECT count(*)::int AS n FROM notifications")).rows[0]?.n).toBe(2);
  });
});
