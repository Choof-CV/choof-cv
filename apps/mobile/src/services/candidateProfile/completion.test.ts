import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import {
  COMPLETION_ITEMS,
  formatProfileDate,
  OPTIONAL_COMPLETION_ITEMS,
  profileCompletion,
} from "./completion.ts";
import type { CandidateProfile } from "./types.ts";

const PROFILE: CandidateProfile = {
  firstName: "Alice",
  lastName: "Test",
  headline: "Titre test",
  city: {
    id: "c1",
    code: "TEST_CITY",
    labelFr: "Ville test",
    labelAr: "مدينة تجريبية",
    regionId: "r1",
  },
  mobilityRegions: [],
  availability: "IMMEDIATE",
  availableFrom: null,
  workTypes: ["FULL_TIME"],
  visibility: "ON_APPLICATION_ONLY",
  createdAt: "2026-09-28T00:00:00.000Z",
  updatedAt: "2026-09-28T00:00:00.000Z",
};

const ALL_COUNTS = { experiences: 1, educations: 2, skills: 3, languages: 1 };

describe("indicateur de complétion du profil", () => {
  it("sans profil enregistré : rien de complété, rien listé", () => {
    assert.deepEqual(
      profileCompletion({ profile: null, videoPublished: true, counts: ALL_COUNTS }),
      {
        value: 0,
        missing: [],
      },
    );
  });

  it("profil complet : 100 %", () => {
    const result = profileCompletion({
      profile: PROFILE,
      videoPublished: true,
      photo: true,
      cv: true,
      counts: ALL_COUNTS,
    });
    assert.equal(result.value, 1);
    assert.deepEqual(result.missing, []);
  });

  it("liste les éléments manquants dans l'ordre d'affichage", () => {
    const result = profileCompletion({
      profile: { ...PROFILE, headline: "   ", city: null, workTypes: [] },
      videoPublished: false,
      photo: false,
      cv: true,
      counts: { experiences: 0, educations: 1, skills: 0, languages: 1 },
    });
    assert.deepEqual(result.missing, [
      "headline",
      "city",
      "workTypes",
      "video",
      "photo",
      "experiences",
      "skills",
    ]);
    assert.equal(result.value, 4 / 11);
  });

  it("n'invente rien : un élément pas encore chargé n'entre pas dans le calcul", () => {
    const result = profileCompletion({ profile: PROFILE, counts: { skills: 0 } });
    // Connus : intitulé, ville, disponibilité, types de contrat (remplis) et compétences (vide).
    assert.equal(result.value, 4 / 5);
    assert.deepEqual(result.missing, ["skills"]);
  });

  it("photo et CV PDF signalés comme facultatifs (CDC §6.2)", () => {
    assert.deepEqual([...OPTIONAL_COMPLETION_ITEMS].sort(), ["cv", "photo"]);
    for (const item of OPTIONAL_COMPLETION_ITEMS) assert.ok(COMPLETION_ITEMS.includes(item));
  });

  it("un libellé FR par élément", () => {
    const keys = new Set(flattenKeys(fr));
    for (const item of COMPLETION_ITEMS) {
      assert.ok(keys.has(`profile.completion.items.${item}`), item);
    }
  });
});

describe("formatProfileDate", () => {
  it("AAAA-MM-JJ devient JJ/MM/AAAA, sans décalage de fuseau", () => {
    assert.equal(formatProfileDate("2030-01-15"), "15/01/2030");
    assert.equal(formatProfileDate("2026-12-31"), "31/12/2026");
  });

  it("garde le texte d'origine si le format est inattendu", () => {
    assert.equal(formatProfileDate("15/01/2030"), "15/01/2030");
    assert.equal(formatProfileDate(""), "");
  });
});
