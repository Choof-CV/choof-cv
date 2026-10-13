import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import { createProfileApi } from "./profileApi.ts";
import { isCandidateProfile, isProfileResponse, isSavedProfileResponse } from "./responses.ts";
import type { CandidateProfile } from "./types.ts";

// Profil de TEST uniquement, au format de apps/api/src/candidate-profile/candidate-profile.schemas.ts.
const PROFILE: CandidateProfile = {
  firstName: "Alice",
  lastName: "Test",
  headline: "Titre test",
  city: { id: "c1", code: "TEST_CITY", labelFr: "Ville test", labelAr: "مدينة", regionId: "r1" },
  mobilityRegions: [{ id: "r1", code: "TEST_REGION", labelFr: "Région test", labelAr: "جهة" }],
  availability: "FROM_DATE",
  availableFrom: "2030-01-15",
  workTypes: ["FULL_TIME", "PART_TIME", "INTERNSHIP", "MISSION"],
  visibility: "ON_APPLICATION_ONLY",
  createdAt: "2026-09-28T00:00:00.000Z",
  updatedAt: "2026-09-28T00:00:00.000Z",
};

let reply: { status: number; body: unknown } = { status: 200, body: { profile: null } };
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      response.writeHead(reply.status, { "content-type": "application/json" });
      response.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("profil candidat : réponses de l'API contrôlées", () => {
  it("formes du contrat acceptées : profil complet, sans ville ni disponibilité, pas encore créé", () => {
    assert.equal(isCandidateProfile(PROFILE), true);
    assert.equal(
      isCandidateProfile({ ...PROFILE, headline: null, city: null, availability: null }),
      true,
    );
    assert.equal(isProfileResponse({ profile: null }), true);
    assert.equal(isProfileResponse({ profile: PROFILE }), true);
  });

  it("valeurs hors contrat refusées (type de poste, visibilité, ville sans région)", () => {
    assert.equal(isCandidateProfile({ ...PROFILE, workTypes: ["CDI"] }), false);
    assert.equal(isCandidateProfile({ ...PROFILE, visibility: "PUBLIC" }), false);
    const cityWithoutRegion = {
      id: "c1",
      code: "TEST_CITY",
      labelFr: "Ville test",
      labelAr: "مدينة",
    };
    assert.equal(isCandidateProfile({ ...PROFILE, city: cityWithoutRegion }), false);
    assert.equal(isProfileResponse({}), false);
    // Après un enregistrement, l'API renvoie toujours le profil.
    assert.equal(isSavedProfileResponse({ profile: null }), false);
  });

  it("lecture et enregistrement via le client (serveur local de test, pas l'API réelle)", async () => {
    const api = createProfileApi(createApiClient({ baseUrl }));
    reply = { status: 200, body: { profile: PROFILE } };
    const loaded = await api.get("jeton");
    assert.equal(loaded.ok && loaded.data.profile?.firstName, "Alice");

    reply = { status: 200, body: { profile: { ...PROFILE, workTypes: "FULL_TIME" } } };
    const unexpected = await api.get("jeton");
    assert.deepEqual(!unexpected.ok && unexpected.error, { kind: "parse", status: 200 });

    reply = { status: 200, body: { saved: true } };
    const saved = await api.save("jeton", {
      firstName: "Alice",
      lastName: "Test",
      headline: null,
      cityId: null,
      mobilityRegionIds: [],
      availability: null,
      availableFrom: null,
      workTypes: [],
      visibility: "HIDDEN",
    });
    assert.equal(!saved.ok && saved.error.kind, "parse");
  });

  it("texte FR du service indisponible", () => {
    assert.ok(new Set(flattenKeys(fr)).has("profile.errors.unavailable"));
  });
});
