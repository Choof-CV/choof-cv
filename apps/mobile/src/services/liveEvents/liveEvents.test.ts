import assert from "node:assert/strict";
import { test } from "node:test";
import { hostActions, isLiveEvent, type LiveEvent, scheduledInstant } from "./liveEvents.ts";

const event: LiveEvent = {
  id: "e1",
  kind: "EVENT",
  title: "Journée de recrutement",
  description: null,
  scheduledAt: "2026-10-20T10:00:00.000Z",
  status: "SCHEDULED",
  startedAt: null,
  endedAt: null,
  host: { companyId: "c1", name: "Atlas Digital", headline: null },
  isHost: true,
  banned: false,
};

test("isLiveEvent : forme contrôlée", () => {
  assert.equal(isLiveEvent(event), true);
  assert.equal(isLiveEvent({ ...event, status: "INCONNU" }), false);
  assert.equal(isLiveEvent({ ...event, host: null }), false);
});

test("actions du présentateur : démarrer 15 minutes avant l'heure, terminer, annuler", () => {
  const at = Date.parse(event.scheduledAt);
  assert.deepEqual(hostActions(event, at - 60 * 60 * 1000), ["cancel"]);
  assert.deepEqual(hostActions(event, at - 10 * 60 * 1000), ["start", "cancel"]);
  assert.deepEqual(hostActions({ ...event, status: "LIVE" }, at), ["end"]);
  assert.deepEqual(hostActions({ ...event, status: "ENDED" }, at), []);
  assert.deepEqual(hostActions({ ...event, isHost: false }, at), []);
});

test("scheduledInstant : date et heure réelles seulement", () => {
  assert.equal(typeof scheduledInstant("2026-10-20", "10:30"), "string");
  assert.equal(scheduledInstant("20/10/2026", "10:30"), null);
  assert.equal(scheduledInstant("2026-10-20", "10h30"), null);
  assert.equal(scheduledInstant("2026-02-30", "10:30"), null);
});
