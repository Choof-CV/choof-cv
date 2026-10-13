import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  APPLICATION_STATUSES,
  applicationInputSchema,
  canWithdraw,
  jobSearchQuerySchema,
  pageOnlyQuerySchema,
} from "../src/candidate-jobs/candidate-jobs.schemas.js";
import { decodeCursor, encodeCursor, toPage } from "../src/candidate-jobs/pagination.js";
import { createTestApp } from "./helpers.js";

const ID = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";

describe("pagination par curseur (Lot 3.F)", () => {
  it("encode puis décode un curseur à l'identique (microsecondes conservées)", () => {
    const cursor = { at: "2026-09-29T10:15:30.123456Z", id: ID };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it("refuse tout curseur forgé ou illisible", () => {
    const forged = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    for (const raw of [
      "",
      "pas un curseur",
      "%%%",
      forged({ at: "2026-09-29", id: ID }),
      forged({ at: "2026-09-29T10:15:30.123456Z", id: "1" }),
      forged({ at: "2026-09-29T10:15:30.123456Z", id: ID, userId: ID }),
      forged("texte"),
      "a".repeat(300),
    ]) {
      expect(decodeCursor(raw), raw).toBeNull();
    }
  });

  it("page : `limit` éléments, curseur de la dernière ligne rendue seulement s'il reste des lignes", () => {
    const rows = [1, 2, 3].map((n) => ({
      cursor_at: `2026-09-29T10:00:0${String(n)}.000000Z`,
      cursor_id: ID,
      n,
    }));
    const full = toPage(rows, 2, (row) => row.n);
    expect(full.items).toEqual([1, 2]);
    expect(decodeCursor(full.nextCursor ?? "")).toEqual({ at: rows[1]?.cursor_at, id: ID });
    expect(toPage(rows, 3, (row) => row.n)).toEqual({ items: [1, 2, 3], nextCursor: null });
    expect(toPage([], 20, () => 0)).toEqual({ items: [], nextCursor: null });
  });

  it("paramètres : 20 par défaut, 50 au plus, curseur illisible refusé", () => {
    expect(pageOnlyQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(pageOnlyQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
    expect(pageOnlyQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    const invalid = pageOnlyQuerySchema.safeParse({ cursor: "illisible" });
    expect(invalid.success).toBe(false);
    expect(invalid.error?.issues[0]?.message).toBe("invalid_cursor");
  });
});

describe("recherche d'offres : paramètres", () => {
  it("accepte les filtres du CDC §6.4 (mot-clé, métier, ville, contrat, expérience) et les convertit", () => {
    expect(
      jobSearchQuerySchema.parse({
        q: "  vendeur ",
        occupationId: ID,
        cityId: ID,
        regionId: ID,
        contractTypeId: ID,
        maxExperienceYears: "0",
        remote: "true",
        limit: "5",
      }),
    ).toEqual({
      q: "vendeur",
      occupationId: ID,
      cityId: ID,
      regionId: ID,
      contractTypeId: ID,
      maxExperienceYears: 0,
      remote: true,
      limit: 5,
    });
  });

  it("refuse un paramètre inconnu (dont un identifiant de candidat) et les valeurs invalides", () => {
    for (const query of [
      { candidateId: ID },
      { userId: ID },
      { q: "a" },
      { q: "x".repeat(65) },
      { occupationId: "abc" },
      { maxExperienceYears: "-1" },
      { maxExperienceYears: "51" },
      { remote: "oui" },
    ]) {
      expect(jobSearchQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
  });
});

describe("candidature : corps de requête", () => {
  it("offre et CV vidéo obligatoires ; CV PDF facultatif (non joint par défaut)", () => {
    expect(applicationInputSchema.parse({ jobOfferId: ID, videoCvId: ID })).toEqual({
      jobOfferId: ID,
      videoCvId: ID,
      attachCv: false,
    });
    expect(applicationInputSchema.safeParse({ jobOfferId: ID }).success).toBe(false);
    expect(applicationInputSchema.safeParse({ videoCvId: ID }).success).toBe(false);
  });

  it("refuse tout identifiant de propriétaire ou de fichier forgé", () => {
    for (const forged of [
      "candidateId",
      "userId",
      "ownerId",
      "profileOwnerId",
      "cvId",
      "cvKey",
      "videoKey",
      "storageKey",
    ]) {
      expect(
        applicationInputSchema.safeParse({ jobOfferId: ID, videoCvId: ID, [forged]: ID }).success,
        forged,
      ).toBe(false);
    }
  });
});

describe("statuts de candidature", () => {
  it("exactement les statuts du CDC §6.4", () => {
    expect([...APPLICATION_STATUSES]).toEqual([
      "SENT",
      "VIEWED",
      "SHORTLISTED",
      "INTERVIEW",
      "HIRED",
      "REJECTED",
      "WITHDRAWN",
    ]);
  });

  it("retrait possible tant qu'aucune décision finale n'est prise", () => {
    expect(APPLICATION_STATUSES.filter(canWithdraw)).toEqual([
      "SENT",
      "VIEWED",
      "SHORTLISTED",
      "INTERVIEW",
    ]);
  });
});

describe("OpenAPI : routes du Lot 3.F", () => {
  it("publie les routes candidat des offres, favoris et candidatures", async () => {
    const app = await createTestApp({ databaseUp: true });
    try {
      const document = (await request(app.getHttpServer()).get("/openapi.json").expect(200))
        .body as { paths: Record<string, Record<string, unknown>> };
      const routes = Object.entries(document.paths)
        .filter(([path]) => /^\/v1\/candidate\/(jobs|favorites|applications)/.test(path))
        .flatMap(([path, operations]) =>
          Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`),
        )
        .sort();
      expect(routes).toEqual([
        "DELETE /v1/candidate/favorites/{jobId}",
        "GET /v1/candidate/applications",
        "GET /v1/candidate/applications/{id}",
        "GET /v1/candidate/favorites",
        "GET /v1/candidate/jobs",
        "GET /v1/candidate/jobs/{jobId}",
        // Lot 8 : explication du score de correspondance d'une offre (§8).
        "GET /v1/candidate/jobs/{jobId}/match",
        "POST /v1/candidate/applications",
        "POST /v1/candidate/applications/{id}/withdraw",
        "POST /v1/candidate/favorites/{jobId}",
      ]);
    } finally {
      await app.close();
    }
  });
});
