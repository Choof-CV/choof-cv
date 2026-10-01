import { describe, expect, it } from "vitest";
import { profileInputSchema } from "../src/candidate-profile/candidate-profile.schemas.js";

const CITY = "0b6f0f5e-1111-4222-8333-944455556666";
const REGION = "1c7a1a6f-1111-4222-8333-944455556666";
const VALID = {
  firstName: "  Test  ",
  lastName: "Candidat",
  headline: "Titre test",
  cityId: CITY,
  mobilityRegionIds: [REGION],
  availability: "FROM_DATE",
  availableFrom: "2030-01-15",
  workTypes: ["FULL_TIME", "MISSION"],
  visibility: "VISIBLE",
};

const issuesOf = (input: unknown) => {
  const result = profileInputSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
};

describe("validation du profil de base (PUT)", () => {
  it("profil complet valide : textes nettoyés", () => {
    const parsed = profileInputSchema.parse(VALID);
    expect(parsed.firstName).toBe("Test");
    expect(parsed.workTypes).toEqual(["FULL_TIME", "MISSION"]);
  });

  it("profil minimal : prénom, nom, visibilité ; le reste vaut null ou vide", () => {
    expect(
      profileInputSchema.parse({ firstName: "A", lastName: "B", visibility: "HIDDEN" }),
    ).toEqual({
      firstName: "A",
      lastName: "B",
      headline: null,
      cityId: null,
      mobilityRegionIds: [],
      availability: null,
      availableFrom: null,
      workTypes: [],
      visibility: "HIDDEN",
    });
  });

  it("champs obligatoires et chaînes vides ou blanches refusés", () => {
    expect(issuesOf({ lastName: "B", visibility: "VISIBLE" })).toContain("firstName");
    expect(issuesOf({ ...VALID, firstName: "   " })).toContain("firstName");
    expect(issuesOf({ ...VALID, lastName: "" })).toContain("lastName");
    expect(issuesOf({ ...VALID, headline: " " })).toContain("headline");
    expect(issuesOf({ firstName: "A", lastName: "B" })).toContain("visibility");
  });

  it("longueurs maximales et caractères de contrôle refusés", () => {
    expect(issuesOf({ ...VALID, firstName: "x".repeat(101) })).toContain("firstName");
    expect(issuesOf({ ...VALID, headline: "x".repeat(121) })).toContain("headline");
    expect(issuesOf({ ...VALID, lastName: "Nom\nsur deux lignes" })).toContain("lastName");
    expect(issuesOf({ ...VALID, firstName: "x".repeat(100) })).toEqual([]);
  });

  it("énumérations strictes : visibilité, disponibilité, types de poste (sans doublon)", () => {
    expect(issuesOf({ ...VALID, visibility: "PUBLIC" })).toContain("visibility");
    expect(issuesOf({ ...VALID, availability: "SOON" })).toContain("availability");
    expect(issuesOf({ ...VALID, workTypes: ["CDI"] })).toContain("workTypes.0");
    expect(issuesOf({ ...VALID, workTypes: ["MISSION", "MISSION"] })).toContain("workTypes");
  });

  it("identifiants : UUID valides, régions sans doublon, 12 au plus", () => {
    expect(issuesOf({ ...VALID, cityId: "pas-un-uuid" })).toContain("cityId");
    expect(issuesOf({ ...VALID, mobilityRegionIds: ["x"] })).toContain("mobilityRegionIds.0");
    expect(issuesOf({ ...VALID, mobilityRegionIds: [REGION, REGION] })).toContain(
      "mobilityRegionIds",
    );
  });

  it("disponibilité cohérente : date réelle exigée seulement pour « à partir de »", () => {
    expect(issuesOf({ ...VALID, availableFrom: null })).toContain("availableFrom");
    expect(issuesOf({ ...VALID, availability: "IMMEDIATE" })).toContain("availableFrom");
    expect(issuesOf({ ...VALID, availability: null })).toContain("availableFrom");
    expect(issuesOf({ ...VALID, availableFrom: "2030-02-30" })).toContain("availableFrom");
    expect(issuesOf({ ...VALID, availableFrom: "15/01/2030" })).toContain("availableFrom");
    expect(issuesOf({ ...VALID, availability: "IMMEDIATE", availableFrom: null })).toEqual([]);
  });

  it("identifiants de propriétaire forgés refusés (objet strict), jamais interprétés", () => {
    for (const forged of ["candidateId", "userId", "ownerId", "profileOwnerId", "user_id"]) {
      const result = profileInputSchema.safeParse({ ...VALID, [forged]: CITY });
      expect(result.success, forged).toBe(false);
      expect(result.error?.issues[0]?.code, forged).toBe("unrecognized_keys");
    }
  });
});
