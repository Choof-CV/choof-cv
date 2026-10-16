import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module.js";
import {
  createMeetingSchema,
  DEMO_ACCOUNTS,
  type Account,
  type MeetingInput,
} from "../src/speed-meetings/model.js";
import { SpeedMeetingService } from "../src/speed-meetings/service.js";
import { MeetingStore } from "../src/speed-meetings/store.js";
import { testConfig } from "./helpers.js";

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing test fixture");
  return value;
}
const recruiter = required(DEMO_ACCOUNTS[0]);
const amina = required(DEMO_ACCOUNTS[1]);
const youssef = required(DEMO_ACCOUNTS[2]);
const salma = required(DEMO_ACCOUNTS[3]);
const instant = Date.parse("2026-10-07T12:00:00Z");
const input = (overrides: Partial<MeetingInput> = {}): MeetingInput => ({
  title: "Conseiller commercial",
  company: "Entreprise test",
  description: "Vente",
  city: "Casablanca",
  mode: "remote",
  location: "",
  startsAt: new Date(instant).toISOString(),
  endsAt: new Date(instant + 30 * 60_000).toISOString(),
  durationMinutes: 5,
  capacity: 1,
  urgent: true,
  access: "public",
  skills: ["vente"],
  targetCity: "Casablanca",
  ...overrides,
});
function setup() {
  let time = instant;
  const service = new SpeedMeetingService(new MeetingStore(null), () => time);
  return {
    service,
    advance: (ms: number) => {
      time += ms;
    },
  };
}
async function ready(service: SpeedMeetingService, mode: "remote" | "in_person" = "remote") {
  const meeting = await service.create(
    recruiter,
    input({ mode, location: mode === "in_person" ? "Bureau 1" : "" }),
  );
  await service.register(amina, meeting.id);
  await service.status(recruiter, meeting.id, "open");
  const present = await service.checkIn(amina, meeting.id);
  const registration = required(present.registrations[0]);
  await service.call(recruiter, meeting.id, registration.id);
  return { id: meeting.id, registrationId: registration.id };
}

describe("Speed Meeting business rules", () => {
  it("requires recruiter rights and refuses past events", async () => {
    const { service } = setup();
    expect(() => service.create(amina, input())).toThrow("FORBIDDEN");
    expect(() =>
      service.create(recruiter, input({ startsAt: new Date(instant - 120_000).toISOString() })),
    ).toThrow("CONFLICT");
  });
  it("validates slot capacity and a required in-person address", () => {
    expect(createMeetingSchema.safeParse(input({ capacity: 10 })).success).toBe(false);
    expect(createMeetingSchema.safeParse(input({ mode: "in_person" })).success).toBe(false);
    expect(createMeetingSchema.safeParse(input()).success).toBe(true);
  });
  it("targets urgent notices only to eligible candidates with consent", async () => {
    const { service } = setup();
    const meeting = await service.create(recruiter, input({ skills: [], targetCity: "" }));
    expect(await service.notices(amina)).toEqual([
      expect.objectContaining({ meetingId: meeting.id, kind: "urgent" }),
    ]);
    expect(await service.notices(youssef)).toHaveLength(1);
    expect(await service.notices(salma)).toHaveLength(0);
  });
  it("never advertises an invitation-only meeting to non-invitees", async () => {
    const { service } = setup();
    const meeting = await service.create(recruiter, input({ access: "invitation" }));
    expect(await service.list(amina)).toHaveLength(0);
    expect(await service.notices(amina)).toHaveLength(0);
    await expect(service.register(amina, meeting.id)).rejects.toThrow("FORBIDDEN");
    await service.invite(recruiter, meeting.id, [amina.id]);
    expect(await service.list(amina)).toHaveLength(1);
    expect(await service.notices(amina)).toHaveLength(1);
    await service.register(amina, meeting.id);
  });
  it("does not allow invitation or registration to bypass criteria", async () => {
    const { service } = setup();
    const meeting = await service.create(recruiter, input());
    await expect(service.register(salma, meeting.id)).rejects.toThrow("FORBIDDEN");
    await expect(service.invite(recruiter, meeting.id, [salma.id])).rejects.toThrow("CONFLICT");
  });
  it("serializes simultaneous registrations and promotes FIFO after withdrawal", async () => {
    const { service } = setup();
    const meeting = await service.create(recruiter, input());
    await Promise.all([service.register(amina, meeting.id), service.register(youssef, meeting.id)]);
    let roster = required((await service.list(recruiter))[0]).registrations;
    expect(roster.map((item) => item.status)).toEqual(["confirmed", "waitlisted"]);
    await service.withdraw(amina, meeting.id);
    roster = required((await service.list(recruiter))[0]).registrations;
    expect(roster[1]).toMatchObject({ status: "confirmed", slot: 0 });
    expect((await service.notices(youssef)).some((notice) => notice.kind === "promoted")).toBe(
      true,
    );
  });
  it("blocks duplicate registration but allows registration after withdrawal", async () => {
    const { service } = setup();
    const meeting = await service.create(recruiter, input());
    await service.register(amina, meeting.id);
    await expect(service.register(amina, meeting.id)).rejects.toThrow("CONFLICT");
    await service.withdraw(amina, meeting.id);
    const next = await service.register(amina, meeting.id);
    expect(next.registrations).toHaveLength(1);
    expect(required(next.registrations[0]).status).toBe("confirmed");
  });
  it("protects recruiter actions and other candidate records", async () => {
    const { service } = setup();
    const meeting = await service.create(recruiter, input());
    await service.register(amina, meeting.id);
    await expect(service.status(amina, meeting.id, "open")).rejects.toThrow("FORBIDDEN");
    expect(required((await service.list(youssef))[0]).registrations).toHaveLength(0);
    const other: Account = { ...recruiter, id: "other" };
    await expect(service.status(other, meeting.id, "open")).rejects.toThrow("FORBIDDEN");
  });
  it("opens within 15 minutes but cannot call before the scheduled start", async () => {
    const { service } = setup();
    const meeting = await service.create(
      recruiter,
      input({ startsAt: new Date(instant + 10 * 60_000).toISOString() }),
    );
    await service.register(amina, meeting.id);
    await service.status(recruiter, meeting.id, "open");
    const present = await service.checkIn(amina, meeting.id);
    await expect(
      service.call(recruiter, meeting.id, required(present.registrations[0]).id),
    ).rejects.toThrow("CONFLICT");
  });
  it("requires presence, enforces one active interview and prevents withdrawal during it", async () => {
    const { service } = setup();
    const { id, registrationId } = await ready(service);
    await expect(service.call(recruiter, id, registrationId)).rejects.toThrow("CONFLICT");
    await expect(service.withdraw(amina, id)).rejects.toThrow("CONFLICT");
    await expect(service.status(recruiter, id, "closed")).rejects.toThrow("CONFLICT");
  });
  it("records shared decisions while keeping recruiter notes private", async () => {
    const { service } = setup();
    const { id, registrationId } = await ready(service);
    await expect(service.finish(amina, id, registrationId, "hired", "private")).rejects.toThrow(
      "FORBIDDEN",
    );
    await service.finish(recruiter, id, registrationId, "shortlisted", "Private recruiter note");
    expect(required(required((await service.list(recruiter))[0]).registrations[0]).note).toBe(
      "Private recruiter note",
    );
    expect(required((await service.list(amina))[0]).registrations[0]).toMatchObject({
      status: "completed",
      decision: "shortlisted",
      note: "",
    });
    expect((await service.notices(amina)).some((notice) => notice.kind === "decision")).toBe(true);
  });
  it("refuses room access to other candidates and removes access on completion", async () => {
    const { service } = setup();
    const { id, registrationId } = await ready(service);
    await expect(service.readSignals(youssef, id, registrationId, 0)).rejects.toThrow("FORBIDDEN");
    await service.sendSignal(recruiter, id, registrationId, "offer", {
      type: "offer",
      sdp: "test",
    });
    expect((await service.readSignals(amina, id, registrationId, 0)).signals).toHaveLength(1);
    expect((await service.readSignals(recruiter, id, registrationId, 0)).signals).toHaveLength(0);
    await service.finish(recruiter, id, registrationId, "review", "");
    await expect(service.readSignals(amina, id, registrationId, 0)).rejects.toThrow("FORBIDDEN");
  });
  it("enforces signal roles and cursor-based delivery", async () => {
    const { service } = setup();
    const { id, registrationId } = await ready(service);
    await expect(service.sendSignal(amina, id, registrationId, "offer", {})).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(service.sendSignal(recruiter, id, registrationId, "answer", {})).rejects.toThrow(
      "FORBIDDEN",
    );
    await service.sendSignal(recruiter, id, registrationId, "offer", {});
    await service.sendSignal(amina, id, registrationId, "renegotiate", null);
    expect(await service.readSignals(amina, id, registrationId, 1)).toEqual({
      cursor: 2,
      signals: [],
    });
  });
  it("does not create a video room for an in-person event", async () => {
    const { service } = setup();
    const { id, registrationId } = await ready(service, "in_person");
    await expect(service.readSignals(amina, id, registrationId, 0)).rejects.toThrow("FORBIDDEN");
  });
  it("expires room access at the configured interview duration while allowing a decision", async () => {
    const { service, advance } = setup();
    const { id, registrationId } = await ready(service);
    advance(5 * 60_000);
    await expect(service.readSignals(amina, id, registrationId, 0)).rejects.toThrow("FORBIDDEN");
    await service.finish(recruiter, id, registrationId, "review", "Time reached");
    expect(required((await service.list(amina))[0]).registrations[0]?.decision).toBe("review");
  });
  it("marks absences only after the slot starts and never for a present candidate", async () => {
    const { service, advance } = setup();
    const meeting = await service.create(
      recruiter,
      input({ startsAt: new Date(instant + 60000).toISOString() }),
    );
    const registration = required((await service.register(amina, meeting.id)).registrations[0]);
    await service.status(recruiter, meeting.id, "open");
    await expect(service.absent(recruiter, meeting.id, registration.id)).rejects.toThrow(
      "CONFLICT",
    );
    advance(60000);
    await service.absent(recruiter, meeting.id, registration.id);
    expect(required((await service.list(recruiter))[0]).counts.absent).toBe(1);
  });
  it("deduplicates reminders and protects notification ownership", async () => {
    const { service } = setup();
    const meeting = await service.create(
      recruiter,
      input({ startsAt: new Date(instant + 120000).toISOString() }),
    );
    await service.register(amina, meeting.id);
    await service.list(amina);
    await service.notices(amina);
    const notices = await service.notices(amina);
    expect(notices.filter((item) => item.kind === "reminder")).toHaveLength(1);
    await expect(service.readNotice(youssef, required(notices[0]).id)).rejects.toThrow("NOT_FOUND");
    expect((await service.readNotice(amina, required(notices[0]).id)).read).toBe(true);
  });
  it("notifies cancellation and blocks new registrations", async () => {
    const { service } = setup();
    const meeting = await service.create(recruiter, input());
    await service.register(amina, meeting.id);
    await service.status(recruiter, meeting.id, "cancelled");
    await expect(service.register(youssef, meeting.id)).rejects.toThrow("CONFLICT");
    expect((await service.notices(amina)).some((notice) => notice.kind === "cancelled")).toBe(true);
  });
  it("expires and revokes opaque demo sessions; production activation is forbidden", () => {
    const { service, advance } = setup();
    const { token } = service.login(amina.id);
    expect(service.authenticate(`Bearer ${token}`).id).toBe(amina.id);
    service.logout(`Bearer ${token}`);
    expect(() => service.authenticate(`Bearer ${token}`)).toThrow("UNAUTHORIZED");
    const next = service.login(amina.id);
    advance(8 * 60 * 60_000);
    expect(() => service.authenticate(`Bearer ${next.token}`)).toThrow("UNAUTHORIZED");
    expect(() =>
      AppModule.register(testConfig({ nodeEnv: "production" }), {
        speedMeetingDemo: { dataFile: null },
      }),
    ).toThrow("forbidden in production");
  });
});

describe("Speed Meeting durable store", () => {
  it("survives a new service instance and preserves audit history", async () => {
    const directory = await mkdtemp(join(tmpdir(), "choofcv-meeting-"));
    const file = join(directory, "state.json");
    const service = new SpeedMeetingService(new MeetingStore(file), () => instant);
    const meeting = await service.create(recruiter, input());
    await service.register(amina, meeting.id);
    const restarted = new SpeedMeetingService(new MeetingStore(file), () => instant);
    expect(required((await restarted.list(recruiter))[0]).registrations).toHaveLength(1);
    expect(JSON.parse(await readFile(file, "utf8")).audit).toHaveLength(2);
  });
  it("rolls back a failed mutation and does not overwrite a corrupt file", async () => {
    const store = new MeetingStore(null);
    await expect(
      store.transaction((state) => {
        state.audit.push({
          at: new Date(instant).toISOString(),
          actor: "test",
          action: "test",
          meetingId: "test",
        });
        throw new Error("failed");
      }),
    ).rejects.toThrow("failed");
    expect(await store.transaction((state) => state.audit)).toHaveLength(0);
    const directory = await mkdtemp(join(tmpdir(), "choofcv-meeting-"));
    const file = join(directory, "state.json");
    await writeFile(file, "broken");
    await expect(new MeetingStore(file).transaction((state) => state)).rejects.toThrow();
    expect(await readFile(file, "utf8")).toBe("broken");
  });
});
