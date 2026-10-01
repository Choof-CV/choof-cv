import type { NestExpressApplication } from "@nestjs/platform-express";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../db/migrator.js";
import {
  VERIFICATION_SENDER,
  type VerificationMessage,
  type VerificationSender,
} from "../../src/auth/verification-sender.js";
import { createTestApp, testConfig } from "../helpers.js";
import { connect, connectionConfig, startPostgres } from "./database.js";

// Profil de base (Lot 3.B) sur une base PostgreSQL 18.6 JETABLE. Référentiels et comptes : données de
// TEST uniquement (codes `TEST_*`, domaine example.com), jamais écrites dans `choofcv_dev`.

class CapturingSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  ensureAvailable(): void {}
  send(message: VerificationMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

interface Account {
  token: string;
  userId: string;
}

describe("profil candidat de base /v1/candidate/profile (API + PostgreSQL, Testcontainers)", () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestExpressApplication | undefined;
  let db: pg.Client | undefined;
  const sender = new CapturingSender();
  const accounts: Record<"alice" | "bob" | "carol" | "recruiter", Account> = {
    alice: { token: "", userId: "" },
    bob: { token: "", userId: "" },
    carol: { token: "", userId: "" },
    recruiter: { token: "", userId: "" },
  };
  const ref: Record<string, string> = {};

  const server = () => {
    if (!app) throw new Error("application non démarrée");
    return app.getHttpServer();
  };
  const sql = () => {
    if (!db) throw new Error("base non démarrée");
    return db;
  };
  const getProfile = (token: string) =>
    request(server()).get("/v1/candidate/profile").set("Authorization", `Bearer ${token}`);
  const putProfile = (token: string, body: object) =>
    request(server())
      .put("/v1/candidate/profile")
      .set("Authorization", `Bearer ${token}`)
      .send(body);

  const signUp = async (identifier: string, role: "CANDIDATE" | "RECRUITER"): Promise<Account> => {
    await request(server())
      .post("/v1/auth/register")
      .send({
        role,
        identifier,
        password: "mot-de-passe-test",
        consents: { terms: true, privacy: true, dataProcessing: true },
      })
      .expect(202);
    const code = sender.sent.findLast((m) => m.to === identifier)?.code ?? "";
    const verified = await request(server())
      .post("/v1/auth/verify")
      .send({ identifier, code })
      .expect(200);
    return {
      token: verified.body.session.token as string,
      userId: verified.body.user.id as string,
    };
  };

  const insert = async (table: string, values: Record<string, unknown>) => {
    const columns = Object.keys(values);
    const { rows } = await sql().query<{ id: string }>(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
      Object.values(values),
    );
    ref[String(values["code"])] = rows[0]?.id ?? "";
  };

  /** Profil valide complet du jeu de test. */
  const fullProfile = () => ({
    firstName: "Alice",
    lastName: "Test",
    headline: "Titre professionnel test",
    cityId: ref["TEST_CITY_A"],
    mobilityRegionIds: [ref["TEST_REGION_B"], ref["TEST_REGION_A"]],
    availability: "FROM_DATE",
    availableFrom: "2030-01-15",
    workTypes: ["FULL_TIME", "INTERNSHIP"],
    visibility: "ON_APPLICATION_ONLY",
  });

  beforeAll(async () => {
    container = await startPostgres();
    await migrate({
      direction: "up",
      count: Number.POSITIVE_INFINITY,
      database: connectionConfig(container),
    });
    db = await connect(container);
    app = await createTestApp({
      config: testConfig({
        database: {
          host: container.getHost(),
          port: container.getPort(),
          database: container.getDatabase(),
          user: container.getUsername(),
          password: container.getPassword(),
        },
      }),
      overrides: [{ token: VERIFICATION_SENDER, value: sender }],
    });
    accounts.alice = await signUp("alice.profil@example.com", "CANDIDATE");
    accounts.bob = await signUp("bob.profil@example.com", "CANDIDATE");
    accounts.carol = await signUp("carol.profil@example.com", "CANDIDATE");
    accounts.recruiter = await signUp("recruteur.profil@example.com", "RECRUITER");

    await insert("regions", {
      code: "TEST_REGION_A",
      label_fr: "Région test A",
      label_ar: "جهة أ",
      sort_order: 1,
    });
    await insert("regions", {
      code: "TEST_REGION_B",
      label_fr: "Région test B",
      label_ar: "جهة ب",
      sort_order: 2,
    });
    await insert("regions", {
      code: "TEST_REGION_OFF",
      label_fr: "Région test inactive",
      label_ar: "جهة معطلة",
      is_active: false,
    });
    const city = (code: string, region: string, extra = {}) =>
      insert("cities", {
        code,
        label_fr: `Ville ${code}`,
        label_ar: "مدينة تجريبية",
        region_id: ref[region],
        latitude: 0,
        longitude: 0,
        ...extra,
      });
    await city("TEST_CITY_A", "TEST_REGION_A");
    await city("TEST_CITY_OFF", "TEST_REGION_A", { is_active: false });
    await city("TEST_CITY_REGION_OFF", "TEST_REGION_OFF");
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await container?.stop();
  });

  describe("authentification", () => {
    it("non authentifié : 401 ; recruteur : 403 (GET et PUT)", async () => {
      await request(server()).get("/v1/candidate/profile").expect(401);
      await request(server()).put("/v1/candidate/profile").send(fullProfile()).expect(401);
      expect((await getProfile(accounts.recruiter.token).expect(403)).body.code).toBe("FORBIDDEN");
      await putProfile(accounts.recruiter.token, fullProfile()).expect(403);
    });

    it("candidat sans profil : 200 avec profile = null", async () => {
      const response = await getProfile(accounts.carol.token).expect(200);
      expect(response.body).toEqual({ profile: null });
    });
  });

  describe("création et modification", () => {
    it("création complète : 200, profil renvoyé avec libellés FR/AR, persistance en base", async () => {
      const response = await putProfile(accounts.alice.token, fullProfile()).expect(200);
      expect(response.body.profile).toMatchObject({
        firstName: "Alice",
        lastName: "Test",
        headline: "Titre professionnel test",
        city: {
          id: ref["TEST_CITY_A"],
          code: "TEST_CITY_A",
          labelFr: "Ville TEST_CITY_A",
          labelAr: "مدينة تجريبية",
          regionId: ref["TEST_REGION_A"],
        },
        availability: "FROM_DATE",
        availableFrom: "2030-01-15",
        workTypes: ["FULL_TIME", "INTERNSHIP"],
        visibility: "ON_APPLICATION_ONLY",
      });
      // Régions triées par ordre d'affichage, quel que soit l'ordre envoyé.
      expect(
        (response.body.profile.mobilityRegions as { code: string }[]).map((r) => r.code),
      ).toEqual(["TEST_REGION_A", "TEST_REGION_B"]);
      expect(Object.keys(response.body.profile)).not.toContain("userId");
      const stored = await sql().query(
        "SELECT user_id FROM candidate_profiles WHERE user_id = $1",
        [accounts.alice.userId],
      );
      expect(stored.rowCount).toBe(1);
      const again = await getProfile(accounts.alice.token).expect(200);
      expect(again.body.profile).toEqual(response.body.profile);
    });

    it("modification (PUT, remplacement complet) : champs mis à jour, zone de mobilité remplacée", async () => {
      await putProfile(accounts.alice.token, fullProfile()).expect(200);
      const updated = await putProfile(accounts.alice.token, {
        firstName: "Alicia",
        lastName: "Test",
        availability: "IMMEDIATE",
        mobilityRegionIds: [ref["TEST_REGION_B"]],
        visibility: "HIDDEN",
      }).expect(200);
      expect(updated.body.profile).toMatchObject({
        firstName: "Alicia",
        headline: null,
        city: null,
        availability: "IMMEDIATE",
        availableFrom: null,
        workTypes: [],
        visibility: "HIDDEN",
      });
      expect(
        (updated.body.profile.mobilityRegions as { code: string }[]).map((r) => r.code),
      ).toEqual(["TEST_REGION_B"]);
      const count = await sql().query(
        "SELECT count(*)::int AS n FROM candidate_profiles WHERE user_id = $1",
        [accounts.alice.userId],
      );
      expect(count.rows[0]?.n).toBe(1);
    });
  });

  describe("validation : 400 VALIDATION_FAILED", () => {
    const expectInvalid = async (body: object, path: string) => {
      const response = await putProfile(accounts.bob.token, body).expect(400);
      expect(response.body.code).toBe("VALIDATION_FAILED");
      expect((response.body.errors as { path: string }[]).map((e) => e.path)).toContain(path);
      return response;
    };

    it("données invalides, visibilité invalide, UUID de ville invalide", async () => {
      await expectInvalid({ ...fullProfile(), firstName: "  " }, "firstName");
      await expectInvalid({ ...fullProfile(), lastName: "x".repeat(101) }, "lastName");
      await expectInvalid({ ...fullProfile(), visibility: "PUBLIC" }, "visibility");
      await expectInvalid({ ...fullProfile(), cityId: "pas-un-uuid" }, "cityId");
      await expectInvalid({ ...fullProfile(), availability: "IMMEDIATE" }, "availableFrom");
      await expectInvalid({ ...fullProfile(), availableFrom: "2000-01-01" }, "availableFrom");
    });

    it("ville inconnue, inactive ou dans une région inactive ; région inactive : refusées", async () => {
      await expectInvalid(
        { ...fullProfile(), cityId: "00000000-0000-4000-8000-000000000000" },
        "cityId",
      );
      await expectInvalid({ ...fullProfile(), cityId: ref["TEST_CITY_OFF"] }, "cityId");
      await expectInvalid({ ...fullProfile(), cityId: ref["TEST_CITY_REGION_OFF"] }, "cityId");
      const region = await expectInvalid(
        { ...fullProfile(), mobilityRegionIds: [ref["TEST_REGION_A"], ref["TEST_REGION_OFF"]] },
        "mobilityRegionIds.1",
      );
      expect(region.body.errors).toEqual([
        { path: "mobilityRegionIds.1", code: "unknown_or_inactive" },
      ]);
      // Aucune écriture partielle : Bob n'a toujours pas de profil.
      expect((await getProfile(accounts.bob.token).expect(200)).body.profile).toBeNull();
    });
  });

  describe("propriété (ownership 3.A.3)", () => {
    it("candidateId / userId / ownerId / profileOwnerId dans le corps : refusés (400), aucun effet", async () => {
      for (const forged of ["candidateId", "userId", "ownerId", "profileOwnerId"]) {
        const response = await putProfile(accounts.bob.token, {
          ...fullProfile(),
          firstName: "Pirate",
          [forged]: accounts.alice.userId,
        }).expect(400);
        expect(response.body.code, forged).toBe("VALIDATION_FAILED");
      }
      expect((await getProfile(accounts.alice.token).expect(200)).body.profile.firstName).not.toBe(
        "Pirate",
      );
    });

    it("identifiants forgés en paramètres et en-têtes : ignorés, le propriétaire reste le compte de la session", async () => {
      await putProfile(accounts.alice.token, fullProfile()).expect(200);
      const response = await request(server())
        .put(
          `/v1/candidate/profile?candidateId=${accounts.alice.userId}&userId=${accounts.alice.userId}`,
        )
        .set("Authorization", `Bearer ${accounts.bob.token}`)
        .set("X-Candidate-Id", accounts.alice.userId)
        .set("X-User-Id", accounts.alice.userId)
        .send({ firstName: "Bob", lastName: "Test", visibility: "VISIBLE" })
        .expect(200);
      expect(response.body.profile.firstName).toBe("Bob");
      const owners = await sql().query<{ user_id: string; first_name: string }>(
        "SELECT user_id, first_name FROM candidate_profiles WHERE user_id = ANY($1) ORDER BY first_name",
        [[accounts.alice.userId, accounts.bob.userId]],
      );
      expect(owners.rows).toEqual([
        { user_id: accounts.alice.userId, first_name: "Alice" },
        { user_id: accounts.bob.userId, first_name: "Bob" },
      ]);
    });

    it("A ne lit jamais le profil de B, et ne peut pas le modifier", async () => {
      await putProfile(accounts.bob.token, {
        firstName: "Bob",
        lastName: "Test",
        visibility: "VISIBLE",
      }).expect(200);
      const alice = await getProfile(accounts.alice.token).expect(200);
      expect(alice.body.profile.firstName).toBe("Alice");
      await putProfile(accounts.alice.token, { ...fullProfile(), firstName: "Alice2" }).expect(200);
      expect((await getProfile(accounts.bob.token).expect(200)).body.profile.firstName).toBe("Bob");
      await request(server())
        .get(`/v1/candidate/profile/${accounts.bob.userId}`)
        .set("Authorization", `Bearer ${accounts.alice.token}`)
        .expect(404);
    });

    it("base : un profil ne peut appartenir qu'à un candidat et ne change jamais de propriétaire", async () => {
      await expect(
        sql().query(
          `INSERT INTO candidate_profiles (user_id, first_name, last_name, visibility) VALUES ($1, 'R', 'T', 'VISIBLE')`,
          [accounts.recruiter.userId],
        ),
      ).rejects.toMatchObject({ code: "23503", constraint: "candidate_profiles_user_fkey" });
      await expect(
        sql().query("UPDATE candidate_profiles SET user_id = $1 WHERE user_id = $2", [
          accounts.carol.userId,
          accounts.bob.userId,
        ]),
      ).rejects.toMatchObject({ code: "23514" });
    });
  });

  describe("OpenAPI", () => {
    it("GET et PUT documentés : Bearer, 200, 401, 403 ; PUT : 400", async () => {
      const document = (await request(server()).get("/openapi.json").expect(200)).body as {
        paths: Record<
          string,
          Record<string, { responses: Record<string, unknown>; security?: unknown }>
        >;
      };
      const operations = document.paths["/v1/candidate/profile"] ?? {};
      for (const method of ["get", "put"]) {
        expect(Object.keys(operations[method]?.responses ?? {}), method).toEqual(
          expect.arrayContaining(["200", "401", "403"]),
        );
        expect(operations[method]?.security, method).toEqual([{ bearer: [] }]);
      }
      expect(operations["put"]?.responses).toHaveProperty("400");
    });
  });
});
