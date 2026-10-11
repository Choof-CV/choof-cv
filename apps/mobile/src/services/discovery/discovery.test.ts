import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { ar } from "../../i18n/resources/ar.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import { describeRecruiterError } from "../recruiter/recruiter.ts";
import {
  activeDiscoveryFilterCount,
  availableByError,
  discoveryParams,
  EMPTY_DISCOVERY_FILTERS,
  formatClock,
  mainSkills,
  MAX_SKILL_FILTERS,
  videoState,
  withFavorite,
} from "./discovery.ts";
import { createDiscoveryApi } from "./discoveryApi.ts";
import { type DiscoveryCandidate, EXPERIENCE_FILTERS } from "./types.ts";

// Réponses de TEST uniquement.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const OTHER = "1c7a1f6e-2222-4333-8444-a55566667777";
const REF = (id: string, code = "C") => ({ id, code, labelFr: code, labelAr: code });
const ITEM: DiscoveryCandidate = {
  id: ID,
  video: {
    title: "Présentation",
    durationMs: 45_000,
    width: 1080,
    height: 1920,
    occupation: null,
    skills: [REF("s1", "S1"), REF("s2", "S2")],
    publishedAt: "2026-09-30T09:00:00.000Z",
  },
  candidate: {
    firstName: "Alice",
    lastName: "Test",
    headline: null,
    city: null,
    mobilityRegions: [],
    availability: "IMMEDIATE",
    availableFrom: null,
    workTypes: [],
    experienceYears: 3,
    skills: [REF("s2", "S2"), REF("s3", "S3"), REF("s4", "S4")],
    languages: [],
    hasPhoto: false,
  },
  isFavorite: false,
};

const received: { method: string; url: string; authorization?: string; body: string }[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        url: request.url ?? "",
        authorization: request.headers.authorization,
        body: raw,
      });
      if (request.headers.authorization === "Bearer expire") {
        response.writeHead(401, { "content-type": "application/problem+json" });
        response.end(JSON.stringify({ type: "x", title: "x", status: 401, code: "UNAUTHORIZED" }));
        return;
      }
      if (request.method === "DELETE") {
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ items: [], nextCursor: null }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("fil de découverte : client API", () => {
  it("routes, méthodes, jeton ; aucun identifiant de compte, d'entreprise ou de recruteur", async () => {
    const api = createDiscoveryApi(createApiClient({ baseUrl }));
    await api.search("jeton", EMPTY_DISCOVERY_FILTERS);
    await api.search("jeton", EMPTY_DISCOVERY_FILTERS, "suite");
    await api.detail("jeton", ID);
    await api.addFavorite("jeton", ID);
    await api.removeFavorite("jeton", ID);
    await api.favorites("jeton", "c");
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        "GET /v1/recruiter/candidates?limit=20",
        "GET /v1/recruiter/candidates?cursor=suite&limit=20",
        `GET /v1/recruiter/candidates/${ID}`,
        `POST /v1/recruiter/candidates/${ID}/favorite`,
        `DELETE /v1/recruiter/candidates/${ID}/favorite`,
        "GET /v1/recruiter/candidate-favorites?cursor=c&limit=20",
      ],
    );
    assert.ok(calls.every((call) => call.authorization === "Bearer jeton"));
    for (const call of calls) {
      for (const key of ["candidateId", "companyId", "recruiterId", "userId"]) {
        assert.equal(call.url.includes(key) || call.body.includes(key), false, key);
      }
    }
    assert.equal(api.mediaUrl(ID, "video"), `${baseUrl}/v1/recruiter/candidates/${ID}/video`);
    assert.equal(api.mediaUrl(ID, "photo"), `${baseUrl}/v1/recruiter/candidates/${ID}/photo`);
  });

  it("lecture : streaming adaptatif (HLS) s'il existe, sinon fichier progressif", () => {
    const api = createDiscoveryApi(createApiClient({ baseUrl }));
    assert.equal(
      api.playbackUrl({ id: ID, video: { hasStream: true } }),
      `${baseUrl}/v1/recruiter/candidates/${ID}/video/stream.m3u8`,
    );
    for (const video of [{ hasStream: false }, {}]) {
      assert.equal(
        api.playbackUrl({ id: ID, video }),
        `${baseUrl}/v1/recruiter/candidates/${ID}/video`,
      );
    }
  });

  it("tous les filtres encodés ; compétences séparées par des virgules", async () => {
    const api = createDiscoveryApi(createApiClient({ baseUrl }));
    await api.search("jeton", {
      q: " Développeuse ",
      occupation: REF(ID),
      skills: [REF(ID), REF(OTHER)],
      city: { ...REF(OTHER), regionId: ID },
      region: REF(ID),
      experience: "3",
      immediateOnly: true,
      availableBy: "2027-01-31",
      workType: "FULL_TIME",
      language: REF(OTHER),
      languageMinLevel: "FLUENT",
      educationLevelId: ID,
    });
    const [call] = received.splice(0);
    assert.equal(
      call?.url,
      `/v1/recruiter/candidates?q=D%C3%A9veloppeuse&occupationId=${ID}&skillIds=${ID}%2C${OTHER}` +
        `&cityId=${OTHER}&regionId=${ID}&minExperienceYears=3&immediateOnly=true&availableBy=2027-01-31` +
        `&workType=FULL_TIME&languageId=${OTHER}&languageMinLevel=FLUENT&educationLevelId=${ID}&limit=20`,
    );
  });

  it("session expirée : message et retour à la connexion", async () => {
    const api = createDiscoveryApi(createApiClient({ baseUrl }));
    const expired = await api.search("expire", EMPTY_DISCOVERY_FILTERS);
    assert.deepEqual(!expired.ok && describeRecruiterError(expired.error), {
      key: "recruiter.errors.sessionExpired",
      sessionExpired: true,
    });
    received.splice(0);
  });
});

it("includeSeen is opt-in and retained on subsequent pages", async () => {
  const api = createDiscoveryApi(createApiClient({ baseUrl }));
  const before = received.length;
  await api.search("jeton", { ...EMPTY_DISCOVERY_FILTERS, includeSeen: true });
  await api.search("jeton", { ...EMPTY_DISCOVERY_FILTERS, includeSeen: true }, "suite");
  const calls = received.slice(before);
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[1]?.url ?? "", baseUrl).searchParams.get("cursor"), "suite");
  for (const call of calls) {
    const url = new URL(call.url, baseUrl);
    assert.equal(url.searchParams.get("includeSeen"), "true");
    assert.equal(call.authorization, "Bearer jeton");
  }
  assert.equal(discoveryParams(EMPTY_DISCOVERY_FILTERS).includeSeen, undefined);
  assert.equal(
    discoveryParams({ ...EMPTY_DISCOVERY_FILTERS, includeSeen: false }).includeSeen,
    undefined,
  );
});

describe("fil de découverte : règles de l'interface", () => {
  it("paramètres : débutant = au plus 0 an ; niveau de langue sans langue ignoré ; date invalide ignorée", () => {
    assert.deepEqual(discoveryParams({ ...EMPTY_DISCOVERY_FILTERS, experience: "beginner" }), {
      ...discoveryParams(EMPTY_DISCOVERY_FILTERS),
      maxExperienceYears: 0,
    });
    assert.equal(
      discoveryParams({ ...EMPTY_DISCOVERY_FILTERS, languageMinLevel: "FLUENT" }).languageMinLevel,
      undefined,
    );
    assert.equal(
      discoveryParams({ ...EMPTY_DISCOVERY_FILTERS, availableBy: "2026-02-30" }).availableBy,
      undefined,
    );
    assert.equal(discoveryParams({ ...EMPTY_DISCOVERY_FILTERS, q: "a" }).q, undefined);
    assert.equal(availableByError("2026-02-30"), true);
    assert.equal(availableByError(""), false);
    assert.equal(availableByError("2026-10-01"), false);
    assert.deepEqual([...EXPERIENCE_FILTERS], ["beginner", "1", "3", "5", "10"]);
    const many = Array.from({ length: 7 }, (_, index) => REF(`id${String(index)}`));
    assert.equal(
      discoveryParams({ ...EMPTY_DISCOVERY_FILTERS, skills: many }).skillIds?.split(",").length,
      MAX_SKILL_FILTERS,
    );
  });

  it("critères actifs comptés (hors mot-clé)", () => {
    assert.equal(activeDiscoveryFilterCount(EMPTY_DISCOVERY_FILTERS), 0);
    assert.equal(activeDiscoveryFilterCount({ ...EMPTY_DISCOVERY_FILTERS, q: "react" }), 0);
    assert.equal(
      activeDiscoveryFilterCount({
        ...EMPTY_DISCOVERY_FILTERS,
        skills: [REF(ID)],
        immediateOnly: true,
        workType: "MISSION",
      }),
      3,
    );
  });

  it("fil vertical : lecture de la vidéo à l'écran, préchargement de la suivante seulement", () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((index) => videoState(index, 2)),
      ["idle", "idle", "play", "preload", "idle"],
    );
  });

  it("informations principales : 3 compétences sans doublon ; favori mis à jour dans la liste", () => {
    assert.deepEqual(
      mainSkills(ITEM).map((skill) => skill.code),
      ["S1", "S2", "S3"],
    );
    const updated = withFavorite([ITEM, { ...ITEM, id: OTHER }], ID, true);
    assert.deepEqual(
      updated.map((item) => item.isFavorite),
      [true, false],
    );
  });

  it("textes FR du fil et de l'onglet ; catalogue AR complet", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "navigation.tabs.discover",
      "navigation.recruiterCandidateDetail",
      "navigation.recruiterCandidateFavorites",
      "discovery.emptyFeed",
      "discovery.save",
      "discovery.saved",
      "discovery.filters.unavailable",
    ]) {
      assert.ok(keys.has(key), key);
    }
    assert.deepEqual(flattenKeys(ar.discovery), flattenKeys(fr.discovery));
  });
});

describe("formatClock (temps de lecture du fil)", () => {
  it("minutes:secondes, secondes sur deux chiffres", () => {
    assert.equal(formatClock(0), "0:00");
    assert.equal(formatClock(7.9), "0:07");
    assert.equal(formatClock(59), "0:59");
    assert.equal(formatClock(60), "1:00");
    assert.equal(formatClock(125), "2:05");
  });

  it("valeur absente ou invalide : 0:00", () => {
    assert.equal(formatClock(-3), "0:00");
    assert.equal(formatClock(Number.NaN), "0:00");
    assert.equal(formatClock(Number.POSITIVE_INFINITY), "0:00");
  });
});
