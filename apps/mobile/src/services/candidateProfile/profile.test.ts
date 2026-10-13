import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { referentialLabel } from "../referentials/label.ts";
import { describeProfileError } from "./errors.ts";
import {
  EMPTY_FORM,
  formFromProfile,
  type ProfileForm,
  toProfileInput,
  validateProfileForm,
} from "./form.ts";
import { createProfileApi } from "./profileApi.ts";
import type { CandidateProfile } from "./types.ts";

// Valeurs de TEST uniquement.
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
  mobilityRegions: [
    { id: "r1", code: "TEST_REGION", labelFr: "Région test", labelAr: "جهة تجريبية" },
  ],
  availability: "FROM_DATE",
  availableFrom: "2030-01-15",
  workTypes: ["FULL_TIME"],
  visibility: "ON_APPLICATION_ONLY",
  createdAt: "2026-09-28T00:00:00.000Z",
  updatedAt: "2026-09-28T00:00:00.000Z",
};

const received: { method: string; url: string; authorization?: string; body: unknown }[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        url: request.url ?? "",
        authorization: request.headers.authorization,
        body: raw === "" ? undefined : JSON.parse(raw),
      });
      if (request.headers.authorization === "Bearer expire") {
        response.writeHead(401, { "content-type": "application/problem+json" });
        response.end(
          JSON.stringify({ type: "x", title: "Unauthorized", status: 401, code: "UNAUTHORIZED" }),
        );
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ profile: request.method === "GET" ? null : PROFILE }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("client du profil (/v1/candidate/profile)", () => {
  it("récupération : GET avec le jeton de session ; profil absent → null", async () => {
    const result = await createProfileApi(createApiClient({ baseUrl })).get("jeton");
    assert.equal(result.ok && result.data.profile, null);
    assert.deepEqual(
      received.splice(0).map((r) => [r.method, r.url, r.authorization]),
      [["GET", "/v1/candidate/profile", "Bearer jeton"]],
    );
  });

  it("sauvegarde : PUT du corps complet, sans aucun identifiant de propriétaire", async () => {
    const input = toProfileInput({
      ...formFromProfile(PROFILE),
      visibility: "ON_APPLICATION_ONLY",
    });
    const result = await createProfileApi(createApiClient({ baseUrl })).save("jeton", input);
    assert.equal(result.ok && result.data.profile.firstName, "Alice");
    const [call] = received.splice(0);
    assert.equal(call?.method, "PUT");
    assert.deepEqual(call?.body, {
      firstName: "Alice",
      lastName: "Test",
      headline: "Titre test",
      cityId: "c1",
      mobilityRegionIds: ["r1"],
      availability: "FROM_DATE",
      availableFrom: "2030-01-15",
      workTypes: ["FULL_TIME"],
      visibility: "ON_APPLICATION_ONLY",
    });
    for (const forbidden of ["candidateId", "userId", "ownerId", "profileOwnerId"]) {
      assert.equal(forbidden in (call?.body as object), false, forbidden);
    }
  });

  it("session expirée : erreur 401 signalée comme telle (retour à la connexion)", async () => {
    const result = await createProfileApi(createApiClient({ baseUrl })).get("expire");
    assert.equal(result.ok, false);
    const view = !result.ok ? describeProfileError(result.error) : null;
    assert.deepEqual(view, {
      key: "profile.errors.sessionExpired",
      fields: {},
      sessionExpired: true,
    });
    received.splice(0);
  });
});

describe("formulaire du profil", () => {
  const TODAY = "2026-09-28";
  const valid: ProfileForm = { ...formFromProfile(PROFILE) };

  it("profil existant ↔ formulaire ↔ corps : aller-retour sans perte", () => {
    assert.deepEqual(formFromProfile(null), EMPTY_FORM);
    assert.equal(toProfileInput({ ...valid, visibility: "HIDDEN" }).visibility, "HIDDEN");
  });

  it("nettoyage : espaces retirés, titre vide → null, date seulement pour « à partir de »", () => {
    const input = toProfileInput({
      ...valid,
      firstName: "  Alice ",
      headline: "   ",
      availability: "IMMEDIATE",
      availableFrom: "2030-01-15",
      visibility: "VISIBLE",
    });
    assert.equal(input.firstName, "Alice");
    assert.equal(input.headline, null);
    assert.equal(input.availableFrom, null);
  });

  it("validation : champs obligatoires, longueurs, visibilité", () => {
    assert.deepEqual(validateProfileForm(valid, TODAY), {});
    const errors = validateProfileForm(
      { ...EMPTY_FORM, lastName: "x".repeat(101), headline: "x".repeat(121) },
      TODAY,
    );
    assert.deepEqual(errors, {
      firstName: "profile.errors.nameRequired",
      lastName: "profile.errors.nameTooLong",
      headline: "profile.errors.headlineTooLong",
      visibility: "profile.errors.visibilityRequired",
    });
    assert.equal(
      validateProfileForm({ ...valid, firstName: "A\nB" }, TODAY).firstName,
      "profile.errors.textInvalid",
    );
  });

  it("validation de la disponibilité : date requise, réelle, non passée", () => {
    const check = (availableFrom: string) =>
      validateProfileForm({ ...valid, availability: "FROM_DATE", availableFrom }, TODAY)
        .availableFrom;
    assert.equal(check(""), "profile.errors.dateRequired");
    assert.equal(check("15/01/2030"), "profile.errors.dateInvalid");
    assert.equal(check("2030-02-30"), "profile.errors.dateInvalid");
    assert.equal(check("2026-09-27"), "profile.errors.dateInPast");
    assert.equal(check(TODAY), undefined);
  });
});

describe("erreurs de l'API → messages", () => {
  const http = (errors: { path: string; code: string }[]): ApiError => ({
    kind: "http",
    status: 400,
    problem: { type: "x", title: "Bad Request", status: 400, code: "VALIDATION_FAILED", errors },
  });

  it("validation serveur : erreur par champ, d'après le chemin et le code", () => {
    const view = describeProfileError(
      http([
        { path: "cityId", code: "unknown_or_inactive" },
        { path: "mobilityRegionIds.1", code: "unknown_or_inactive" },
        { path: "availableFrom", code: "date_in_past" },
        { path: "lastName", code: "too_big" },
        { path: "candidateId", code: "unrecognized_keys" },
      ]),
    );
    assert.equal(view.key, "profile.errors.invalidForm");
    assert.deepEqual(view.fields, {
      cityId: "profile.errors.cityUnavailable",
      mobilityRegionIds: "profile.errors.regionUnavailable",
      availableFrom: "profile.errors.dateInPast",
      lastName: "profile.errors.nameTooLong",
    });
  });

  it("réseau, délai, réponse inattendue", () => {
    assert.equal(
      describeProfileError({ kind: "network", message: "x" }).key,
      "profile.errors.network",
    );
    assert.equal(
      describeProfileError({ kind: "timeout", timeoutMs: 1 }).key,
      "profile.errors.timeout",
    );
    // API indisponible (500, 503, 502/504 d'un relais) : message distinct, un nouvel essai a du sens.
    for (const status of [500, 502, 503, 504]) {
      assert.equal(
        describeProfileError({ kind: "http", status }).key,
        "profile.errors.unavailable",
      );
    }
    assert.equal(
      describeProfileError({ kind: "http", status: 404 }).key,
      "profile.errors.unexpected",
    );
    assert.equal(
      describeProfileError({ kind: "parse", status: 200 }).key,
      "profile.errors.unexpected",
    );
  });
});

describe("FR / AR", () => {
  it("toutes les clés d'erreur du profil existent dans le catalogue français", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "profile.errors.cityUnavailable",
      "profile.errors.regionUnavailable",
      "profile.errors.dateInPast",
      "profile.errors.sessionExpired",
      "profile.visibility.ON_APPLICATION_ONLY",
      "profile.workTypes.INTERNSHIP",
      "profile.availability.FROM_DATE",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });

  it("libellés des référentiels : arabe en interface arabe, français sinon", () => {
    assert.equal(
      referentialLabel(PROFILE.city ?? { labelFr: "", labelAr: "" }, "ar"),
      "مدينة تجريبية",
    );
    assert.equal(
      referentialLabel(PROFILE.mobilityRegions[0] ?? { labelFr: "", labelAr: "" }, "fr"),
      "Région test",
    );
  });
});
