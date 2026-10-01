import request from "supertest";
import { describe, expect, it } from "vitest";
import { APPLICATION_STATUSES } from "../src/candidate-jobs/candidate-jobs.schemas.js";
import { companyInputSchema, normalizeCompanyInput } from "../src/recruiter/company.schemas.js";
import {
  allowedRecruiterStatuses,
  noteInputSchema,
  statusInputSchema,
} from "../src/recruiter/recruiter-applications.schemas.js";
import { csvCell } from "../src/recruiter/recruiter-applications.service.js";
import { jobOfferInputSchema } from "../src/recruiter/recruiter-jobs.schemas.js";
import {
  EDITABLE_STATUSES,
  JOB_TRANSITIONS,
  missingForPublication,
} from "../src/recruiter/recruiter-jobs.service.js";
import { createTestApp } from "./helpers.js";

const ID = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";
const company = {
  name: "Entreprise",
  sectorId: ID,
  cityId: ID,
  description: "Présentation",
  representative: {
    firstName: "Rita",
    lastName: "Recrute",
    jobTitle: "RH",
    professionalEmail: "RH@Example.com",
    professionalPhone: "0612345678",
  },
};

describe("entreprise : saisie", () => {
  it("normalise l'adresse et le téléphone du représentant ; valeurs facultatives par défaut", () => {
    expect(normalizeCompanyInput(companyInputSchema.parse(company))).toEqual({
      ...company,
      sizeRange: null,
      websiteUrl: null,
      socialUrls: [],
      representative: {
        ...company.representative,
        professionalEmail: "rh@example.com",
        professionalPhone: "+212612345678",
      },
    });
  });

  it("refuse identifiants forgés, statut de vérification, adresses non https, téléphone invalide", () => {
    for (const body of [
      { ...company, companyId: ID },
      { ...company, ownerId: ID },
      { ...company, verificationStatus: "VERIFIED" },
      { ...company, websiteUrl: "http://exemple.ma" },
      { ...company, socialUrls: ["https://a", "https://a"] },
      { ...company, representative: { ...company.representative, professionalPhone: "123" } },
      { ...company, representative: { ...company.representative, userId: ID } },
      { ...company, description: "texte\u0000caché" },
    ]) {
      expect(companyInputSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe("offres : saisie et cycle de vie (§7.4)", () => {
  it("brouillon minimal : intitulé et description ; critères sans doublon", () => {
    const parsed = jobOfferInputSchema.parse({
      title: "Poste",
      description: "Texte\nsur deux lignes",
    });
    expect(parsed).toMatchObject({ occupationId: null, skills: [], languages: [], closesAt: null });
    expect(
      jobOfferInputSchema.safeParse({
        title: "Poste",
        description: "Texte",
        skills: [
          { skillId: ID, required: true },
          { skillId: ID, required: false },
        ],
      }).success,
    ).toBe(false);
    for (const forged of ["companyId", "status", "publishedAt", "recruiterId"]) {
      expect(
        jobOfferInputSchema.safeParse({ title: "Poste", description: "Texte", [forged]: ID })
          .success,
        forged,
      ).toBe(false);
    }
  });

  it("transitions : publier, mettre en pause, reprendre, clôturer, archiver", () => {
    expect(JOB_TRANSITIONS).toEqual({
      publish: { from: ["DRAFT"], to: "PUBLISHED" },
      pause: { from: ["PUBLISHED"], to: "PAUSED" },
      resume: { from: ["PAUSED"], to: "PUBLISHED" },
      close: { from: ["PUBLISHED", "PAUSED"], to: "CLOSED" },
      archive: { from: ["DRAFT", "CLOSED"], to: "ARCHIVED" },
    });
    expect([...EDITABLE_STATUSES]).toEqual(["DRAFT", "PUBLISHED", "PAUSED"]);
  });

  it("publication : métier, ville et type de contrat exigés", () => {
    expect(missingForPublication({})).toEqual(["occupation", "city", "contractType"]);
    expect(missingForPublication({ occupation_id: ID, city_id: ID, contract_type_id: ID })).toEqual(
      [],
    );
  });
});

describe("candidatures reçues : statuts", () => {
  it("transitions de l'entreprise vers l'avant ; retenue, refusée et retirée définitives", () => {
    const table = Object.fromEntries(
      APPLICATION_STATUSES.map((status) => [status, [...allowedRecruiterStatuses(status)]]),
    );
    expect(table).toEqual({
      SENT: ["VIEWED", "SHORTLISTED", "INTERVIEW", "HIRED", "REJECTED"],
      VIEWED: ["SHORTLISTED", "INTERVIEW", "HIRED", "REJECTED"],
      SHORTLISTED: ["INTERVIEW", "HIRED", "REJECTED"],
      INTERVIEW: ["HIRED", "REJECTED"],
      HIRED: [],
      REJECTED: [],
      WITHDRAWN: [],
    });
  });

  it("l'entreprise ne peut ni « envoyer » ni « retirer » ; note : texte non vide, 2 000 caractères", () => {
    for (const status of ["SENT", "WITHDRAWN", "ACCEPTED"]) {
      expect(statusInputSchema.safeParse({ status }).success, status).toBe(false);
    }
    expect(statusInputSchema.safeParse({ status: "INTERVIEW", candidateId: ID }).success).toBe(
      false,
    );
    expect(noteInputSchema.safeParse({ body: "  " }).success).toBe(false);
    expect(noteInputSchema.safeParse({ body: "x".repeat(2001) }).success).toBe(false);
    expect(noteInputSchema.parse({ body: " Bon profil.\nÀ revoir. " })).toEqual({
      body: "Bon profil.\nÀ revoir.",
    });
  });

  it("export CSV : guillemets doublés, formules neutralisées", () => {
    expect(csvCell('Dupont "Jo"')).toBe('"Dupont ""Jo"""');
    for (const formula of ["=1+1", "+33", "-2", "@SOMME(A1)"]) {
      expect(csvCell(formula)).toBe(`"'${formula}"`);
    }
  });
});

describe("OpenAPI : routes /v1/recruiter/*", () => {
  it("toutes documentent Bearer, 401 et 403 ; aucun identifiant d'entreprise ou de recruteur en paramètre", async () => {
    const app = await createTestApp({ databaseUp: true });
    try {
      const document = (await request(app.getHttpServer()).get("/openapi.json").expect(200))
        .body as {
        paths: Record<
          string,
          Record<
            string,
            {
              responses: Record<string, unknown>;
              security?: unknown;
              parameters?: { name: string }[];
            }
          >
        >;
      };
      const recruiterPaths = Object.entries(document.paths).filter(([path]) =>
        path.startsWith("/v1/recruiter"),
      );
      expect(recruiterPaths.length).toBeGreaterThanOrEqual(15);
      const problems = recruiterPaths.flatMap(([path, operations]) =>
        Object.entries(operations).flatMap(([method, operation]) => [
          ...(!("401" in operation.responses && "403" in operation.responses) ||
          JSON.stringify(operation.security) !== JSON.stringify([{ bearer: [] }])
            ? [`${method.toUpperCase()} ${path} : protection`]
            : []),
          ...(operation.parameters ?? [])
            .filter((parameter) => /^(company|recruiter|user|owner)_?id$/i.test(parameter.name))
            .map((parameter) => `${method.toUpperCase()} ${path} ?${parameter.name}`),
        ]),
      );
      expect(problems).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
