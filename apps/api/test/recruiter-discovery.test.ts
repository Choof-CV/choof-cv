import request from "supertest";
import { describe, expect, it } from "vitest";
import { discoveryQuerySchema } from "../src/recruiter/recruiter-discovery.schemas.js";
import { createTestApp } from "./helpers.js";

const ID = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";
const OTHER = "1c7a1f6e-2222-4333-8444-a55566667777";

describe("fil de découverte : paramètres de recherche (§7.3)", () => {
  it("accepte et convertit tous les critères disponibles", () => {
    expect(
      discoveryQuerySchema.parse({
        q: " react ",
        occupationId: ID,
        skillIds: `${ID},${OTHER}`,
        cityId: ID,
        regionId: ID,
        minExperienceYears: "1",
        maxExperienceYears: "5",
        immediateOnly: "true",
        availableBy: "2027-01-31",
        workType: "FULL_TIME",
        languageId: ID,
        languageMinLevel: "FLUENT",
        educationLevelId: ID,
        limit: "10",
      }),
    ).toEqual({
      q: "react",
      occupationId: ID,
      skillIds: [ID, OTHER],
      cityId: ID,
      regionId: ID,
      minExperienceYears: 1,
      maxExperienceYears: 5,
      immediateOnly: true,
      availableBy: "2027-01-31",
      workType: "FULL_TIME",
      languageId: ID,
      languageMinLevel: "FLUENT",
      educationLevelId: ID,
      limit: 10,
    });
    expect(discoveryQuerySchema.parse({})).toEqual({ limit: 20 });
  });

  it("refuse paramètres inconnus (identifiants forgés), valeurs invalides et combinaisons incohérentes", () => {
    for (const query of [
      { candidateId: ID },
      { companyId: ID },
      { userId: ID },
      { q: "a" },
      { skillIds: "pas-un-uuid" },
      { skillIds: `${ID},${ID}` },
      { skillIds: [ID, ID, ID, ID, ID, ID].map((_, i) => ID.replace(/.$/, String(i))).join(",") },
      { minExperienceYears: "-1" },
      { minExperienceYears: "5", maxExperienceYears: "2" },
      { languageMinLevel: "FLUENT" },
      { availableBy: "2026-02-30" },
      { workType: "REMOTE" },
      { immediateOnly: "oui" },
      { limit: "51" },
    ]) {
      expect(discoveryQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
  });
});

describe("OpenAPI : routes du fil de découverte", () => {
  it("publiées, protégées (Bearer, 401, 403), sans identifiant de compte en paramètre", async () => {
    const app = await createTestApp({ databaseUp: true });
    try {
      const document = (await request(app.getHttpServer()).get("/openapi.json").expect(200))
        .body as {
        paths: Record<
          string,
          Record<string, { responses: Record<string, unknown>; parameters?: { name: string }[] }>
        >;
      };
      const routes = Object.entries(document.paths)
        .filter(([path]) =>
          /^\/v1\/recruiter\/(candidates|candidate-favorites|candidate-dismissals)/.test(path),
        )
        .flatMap(([path, operations]) =>
          Object.entries(operations).map(([method, operation]) => {
            expect("401" in operation.responses && "403" in operation.responses, path).toBe(true);
            for (const parameter of operation.parameters ?? []) {
              expect(parameter.name, path).not.toMatch(
                /^(candidate|company|recruiter|user|owner)_?id$/i,
              );
            }
            return `${method.toUpperCase()} ${path}`;
          }),
        )
        .sort();
      expect(routes).toEqual([
        // Lot 10 : « ignorer » et vues (anti-répétition, §7.2).
        "DELETE /v1/recruiter/candidates/{videoCvId}/dismiss",
        "DELETE /v1/recruiter/candidates/{videoCvId}/favorite",
        "GET /v1/recruiter/candidate-dismissals",
        "GET /v1/recruiter/candidate-favorites",
        "GET /v1/recruiter/candidates",
        "GET /v1/recruiter/candidates/{videoCvId}",
        "GET /v1/recruiter/candidates/{videoCvId}/photo",
        "GET /v1/recruiter/candidates/{videoCvId}/subtitles",
        "GET /v1/recruiter/candidates/{videoCvId}/thumbnail",
        "GET /v1/recruiter/candidates/{videoCvId}/video",
        "GET /v1/recruiter/candidates/{videoCvId}/video/stream.m3u8",
        "POST /v1/recruiter/candidates/{videoCvId}/dismiss",
        "POST /v1/recruiter/candidates/{videoCvId}/favorite",
        "POST /v1/recruiter/candidates/{videoCvId}/view",
      ]);
    } finally {
      await app.close();
    }
  });
});
