import { describe, expect, it } from "vitest";
import {
  CDC_WEIGHTS,
  type CandidateFeatures,
  computeMatch,
  CRITERIA,
  distanceKm,
  locationComponent,
  MATCHING_ENGINE_VERSION,
  type OfferFeatures,
  type Place,
  validWeights,
} from "../src/matching/matching.engine.js";
import { decodeMatchCursor, encodeMatchCursor } from "../src/matching/matching.schemas.js";

// Règles du score (CDC §8, Lot 8) : calcul exact, données manquantes, déterminisme, raisons, pondérations.

const CASABLANCA: Place = {
  cityId: "casa",
  regionId: "r-casa",
  latitude: 33.5731,
  longitude: -7.5898,
};
const MOHAMMEDIA: Place = {
  cityId: "moha",
  regionId: "r-casa",
  latitude: 33.6866,
  longitude: -7.383,
};
const RABAT: Place = {
  cityId: "rabat",
  regionId: "r-rabat",
  latitude: 34.0209,
  longitude: -6.8416,
};
const MARRAKECH: Place = {
  cityId: "mkch",
  regionId: "r-mkch",
  latitude: 31.6295,
  longitude: -7.9811,
};

const ref = (id: string) => ({ id, labelFr: `fr-${id}`, labelAr: `ar-${id}` });

it("secteur déclaré contribue au composant métier/secteur de 20 points avec explication", () => {
  const score = (sectorId: string | null) =>
    computeMatch({ ...PERFECT, sectorId }, { ...OFFER, sectorId: "sector" }, CDC_WEIGHTS);
  const matched = score("sector");
  const unmatched = score("different");
  expect(matched.components.find((part) => part.criterion === "occupation")).toMatchObject({
    weight: 20,
    points: 20,
    code: "OCCUPATION_SECTOR",
    details: { sector: { ratio: 1 }, occupation: { ratio: 1 } },
  });
  expect(unmatched.components.find((part) => part.criterion === "occupation")).toMatchObject({
    points: 10,
    details: { sector: { ratio: 0 } },
  });
  expect(matched.score - unmatched.score).toBe(10);
  expect(score(null).components.find((part) => part.criterion === "occupation")?.points).toBe(10);
  expect(
    computeMatch(
      { ...PERFECT, sectorId: "sector" },
      { ...OFFER, occupation: null, sectorId: "sector" },
      CDC_WEIGHTS,
    ).components.find((part) => part.criterion === "occupation")?.points,
  ).toBe(20);
});

/** Offre qui précise les 6 critères. */
const OFFER: OfferFeatures = {
  skills: [
    { ...ref("s-a"), required: true },
    { ...ref("s-b"), required: false },
  ],
  occupation: { id: "o-dev", parentId: "f-it" },
  city: CASABLANCA,
  remotePossible: false,
  minExperienceYears: 2,
  startDate: "2026-11-01",
  languages: [{ ...ref("l-fr"), minLevel: "FLUENT", required: true }],
  educationLevel: { ...ref("e-bac3"), rank: 3 },
};

/** Candidat qui satisfait tout. */
const PERFECT: CandidateFeatures = {
  skillIds: ["s-a", "s-b"],
  occupation: { id: "o-dev", parentId: "f-it" },
  city: CASABLANCA,
  mobilityRegionIds: [],
  experienceMonths: 36,
  availability: { kind: "IMMEDIATE" },
  languages: [{ id: "l-fr", level: "NATIVE" }],
  educationRank: 4,
};

/** Profil vide (rien renseigné). */
const EMPTY: CandidateFeatures = {
  skillIds: [],
  occupation: null,
  city: null,
  mobilityRegionIds: [],
  experienceMonths: 0,
  availability: null,
  languages: [],
  educationRank: null,
};

/** Offre qui ne précise rien (ni ville, ni télétravail). */
const SILENT: OfferFeatures = {
  skills: [],
  occupation: null,
  city: null,
  remotePossible: false,
  minExperienceYears: null,
  startDate: null,
  languages: [],
  educationLevel: null,
};

const byCriterion = (result: ReturnType<typeof computeMatch>) =>
  Object.fromEntries(result.components.map((item) => [item.criterion, item]));

describe("matching : pondérations du CDC §8", () => {
  it("30 / 20 / 15 / 15 / 10 / 10, somme 100, dans l'ordre du CDC", () => {
    expect(CRITERIA).toEqual([
      "skills",
      "occupation",
      "location",
      "experience",
      "availability",
      "languagesEducation",
    ]);
    expect(CDC_WEIGHTS).toEqual({
      skills: 30,
      occupation: 20,
      location: 15,
      experience: 15,
      availability: 10,
      languagesEducation: 10,
    });
    expect(validWeights(CDC_WEIGHTS)).toBe(true);
  });

  it("pondérations invalides refusées : somme différente de 100, négatives, non entières", () => {
    expect(validWeights({ ...CDC_WEIGHTS, skills: 31 })).toBe(false);
    expect(validWeights({ ...CDC_WEIGHTS, skills: 40, occupation: -10 })).toBe(false);
    expect(validWeights({ ...CDC_WEIGHTS, skills: 29.5, occupation: 20.5 })).toBe(false);
    expect(() => computeMatch(PERFECT, OFFER, { ...CDC_WEIGHTS, skills: 0 })).toThrow();
  });
});

describe("matching : calcul exact des 6 composantes et du score", () => {
  it("cas 100 % : chaque critère satisfait", () => {
    const result = computeMatch(PERFECT, OFFER, CDC_WEIGHTS);
    expect(result.score).toBe(100);
    for (const item of result.components) {
      expect(item).toMatchObject({ ratio: 1, status: "MATCH" });
      expect(item.points).toBe(item.weight);
    }
    expect(byCriterion(result)["skills"]?.code).toBe("SKILLS_ALL");
    expect(byCriterion(result)["location"]?.code).toBe("SAME_CITY");
    expect(byCriterion(result)["experience"]?.details).toEqual({ years: 3, required: 2 });
  });

  it("cas 0 % : profil renseigné mais aucun critère satisfait", () => {
    const result = computeMatch(
      {
        skillIds: ["s-other"],
        occupation: { id: "o-cook", parentId: "f-food" },
        city: MARRAKECH,
        mobilityRegionIds: [],
        experienceMonths: 0,
        availability: { kind: "FROM_DATE", date: "2027-06-01" },
        languages: [{ id: "l-fr", level: "BASIC" }],
        educationRank: 1,
      },
      { ...OFFER, minExperienceYears: 3 },
      CDC_WEIGHTS,
    );
    expect(result.score).toBe(0);
    expect(result.components.map((item) => [item.criterion, item.code, item.points])).toEqual([
      ["skills", "SKILLS_NONE", 0],
      ["occupation", "OCCUPATION_DIFFERENT", 0],
      ["location", "FAR", 0],
      ["experience", "EXPERIENCE_NONE", 0],
      ["availability", "AVAILABLE_LATE", 0],
      ["languagesEducation", "LANGUAGES_EDUCATION_UNMET", 0],
    ]);
    expect(result.reasons.filter((reason) => reason.kind === "STRENGTH")).toEqual([]);
  });

  it("profil vide face à une offre complète : 0, chaque critère « profil incomplet » (aucune erreur)", () => {
    const result = computeMatch(EMPTY, OFFER, CDC_WEIGHTS);
    expect(result.score).toBe(0);
    const statuses = result.components.map((item) => item.status);
    expect(statuses.filter((status) => status === "PROFILE_INCOMPLETE")).toHaveLength(5);
    // Expérience : 0 an déclaré face à 2 ans demandés (pas une donnée manquante).
    expect(byCriterion(result)["experience"]?.code).toBe("EXPERIENCE_NONE");
  });

  it("offre qui ne précise rien : moitié des points partout → 50, aucune raison", () => {
    for (const candidate of [PERFECT, EMPTY]) {
      const result = computeMatch(candidate, SILENT, CDC_WEIGHTS);
      expect(result.score).toBe(50);
      expect(result.components.every((item) => item.status === "NOT_SPECIFIED")).toBe(true);
      expect(result.components.map((item) => item.points)).toEqual([15, 10, 7.5, 7.5, 5, 5]);
      expect(result.reasons).toEqual([]);
    }
  });

  it("données partielles : parts et points exacts de chaque composante, total arrondi", () => {
    const offer: OfferFeatures = {
      ...OFFER,
      skills: [
        { ...ref("s-a"), required: true },
        { ...ref("s-b"), required: true },
        { ...ref("s-c"), required: false },
      ],
      minExperienceYears: 4,
      languages: [
        { ...ref("l-fr"), minLevel: "FLUENT", required: true },
        { ...ref("l-en"), minLevel: null, required: false },
      ],
    };
    const candidate: CandidateFeatures = {
      skillIds: ["s-a", "s-c"],
      occupation: { id: "o-data", parentId: "f-it" },
      city: MOHAMMEDIA,
      mobilityRegionIds: [],
      experienceMonths: 29,
      availability: { kind: "FROM_DATE", date: "2026-11-16" },
      languages: [{ id: "l-fr", level: "FLUENT" }],
      educationRank: 2,
    };
    const result = computeMatch(candidate, offer, CDC_WEIGHTS);
    const parts = byCriterion(result);
    // Compétences : obligatoires ×2 : (2 + 1) / (2 + 2 + 1) = 0,6 → 18 points sur 30.
    expect(parts["skills"]).toMatchObject({ ratio: 0.6, points: 18, status: "PARTIAL" });
    expect(parts["skills"]?.details).toMatchObject({
      matched: 2,
      total: 3,
      requiredMatched: 1,
      requiredTotal: 2,
      missingRequired: [ref("s-b")],
    });
    // Métier : même famille → 0,5 → 10 points sur 20.
    expect(parts["occupation"]).toMatchObject({
      ratio: 0.5,
      points: 10,
      code: "OCCUPATION_SAME_FAMILY",
    });
    // Localisation : ville à moins de 30 km → 0,8 → 12 points sur 15.
    expect(parts["location"]).toMatchObject({ ratio: 0.8, points: 12, code: "NEARBY" });
    // Expérience : 2 ans (29 mois) sur 4 demandés → 0,5 → 7,5 points sur 15.
    expect(parts["experience"]).toMatchObject({ ratio: 0.5, points: 7.5 });
    // Disponibilité : 15 jours après la prise de poste (≤ 30) → 0,5 → 5 points sur 10.
    expect(parts["availability"]).toMatchObject({ ratio: 0.5, points: 5, code: "AVAILABLE_SOON" });
    // Langues 2/3 (français obligatoire ×2 atteint, anglais manquant), formation 0 → 1/3 → 3,33 points sur 10.
    expect(parts["languagesEducation"]).toMatchObject({ ratio: 0.3333, points: 3.33 });
    // 18 + 10 + 12 + 7,5 + 5 + 3,33 = 55,83 → 56.
    expect(result.score).toBe(56);
  });

  it("pondérations administrées : le même profil change de score selon les poids", () => {
    const candidate = { ...PERFECT, skillIds: ["s-a"] };
    // Compétences 2/3 → 30 × 2/3 = 20 avec les poids du CDC → 90 au total.
    expect(computeMatch(candidate, OFFER, CDC_WEIGHTS).score).toBe(90);
    const skillsOnly = {
      skills: 100,
      occupation: 0,
      location: 0,
      experience: 0,
      availability: 0,
      languagesEducation: 0,
    };
    const result = computeMatch(candidate, OFFER, skillsOnly);
    expect(result.score).toBe(67);
    expect(result.components.map((item) => item.weight)).toEqual([100, 0, 0, 0, 0, 0]);
    // Un critère de poids nul n'est jamais un point fort.
    expect(result.reasons.map((reason) => reason.criterion)).toEqual(["skills", "skills"]);
  });
});

describe("matching : règles de chaque critère", () => {
  it("compétences : obligatoires comptées double", () => {
    const optionalOnly = computeMatch({ ...PERFECT, skillIds: ["s-b"] }, OFFER, CDC_WEIGHTS);
    expect(byCriterion(optionalOnly)["skills"]).toMatchObject({ ratio: 0.3333, points: 10 });
  });

  it("métier : famille demandée par l'offre → correspondance ; métier d'une autre famille → 0", () => {
    const family = { ...OFFER, occupation: { id: "f-it", parentId: null } };
    expect(byCriterion(computeMatch(PERFECT, family, CDC_WEIGHTS))["occupation"]?.code).toBe(
      "OCCUPATION_SAME",
    );
    const declaredFamily = { ...PERFECT, occupation: { id: "f-it", parentId: null } };
    expect(byCriterion(computeMatch(declaredFamily, OFFER, CDC_WEIGHTS))["occupation"]?.ratio).toBe(
      0.5,
    );
  });

  it("localisation : télétravail, mobilité, région, distance ; meilleure situation retenue", () => {
    expect(distanceKm(CASABLANCA, CASABLANCA)).toBe(0);
    expect(distanceKm(CASABLANCA, MOHAMMEDIA)).toBeLessThanOrEqual(30);
    const rabat = distanceKm(CASABLANCA, RABAT);
    expect(rabat).toBeGreaterThan(30);
    expect(rabat).toBeLessThanOrEqual(100);
    const at = (candidate: Partial<CandidateFeatures>, offer: Partial<OfferFeatures> = {}) =>
      locationComponent({ ...EMPTY, ...candidate }, { ...OFFER, ...offer });
    expect(at({}, { remotePossible: true })).toMatchObject({ ratio: 1, code: "REMOTE_POSSIBLE" });
    expect(at({}, { city: null })).toMatchObject({ ratio: 0.5, status: "NOT_SPECIFIED" });
    expect(at({})).toMatchObject({ ratio: 0, status: "PROFILE_INCOMPLETE" });
    expect(at({ mobilityRegionIds: ["r-casa"] })).toMatchObject({
      ratio: 0.7,
      code: "MOBILITY_REGION",
    });
    expect(at({ city: RABAT })).toMatchObject({ ratio: 0.4, code: "COMMUTE_DISTANCE" });
    expect(at({ city: RABAT, mobilityRegionIds: ["r-casa"] })).toMatchObject({
      ratio: 0.7,
      code: "MOBILITY_REGION",
    });
    expect(at({ city: { ...MARRAKECH, regionId: "r-casa" } })).toMatchObject({
      ratio: 0.5,
      code: "SAME_REGION",
    });
    expect(at({ city: MARRAKECH })).toMatchObject({ ratio: 0, code: "FAR" });
  });

  it("expérience : 0 an demandé = débutant accepté ; au-delà du minimum, plafonnée à 1", () => {
    const beginner = computeMatch(EMPTY, { ...SILENT, minExperienceYears: 0 }, CDC_WEIGHTS);
    expect(byCriterion(beginner)["experience"]).toMatchObject({
      ratio: 1,
      code: "BEGINNER_ACCEPTED",
    });
    const senior = computeMatch({ ...PERFECT, experienceMonths: 240 }, OFFER, CDC_WEIGHTS);
    expect(byCriterion(senior)["experience"]?.ratio).toBe(1);
  });

  it("disponibilité : avant la date, 30 jours de retard (moitié), au-delà (0)", () => {
    const from = (date: string) =>
      byCriterion(
        computeMatch({ ...PERFECT, availability: { kind: "FROM_DATE", date } }, OFFER, CDC_WEIGHTS),
      )["availability"];
    expect(from("2026-10-15")).toMatchObject({ ratio: 1, code: "AVAILABLE_IN_TIME" });
    expect(from("2026-12-01")).toMatchObject({ ratio: 0.5, code: "AVAILABLE_SOON" });
    expect(from("2026-12-02")).toMatchObject({ ratio: 0, code: "AVAILABLE_LATE" });
  });

  it("langues et formation : partie non précisée ignorée ; niveau minimal respecté", () => {
    const languagesOnly = { ...OFFER, educationLevel: null };
    expect(
      byCriterion(computeMatch({ ...PERFECT, educationRank: null }, languagesOnly, CDC_WEIGHTS))[
        "languagesEducation"
      ]?.ratio,
    ).toBe(1);
    const tooLow = { ...PERFECT, languages: [{ id: "l-fr", level: "INTERMEDIATE" as const }] };
    expect(
      byCriterion(computeMatch(tooLow, languagesOnly, CDC_WEIGHTS))["languagesEducation"]?.ratio,
    ).toBe(0);
  });
});

describe("matching : déterminisme, raisons, données sensibles", () => {
  it("mêmes entrées → même résultat, quel que soit l'ordre des listes", () => {
    const a = computeMatch(PERFECT, OFFER, CDC_WEIGHTS);
    const b = computeMatch({ ...PERFECT, skillIds: ["s-b", "s-a"] }, OFFER, CDC_WEIGHTS);
    expect(b).toEqual(a);
    expect(computeMatch(PERFECT, OFFER, CDC_WEIGHTS)).toEqual(a);
  });

  it("raisons : 3 points forts puis 2 écarts, du plus grand au plus petit ; égalité : ordre du CDC", () => {
    const candidate: CandidateFeatures = {
      ...PERFECT,
      skillIds: ["s-a"],
      city: RABAT,
      experienceMonths: 12,
    };
    const result = computeMatch(candidate, OFFER, CDC_WEIGHTS);
    expect(result.reasons).toEqual([
      { kind: "STRENGTH", criterion: "skills", code: "SKILLS_SOME", points: 20, lost: 10 },
      { kind: "STRENGTH", criterion: "occupation", code: "OCCUPATION_SAME", points: 20, lost: 0 },
      // Disponibilité et langues/formation : 10 points chacune (égalité : ordre du CDC) ; expérience 7,5 ensuite.
      {
        kind: "STRENGTH",
        criterion: "availability",
        code: "AVAILABLE_IMMEDIATELY",
        points: 10,
        lost: 0,
      },
      { kind: "GAP", criterion: "skills", code: "SKILLS_SOME", points: 20, lost: 10 },
      { kind: "GAP", criterion: "location", code: "COMMUTE_DISTANCE", points: 6, lost: 9 },
    ]);
  });

  it("aucune donnée sensible : des champs étrangers au profil professionnel ne changent rien", () => {
    const withSensitive = {
      ...PERFECT,
      firstName: "Nom",
      gender: "F",
      birthDate: "1990-01-01",
      religion: "x",
      disability: true,
      familyStatus: "MARRIED",
      photo: "photo.jpg",
    } as CandidateFeatures;
    expect(computeMatch(withSensitive, OFFER, CDC_WEIGHTS)).toEqual(
      computeMatch(PERFECT, OFFER, CDC_WEIGHTS),
    );
    expect(MATCHING_ENGINE_VERSION).toBe(2);
  });

  it("curseur de pertinence : aller-retour ; illisible ou hors bornes refusé", () => {
    const id = "6f1c1b0e-8a7b-4c39-9f0e-2c1d3b4a5e6f";
    expect(decodeMatchCursor(encodeMatchCursor({ score: 42, id }))).toEqual({ score: 42, id });
    expect(decodeMatchCursor("!!")).toBeNull();
    expect(
      decodeMatchCursor(Buffer.from(JSON.stringify({ s: 101, id })).toString("base64url")),
    ).toBeNull();
  });
});
