import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import {
  APPLICATION_STATUS_TONES,
  calendarDaysFrom,
  closingSoonDays,
  publishedDaysAgo,
} from "./jobs.ts";
import { APPLICATION_STATUSES } from "./types.ts";

// Dates sans fuseau : heure locale de l'appareil, comme l'affichage.
const NOW = new Date(2026, 9, 3, 10, 0);

describe("dates affichées sur les offres", () => {
  it("compte les jours calendaires, pas les tranches de 24 h", () => {
    assert.equal(calendarDaysFrom("2026-10-03T23:59:00", NOW), 0);
    assert.equal(calendarDaysFrom("2026-10-03T00:01:00", NOW), 0);
    assert.equal(calendarDaysFrom("2026-10-04T00:30:00", NOW), 1);
    assert.equal(calendarDaysFrom("2026-10-02T23:00:00", NOW), -1);
    assert.equal(calendarDaysFrom("2026-11-03T10:00:00", NOW), 31);
    assert.equal(calendarDaysFrom("pas une date", NOW), null);
  });

  it("clôture proche : offre ouverte, de aujourd'hui à 7 jours", () => {
    const open = (closesAt: string | null) => ({ availability: "OPEN" as const, closesAt });
    assert.equal(closingSoonDays(open("2026-10-03T18:00:00"), NOW), 0);
    assert.equal(closingSoonDays(open("2026-10-06T18:00:00"), NOW), 3);
    assert.equal(closingSoonDays(open("2026-10-10T18:00:00"), NOW), 7);
    assert.equal(closingSoonDays(open("2026-10-11T18:00:00"), NOW), null);
    assert.equal(closingSoonDays(open("2026-10-02T18:00:00"), NOW), null);
    assert.equal(closingSoonDays(open(null), NOW), null);
    for (const availability of ["PAUSED", "CLOSED"] as const) {
      assert.equal(closingSoonDays({ availability, closesAt: "2026-10-05T18:00:00" }, NOW), null);
    }
  });

  it("ancienneté de publication, jamais négative", () => {
    assert.equal(publishedDaysAgo({ publishedAt: "2026-10-03T08:00:00" }, NOW), 0);
    assert.equal(publishedDaysAgo({ publishedAt: "2026-10-02T21:00:00" }, NOW), 1);
    assert.equal(publishedDaysAgo({ publishedAt: "2026-09-26T12:00:00" }, NOW), 7);
    assert.equal(publishedDaysAgo({ publishedAt: "2026-10-04T08:00:00" }, NOW), 0);
    assert.equal(publishedDaysAgo({ publishedAt: null }, NOW), null);
    assert.equal(publishedDaysAgo({ publishedAt: "invalide" }, NOW), null);
  });

  it("une couleur et un libellé FR pour chaque statut de candidature", () => {
    const keys = new Set(flattenKeys(fr));
    assert.deepEqual(
      Object.keys(APPLICATION_STATUS_TONES).sort(),
      [...APPLICATION_STATUSES].sort(),
    );
    for (const status of APPLICATION_STATUSES) {
      assert.ok(keys.has(`jobs.status.${status}`), status);
    }
    assert.equal(APPLICATION_STATUS_TONES.HIRED, "success");
    assert.equal(APPLICATION_STATUS_TONES.REJECTED, "error");
  });

  it("textes FR des dates de carte", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "jobs.card.today",
      "jobs.card.yesterday",
      "jobs.card.daysAgo",
      "jobs.card.closesToday",
      "jobs.card.closesIn",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
