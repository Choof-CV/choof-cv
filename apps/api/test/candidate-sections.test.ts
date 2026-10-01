import { describe, expect, it } from "vitest";
import {
  educationInputSchema,
  experienceInputSchema,
  languageInputSchema,
  languageLevelSchema,
  skillInputSchema,
  skillProposalInputSchema,
} from "../src/candidate-profile/candidate-sections.schemas.js";

const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const FORGED = { candidateId: ID, userId: ID, ownerId: ID, profileOwnerId: ID };

const issues = (schema: { safeParse: (input: unknown) => unknown }, input: unknown) => {
  const result = schema.safeParse(input) as
    | { success: true }
    | {
        success: false;
        error: { issues: { path: PropertyKey[]; code: string; message: string }[] };
      };
  return result.success
    ? []
    : result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        code: issue.code,
        message: issue.message,
      }));
};
const paths = (schema: { safeParse: (input: unknown) => unknown }, input: unknown) =>
  issues(schema, input).map((issue) => issue.path);

const EXPERIENCE = {
  jobTitle: "  Poste test ",
  companyName: "Entreprise test",
  startMonth: "2022-03",
  endMonth: "2024-01",
  isCurrent: false,
  description: "Mission 1\nMission 2",
};

describe("expérience professionnelle (POST / PUT)", () => {
  it("expérience valide : textes nettoyés, missions sur plusieurs lignes", () => {
    const parsed = experienceInputSchema.parse(EXPERIENCE);
    expect(parsed.jobTitle).toBe("Poste test");
    expect(parsed.description).toBe("Mission 1\nMission 2");
  });

  it("minimum : poste, début, expérience actuelle (sans fin) ; le reste vaut null", () => {
    expect(
      experienceInputSchema.parse({ jobTitle: "P", startMonth: "2025-09", isCurrent: true }),
    ).toEqual({
      jobTitle: "P",
      companyName: null,
      startMonth: "2025-09",
      endMonth: null,
      isCurrent: true,
      description: null,
    });
  });

  it("poste obligatoire ; textes vides, trop longs ou avec caractères de contrôle refusés", () => {
    expect(paths(experienceInputSchema, { ...EXPERIENCE, jobTitle: undefined })).toContain(
      "jobTitle",
    );
    expect(paths(experienceInputSchema, { ...EXPERIENCE, jobTitle: "  " })).toContain("jobTitle");
    expect(paths(experienceInputSchema, { ...EXPERIENCE, jobTitle: "x".repeat(121) })).toContain(
      "jobTitle",
    );
    expect(paths(experienceInputSchema, { ...EXPERIENCE, companyName: "" })).toContain(
      "companyName",
    );
    expect(paths(experienceInputSchema, { ...EXPERIENCE, companyName: "x".repeat(121) })).toContain(
      "companyName",
    );
    expect(paths(experienceInputSchema, { ...EXPERIENCE, companyName: "A\nB" })).toContain(
      "companyName",
    );
    expect(
      paths(experienceInputSchema, { ...EXPERIENCE, description: "x".repeat(2001) }),
    ).toContain("description");
    expect(paths(experienceInputSchema, { ...EXPERIENCE, description: "A\tB" })).toContain(
      "description",
    );
  });

  it("dates : format AAAA-MM, mois réel, bornes 1900–2100", () => {
    for (const startMonth of ["2024-13", "2024-00", "2024-1", "2024-01-01", "1899-12", "2101-01"]) {
      expect(paths(experienceInputSchema, { ...EXPERIENCE, startMonth }), startMonth).toContain(
        "startMonth",
      );
    }
  });

  it("expérience actuelle ⇔ pas de date de fin ; fin non antérieure au début", () => {
    expect(issues(experienceInputSchema, { ...EXPERIENCE, isCurrent: true })).toContainEqual(
      expect.objectContaining({ path: "endMonth", message: "not_allowed" }),
    );
    expect(issues(experienceInputSchema, { ...EXPERIENCE, endMonth: null })).toContainEqual(
      expect.objectContaining({ path: "endMonth", message: "required" }),
    );
    expect(issues(experienceInputSchema, { ...EXPERIENCE, endMonth: "2022-02" })).toContainEqual(
      expect.objectContaining({ path: "endMonth", message: "before_start" }),
    );
    // Même mois de début et de fin : accepté.
    expect(paths(experienceInputSchema, { ...EXPERIENCE, endMonth: "2022-03" })).toEqual([]);
  });
});

const EDUCATION = {
  kind: "DEGREE",
  title: "Diplôme test",
  institution: "Établissement test",
  educationLevelId: ID,
  startYear: 2018,
  endYear: 2021,
};

describe("formation (POST / PUT)", () => {
  it("diplôme valide ; certification minimale", () => {
    expect(educationInputSchema.parse(EDUCATION).title).toBe("Diplôme test");
    expect(educationInputSchema.parse({ kind: "CERTIFICATION", title: "C" })).toEqual({
      kind: "CERTIFICATION",
      title: "C",
      institution: null,
      educationLevelId: null,
      startYear: null,
      endYear: null,
    });
  });

  it("type strict, intitulé obligatoire et borné, établissement borné", () => {
    expect(paths(educationInputSchema, { ...EDUCATION, kind: "TRAINING" })).toContain("kind");
    expect(paths(educationInputSchema, { ...EDUCATION, title: " " })).toContain("title");
    expect(paths(educationInputSchema, { ...EDUCATION, title: "x".repeat(151) })).toContain(
      "title",
    );
    expect(paths(educationInputSchema, { ...EDUCATION, institution: "x".repeat(151) })).toContain(
      "institution",
    );
  });

  it("niveau : UUID valide, réservé aux diplômes", () => {
    expect(paths(educationInputSchema, { ...EDUCATION, educationLevelId: "bac" })).toContain(
      "educationLevelId",
    );
    expect(issues(educationInputSchema, { ...EDUCATION, kind: "CERTIFICATION" })).toContainEqual(
      expect.objectContaining({ path: "educationLevelId", message: "not_allowed" }),
    );
  });

  it("années : entières, 1900–2100, fin non antérieure au début", () => {
    expect(paths(educationInputSchema, { ...EDUCATION, startYear: 2018.5 })).toContain("startYear");
    expect(paths(educationInputSchema, { ...EDUCATION, startYear: "2018" })).toContain("startYear");
    expect(paths(educationInputSchema, { ...EDUCATION, endYear: 2101 })).toContain("endYear");
    expect(issues(educationInputSchema, { ...EDUCATION, endYear: 2017 })).toContainEqual(
      expect.objectContaining({ path: "endYear", message: "before_start" }),
    );
  });
});

describe("compétences et langues", () => {
  it("compétence : UUID obligatoire", () => {
    expect(skillInputSchema.parse({ skillId: ID })).toEqual({ skillId: ID });
    expect(paths(skillInputSchema, { skillId: "html" })).toContain("skillId");
    expect(paths(skillInputSchema, {})).toContain("skillId");
  });

  it("langue : UUID et niveau de l'échelle ; modification du niveau seul", () => {
    expect(languageInputSchema.parse({ languageId: ID, level: "FLUENT" }).level).toBe("FLUENT");
    expect(paths(languageInputSchema, { languageId: ID, level: "C1" })).toContain("level");
    expect(paths(languageInputSchema, { languageId: "fr", level: "NATIVE" })).toContain(
      "languageId",
    );
    expect(paths(languageLevelSchema, { level: "BASIC" })).toEqual([]);
    expect(paths(languageLevelSchema, { level: "BASIC", languageId: ID })).toEqual([""]);
  });
});

describe("proposition de compétence (ajout manuel contrôlé)", () => {
  it("libellé valide : espaces de bord retirés", () => {
    expect(skillProposalInputSchema.parse({ label: "  Compétence libre  " })).toEqual({
      label: "Compétence libre",
    });
    expect(paths(skillProposalInputSchema, { label: "C#" })).toEqual([]);
    expect(paths(skillProposalInputSchema, { label: "مهارة" })).toEqual([]);
  });

  it("vide, blanc, trop court, trop long, caractère de contrôle, sans lettre ni chiffre : refusés", () => {
    for (const label of [
      "",
      "   ",
      "a",
      "x".repeat(81),
      "a\u0007b",
      "a\tb",
      "a\nb",
      "--",
      "\u0640\u0640",
    ]) {
      expect(paths(skillProposalInputSchema, { label }), JSON.stringify(label)).toContain("label");
    }
    expect(paths(skillProposalInputSchema, {})).toContain("label");
    expect(paths(skillProposalInputSchema, { label: "x".repeat(80) })).toEqual([]);
  });

  it("statut et clé normalisée jamais fournis par le client", () => {
    for (const extra of [{ status: "APPROVED" }, { normalizedLabel: "x" }, { skillId: ID }]) {
      expect(issues(skillProposalInputSchema, { label: "Libre", ...extra })).toContainEqual(
        expect.objectContaining({ code: "unrecognized_keys" }),
      );
    }
  });
});

describe("propriétaire forgé : champs inconnus refusés (400), jamais interprétés", () => {
  it.each([
    ["expérience", experienceInputSchema, EXPERIENCE],
    ["formation", educationInputSchema, EDUCATION],
    ["compétence", skillInputSchema, { skillId: ID }],
    ["langue", languageInputSchema, { languageId: ID, level: "BASIC" }],
    ["proposition", skillProposalInputSchema, { label: "Libre" }],
  ])("%s", (_name, schema, valid) => {
    const found = issues(schema, { ...valid, ...FORGED });
    expect(found).toContainEqual(expect.objectContaining({ code: "unrecognized_keys" }));
  });
});
