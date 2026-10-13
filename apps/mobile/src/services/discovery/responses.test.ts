import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { describeRecruiterError } from "../recruiter/recruiter.ts";
import {
  confirmedFavoriteStates,
  EMPTY_DISCOVERY_FILTERS,
  favoriteChangeVersion,
  rememberFavorite,
} from "./discovery.ts";
import { createDiscoveryApi } from "./discoveryApi.ts";
import {
  isCandidateDetailResponse,
  isDiscoveryCandidate,
  isDiscoveryPage,
  isFavoritesPage,
} from "./responses.ts";
import type { DiscoveryCandidate, DiscoveryCandidateDetail } from "./types.ts";

// Réponses de TEST uniquement, au format de apps/api/src/recruiter/recruiter-discovery.schemas.ts.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const REF = (id: string) => ({ id, code: `TEST_${id}`, labelFr: id, labelAr: id });
const ITEM: DiscoveryCandidate = {
  id: ID,
  video: {
    title: "Présentation",
    durationMs: 45_000,
    width: 1080,
    height: 1920,
    occupation: REF("o1"),
    skills: [REF("s1")],
    publishedAt: "2026-09-30T09:00:00.000Z",
  },
  candidate: {
    firstName: "Alice",
    lastName: "Test",
    headline: "Titre test",
    city: { ...REF("c1"), regionId: "r1" },
    mobilityRegions: [REF("r2")],
    availability: "FROM_DATE",
    availableFrom: "2026-11-01",
    workTypes: ["FULL_TIME", "MISSION"],
    experienceYears: 3,
    skills: [REF("s2")],
    languages: [{ language: REF("l1"), level: "FLUENT" }],
    hasPhoto: true,
  },
  isFavorite: false,
};
const DETAIL: DiscoveryCandidateDetail = {
  ...ITEM,
  experiences: [
    {
      jobTitle: "Poste test",
      companyName: null,
      startMonth: "2023-01",
      endMonth: null,
      isCurrent: true,
      description: null,
    },
  ],
  educations: [
    {
      kind: "DEGREE",
      title: "Diplôme test",
      institution: null,
      educationLevel: REF("e1"),
      startYear: 2019,
      endYear: 2022,
    },
  ],
};

// Serveur local de test (pas l'API réelle) : réponse réglée par route.
const routes = new Map<string, { status: number; body: unknown }>();
const received: string[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      const url = request.url ?? "";
      received.push(`${request.method ?? ""} ${url}`);
      const route = routes.get(`${request.method ?? ""} ${url.split("?")[0] ?? ""}`);
      if (route === undefined) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(route.status, { "content-type": "application/json" });
      response.end(route.body === undefined ? "" : JSON.stringify(route.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const api = () => createDiscoveryApi(createApiClient({ baseUrl }));

describe("fil recruteur : réponses de l'API contrôlées", () => {
  it("candidat du fil : informations affichées (métier, ville, compétences, disponibilité, expérience)", () => {
    assert.equal(isDiscoveryCandidate(ITEM), true);
    assert.equal(
      isDiscoveryCandidate({ ...ITEM, video: { ...ITEM.video, occupation: null } }),
      true,
    );
    assert.equal(
      isDiscoveryCandidate({ ...ITEM, candidate: { ...ITEM.candidate, city: null } }),
      true,
    );
  });

  it("forme inattendue refusée (statut, niveau de langue, expérience, favori)", () => {
    const candidate = (patch: Record<string, unknown>) => ({
      ...ITEM,
      candidate: { ...ITEM.candidate, ...patch },
    });
    assert.equal(isDiscoveryCandidate(candidate({ workTypes: ["CDI"] })), false);
    assert.equal(
      isDiscoveryCandidate(candidate({ languages: [{ language: REF("l1"), level: "C1" }] })),
      false,
    );
    assert.equal(isDiscoveryCandidate(candidate({ experienceYears: "3" })), false);
    assert.equal(isDiscoveryCandidate({ ...ITEM, isFavorite: "oui" }), false);
    assert.equal(isDiscoveryCandidate({ ...ITEM, video: null }), false);
  });

  it("profil complet : expériences et formations du contrat", () => {
    assert.equal(isCandidateDetailResponse({ candidate: DETAIL }), true);
    assert.equal(isCandidateDetailResponse({ candidate: ITEM }), false);
    assert.equal(
      isCandidateDetailResponse({
        candidate: { ...DETAIL, educations: [{ ...DETAIL.educations[0], kind: "MOOC" }] },
      }),
      false,
    );
  });

  it("pagination : curseur suivant ou fin de liste ; liste vide acceptée ; curseur vide refusé", () => {
    assert.equal(isDiscoveryPage({ items: [ITEM], nextCursor: "abc" }), true);
    assert.equal(isDiscoveryPage({ items: [], nextCursor: null }), true);
    assert.equal(isDiscoveryPage({ items: [ITEM], nextCursor: "" }), false);
    assert.equal(isDiscoveryPage({ items: [ITEM] }), false);
    assert.equal(isDiscoveryPage({ items: "x", nextCursor: null }), false);
    assert.equal(
      isFavoritesPage({
        items: [{ candidate: ITEM, favoritedAt: "2026-10-01T00:00:00.000Z" }],
        nextCursor: null,
      }),
      true,
    );
    assert.equal(isFavoritesPage({ items: [{ candidate: ITEM }], nextCursor: null }), false);
  });

  it("via le client : page suivante demandée avec le curseur ; réponse invalide → erreur", async () => {
    routes.set("GET /v1/recruiter/candidates", {
      status: 200,
      body: { items: [ITEM], nextCursor: "page2" },
    });
    received.splice(0);
    const first = await api().search("jeton", EMPTY_DISCOVERY_FILTERS);
    assert.equal(first.ok && first.data.nextCursor, "page2");
    await api().search("jeton", EMPTY_DISCOVERY_FILTERS, "page2");
    assert.deepEqual(received, [
      "GET /v1/recruiter/candidates?limit=20",
      "GET /v1/recruiter/candidates?cursor=page2&limit=20",
    ]);

    routes.set("GET /v1/recruiter/candidates", { status: 200, body: { items: [{ id: ID }] } });
    const invalid = await api().search("jeton", EMPTY_DISCOVERY_FILTERS);
    assert.deepEqual(!invalid.ok && invalid.error, { kind: "parse", status: 200 });
  });

  it("favori : ajout confirmé par l'API, sinon erreur (jamais de faux succès)", async () => {
    routes.set(`POST /v1/recruiter/candidates/${ID}/favorite`, {
      status: 201,
      body: { favorite: { videoCvId: ID, createdAt: "2026-10-04T00:00:00.000Z" } },
    });
    assert.equal((await api().addFavorite("jeton", ID)).ok, true);
    routes.set(`POST /v1/recruiter/candidates/${ID}/favorite`, { status: 200, body: {} });
    assert.equal((await api().addFavorite("jeton", ID)).ok, false);
  });
});

describe("favoris : état confirmé partagé entre écrans", () => {
  it("dernier état confirmé par candidat ; chaque changement est signalé", () => {
    const before = favoriteChangeVersion();
    rememberFavorite("v1", true);
    rememberFavorite("v2", true);
    rememberFavorite("v1", false);
    assert.equal(favoriteChangeVersion(), before + 3);
    const states = confirmedFavoriteStates();
    assert.equal(states["v1"], false);
    assert.equal(states["v2"], true);
  });
});

describe("espace recruteur : erreurs de l'API", () => {
  const http = (status: number, errors: { path: string; code: string }[] = []): ApiError => ({
    kind: "http",
    status,
    problem: { type: "urn:x", title: "x", status, code: "X", errors },
  });

  it("chaque situation a son message", () => {
    const cases: [ApiError, string][] = [
      [http(409, [{ path: "company", code: "required" }]), "recruiter.errors.companyRequired"],
      [http(403), "recruiter.errors.forbidden"],
      [http(404), "recruiter.errors.notFound"],
      [http(429), "recruiter.errors.tooManyRequests"],
      [http(400, [{ path: "cursor", code: "custom" }]), "recruiter.errors.listOutdated"],
      [http(400, [{ path: "skillIds", code: "too_big" }]), "recruiter.errors.invalidForm"],
      [http(500), "recruiter.errors.unavailable"],
      [http(502), "recruiter.errors.unavailable"],
      [http(504), "recruiter.errors.unavailable"],
      [http(503), "recruiter.errors.storageUnavailable"],
      [{ kind: "network", message: "x" }, "recruiter.errors.network"],
      [{ kind: "parse", status: 200 }, "recruiter.errors.unexpected"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeRecruiterError(error).key, key, JSON.stringify(error));
    }
  });

  it("session expirée : retour à la connexion", () => {
    assert.deepEqual(describeRecruiterError(http(401)), {
      key: "recruiter.errors.sessionExpired",
      sessionExpired: true,
    });
  });

  it("textes FR", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "recruiter.errors.forbidden",
      "recruiter.errors.tooManyRequests",
      "recruiter.errors.listOutdated",
      "recruiter.errors.unavailable",
      "discovery.profileUnavailable",
      "discovery.profileUnavailableHint",
      "discovery.backToFeed",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
