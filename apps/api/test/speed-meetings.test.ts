import { describe, expect, it } from "vitest";
import type { PendingPush } from "../src/notifications/notifications.repository.js";
import { pushMessageFor } from "../src/notifications/push-dispatcher.js";
import { NoLiveProvider } from "../src/speed-meetings/live-provider.js";
import {
  REMINDER_EVENT_BEFORE,
  REMINDER_SLOT_BEFORE,
} from "../src/speed-meetings/speed-meeting-reminders.js";
import {
  decodeRegistrationCursor,
  encodeRegistrationCursor,
  registrationsQuerySchema,
  removalInputSchema,
  candidateListQuerySchema,
  invitationsInputSchema,
  speedMeetingInputSchema,
} from "../src/speed-meetings/speed-meetings.schemas.js";

// Speed Meeting (Lot 9, CDC §9.4) : règles d'entrée, push, visio intégrée.

const CITY = "6f1c1b0e-8a7b-4c39-9f0e-2c1d3b4a5e6f";
const base = {
  title: "Recrutement express",
  cityId: CITY,
  mode: "REMOTE",
  visioUrl: "https://visio.example.com/salle",
  access: "REGISTRATION",
  date: "2027-01-15",
  startTime: "10:00",
  endTime: "11:00",
  interviewMinutes: 10,
  places: 6,
};
const issues = (input: Record<string, unknown>) => {
  const result = speedMeetingInputSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`);
};

describe("Speed Meeting : création", () => {
  it("valeurs par défaut : non urgent, aucun critère, portée illimitée", () => {
    const parsed = speedMeetingInputSchema.parse(base);
    expect(parsed).toMatchObject({
      urgent: false,
      description: null,
      jobOfferId: null,
      address: null,
      alertReach: null,
      criteria: {
        occupationId: null,
        regionId: null,
        minExperienceYears: null,
        skillIds: [],
        availableByEvent: false,
      },
    });
  });

  it("une place par créneau (aucun surbooking) ; fin après le début ; visio à distance seulement", () => {
    expect(issues(base)).toEqual([]);
    expect(issues({ ...base, places: 7 })).toEqual(["places:exceeds_slots"]);
    expect(issues({ ...base, endTime: "10:00" })).toEqual(["endTime:before_start"]);
    expect(issues({ ...base, mode: "IN_PERSON" })).toEqual(["visioUrl:remote_only"]);
    expect(issues({ ...base, mode: "IN_PERSON", visioUrl: null, address: "Siège" })).toEqual([]);
    expect(issues({ ...base, startTime: "25:00" })).toContain("startTime:invalid_time");
    expect(issues({ ...base, date: "2027-02-30" })).toEqual(["date:invalid_date"]);
    expect(issues({ ...base, interviewMinutes: 4 })).toHaveLength(1);
    expect(issues({ ...base, access: "SECRET" })).toHaveLength(1);
    expect(issues({ ...base, companyId: CITY })).toHaveLength(1);
    expect(issues({ ...base, criteria: { skillIds: [CITY, CITY] } })).toEqual([
      "criteria.skillIds:duplicates",
    ]);
  });

  it("invitations : 1 à 50 CV vidéo, sans doublon ; fil : paramètres stricts", () => {
    expect(invitationsInputSchema.safeParse({ videoCvIds: [CITY] }).success).toBe(true);
    expect(invitationsInputSchema.safeParse({ videoCvIds: [] }).success).toBe(false);
    expect(invitationsInputSchema.safeParse({ videoCvIds: [CITY, CITY] }).success).toBe(false);
    expect(candidateListQuerySchema.parse({ mine: "true" }).mine).toBe(true);
    expect(candidateListQuerySchema.safeParse({ candidateId: CITY }).success).toBe(false);
  });
});

describe("Speed Meeting : notifications push et visio", () => {
  const pending = (kind: string): PendingPush => ({
    id: "n1",
    user_id: "u1",
    type: "SPEED_MEETING",
    data: { kind },
    conversation_id: null,
    invitation_id: null,
    speed_meeting_id: "m1",
    push_attempts: 0,
    push_allowed: true,
  });

  it("alerte urgente, invitation, place obtenue, annulation, rappels, appel : push ; décision : dans l'application", () => {
    for (const kind of [
      "ALERT",
      "INVITATION",
      "PROMOTED",
      "CANCELLED",
      "REMINDER_EVENT",
      "REMINDER_SLOT",
      "CALLED",
    ]) {
      const message = pushMessageFor(pending(kind));
      expect(message?.data).toEqual({
        notificationId: "n1",
        type: "SPEED_MEETING",
        speedMeetingId: "m1",
      });
      // Aucune donnée personnelle ni nom d'entreprise sur l'écran verrouillé.
      expect(message?.body).not.toMatch(/u1|m1/);
    }
    expect(pushMessageFor(pending("DECISION"))).toBeNull();
    expect(pushMessageFor(pending("INCONNU"))).toBeNull();
  });

  it("visio intégrée : aucun fournisseur tant que D-013 / O-004 sont ouverts ; rappels : 24 h et 15 min", async () => {
    const live = new NoLiveProvider();
    expect([live.available, live.name]).toEqual([false, null]);
    expect(await live.roomFor()).toBeNull();
    expect([REMINDER_EVENT_BEFORE, REMINDER_SLOT_BEFORE]).toEqual(["24 hours", "15 minutes"]);
  });
});

describe("Speed Meeting : consolidation (audit du 05/10/2026)", () => {
  it("SM-9 : curseur des inscriptions (rang, clé exacte, identifiant) ; illisible refusé", () => {
    const cursor = { rank: 1, key: "1791100000.123456", id: CITY };
    expect(decodeRegistrationCursor(encodeRegistrationCursor(cursor))).toEqual(cursor);
    expect(decodeRegistrationCursor("!!")).toBeNull();
    expect(
      decodeRegistrationCursor(
        Buffer.from(JSON.stringify({ r: 9, k: "1", id: CITY })).toString("base64url"),
      ),
    ).toBeNull();
    expect(
      decodeRegistrationCursor(
        Buffer.from(JSON.stringify({ r: 0, k: "1; DROP", id: CITY })).toString("base64url"),
      ),
    ).toBeNull();
    expect(registrationsQuerySchema.parse({}).limit).toBe(20);
    expect(registrationsQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
    expect(registrationsQuerySchema.safeParse({ status: "LOST" }).success).toBe(false);
  });

  it("SM-10 : retrait avec motif obligatoire, sans champ inconnu", () => {
    expect(removalInputSchema.safeParse({ reason: "Annonce trompeuse." }).success).toBe(true);
    expect(removalInputSchema.safeParse({ reason: "  " }).success).toBe(false);
    expect(removalInputSchema.safeParse({}).success).toBe(false);
    expect(removalInputSchema.safeParse({ reason: "x", moderatorId: CITY }).success).toBe(false);
  });
});
