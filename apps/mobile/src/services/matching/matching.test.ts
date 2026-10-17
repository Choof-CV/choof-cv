import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { EMPTY_DISCOVERY_FILTERS } from "../discovery/discovery.ts";
import type { DiscoveryCandidate } from "../discovery/types.ts";
import { describeJobsError } from "../jobs/jobs.ts";
import { isJobDetailResponse } from "../jobs/responses.ts";
import type { JobSummary } from "../jobs/types.ts";
import {
  describeRecruiterError,
  jobFormFromJob,
  toJobInput,
  validateJobForm,
} from "../recruiter/recruiter.ts";
import {
  formatPoints,
  MATCH_CODES,
  mainReasons,
  matchCode,
  missingDataNote,
  reasonParams,
  scoreTone,
} from "./matching.ts";
import { createMatchingApi } from "./matchingApi.ts";
import { isMatch } from "./responses.ts";
import { type Match, MATCH_CRITERIA } from "./types.ts";

// Réponses de TEST uniquement, au format de apps/api/src/matching/matching.schemas.ts (Lot 8).
const REF = (id: string) => ({ id, code: `TEST_${id}`, labelFr: id, labelAr: id });

/**
 * Score d'une offre qui précise compétences, métier et ville mais pas l'expérience, la date de prise de poste ni
 * langues et formation : ces 3 critères comptent pour la MOITIÉ de leurs points (règle convenue) ; la ville du
 * candidat est absente : 0 ; pondérations du CDC inchangées (somme 100, jamais redistribuées).
 */
const MATCH: Match = {
  score: 48,
  components: [
    {
      criterion: "skills",
      weight: 30,
      ratio: 0.6667,
      points: 20,
      status: "PARTIAL",
      code: "SKILLS_SOME",
      details: { matched: 1, total: 2 },
    },
    {
      criterion: "occupation",
      weight: 20,
      ratio: 0.5,
      points: 10,
      status: "PARTIAL",
      code: "OCCUPATION_SAME_FAMILY",
      details: {},
    },
    {
      criterion: "location",
      weight: 15,
      ratio: 0,
      points: 0,
      status: "PROFILE_INCOMPLETE",
      code: "PROFILE_INCOMPLETE",
      details: {},
    },
    {
      criterion: "experience",
      weight: 15,
      ratio: 0.5,
      points: 7.5,
      status: "NOT_SPECIFIED",
      code: "NOT_SPECIFIED",
      details: {},
    },
    {
      criterion: "availability",
      weight: 10,
      ratio: 0.5,
      points: 5,
      status: "NOT_SPECIFIED",
      code: "NOT_SPECIFIED",
      details: {},
    },
    {
      criterion: "languagesEducation",
      weight: 10,
      ratio: 0.5,
      points: 5,
      status: "NOT_SPECIFIED",
      code: "NOT_SPECIFIED",
      details: {},
    },
  ],
  reasons: [
    { kind: "STRENGTH", criterion: "skills", code: "SKILLS_SOME", points: 20, lost: 10 },
    {
      kind: "STRENGTH",
      criterion: "occupation",
      code: "OCCUPATION_SAME_FAMILY",
      points: 10,
      lost: 10,
    },
    { kind: "GAP", criterion: "location", code: "PROFILE_INCOMPLETE", points: 0, lost: 15 },
    { kind: "GAP", criterion: "skills", code: "SKILLS_SOME", points: 20, lost: 10 },
  ],
  weightsVersion: 1,
  engineVersion: 1,
  computedAt: "2026-10-04T10:00:00.000Z",
};

const JOB: JobSummary = {
  id: "job-1",
  title: "Offre test",
  company: { id: "co", name: "Entreprise test" },
  city: null,
  contractType: null,
  minExperienceYears: null,
  remotePossible: false,
  requiresMobility: false,
  publishedAt: "2026-10-01T00:00:00.000Z",
  closesAt: null,
  availability: "OPEN",
  isFavorite: false,
  application: null,
};

const CANDIDATE: DiscoveryCandidate = {
  id: "video-1",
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
    headline: null,
    city: null,
    mobilityRegions: [],
    availability: null,
    availableFrom: null,
    workTypes: [],
    experienceYears: 0,
    skills: [],
    languages: [],
    hasPhoto: false,
  },
  isFavorite: false,
};

let reply: { status: number; body: unknown } = { status: 200, body: {} };
const received: string[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      received.push(
        `${request.method ?? ""} ${request.url ?? ""} ${request.headers.authorization ?? ""}`,
      );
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

describe("matching : réponses de l'API contrôlées", () => {
  it("score de 0 à 100, 6 critères du §8 dans l'ordre du CDC, statuts et bornes connus", () => {
    assert.equal(isMatch(MATCH), true);
    assert.equal(isMatch({ ...MATCH, score: 0 }), true);
    assert.equal(isMatch({ ...MATCH, score: 100 }), true);
    assert.equal(isMatch({ ...MATCH, score: 101 }), false);
    assert.equal(isMatch({ ...MATCH, score: 47.5 }), false);
    assert.equal(isMatch({ ...MATCH, components: MATCH.components.slice(1) }), false);
    assert.equal(isMatch({ ...MATCH, components: [...MATCH.components].reverse() }), false);
    const bad = (patch: Record<string, unknown>) =>
      isMatch({
        ...MATCH,
        components: [{ ...MATCH.components[0], ...patch }, ...MATCH.components.slice(1)],
      });
    assert.equal(bad({ status: "HIDDEN" }), false);
    assert.equal(bad({ points: 31 }), false);
    assert.equal(bad({ ratio: 1.2 }), false);
    assert.equal(bad({ details: null }), false);
    assert.equal(
      isMatch({
        ...MATCH,
        reasons: [{ kind: "BONUS", criterion: "skills", code: "x", points: 1, lost: 0 }],
      }),
      false,
    );
  });

  it("offre : date de prise de poste et niveau de formation exigés dans le détail (Lot 8)", () => {
    const job = {
      ...JOB,
      description: "Description",
      missions: null,
      occupation: null,
      sector: null,
      startDate: "2027-03-01",
      educationLevel: REF("bac3"),
      skills: [],
      languages: [],
    };
    assert.equal(isJobDetailResponse({ job }), true);
    assert.equal(
      isJobDetailResponse({ job: { ...job, startDate: null, educationLevel: null } }),
      true,
    );
    const withoutStart: Record<string, unknown> = { ...job };
    delete withoutStart["startDate"];
    assert.equal(isJobDetailResponse({ job: withoutStart }), false);
    assert.equal(isJobDetailResponse({ job: { ...job, educationLevel: "bac3" } }), false);
  });
});

describe("matching : client API (serveur local de test)", () => {
  const api = () => createMatchingApi(createApiClient({ baseUrl }));

  it("recommandations, explication d'une offre : jeton de la session, aucun identifiant de candidat", async () => {
    received.splice(0);
    reply = { status: 200, body: { items: [{ job: JOB, match: MATCH }], nextCursor: "c2" } };
    const page = await api().recommendations("jeton", null);
    assert.equal(page.ok && page.data.items[0]?.match.score, 48);
    await api().recommendations("jeton", "c2");
    reply = { status: 200, body: { match: MATCH } };
    const one = await api().jobMatch("jeton", "job-1");
    assert.equal(one.ok && one.data.match.components.length, 6);
    assert.deepEqual(received, [
      "GET /v1/candidate/recommendations?limit=20 Bearer jeton",
      "GET /v1/candidate/recommendations?cursor=c2&limit=20 Bearer jeton",
      "GET /v1/candidate/jobs/job-1/match Bearer jeton",
    ]);
  });

  it("fil classé par meilleure correspondance : offre proposée, aucune offre ouverte, forme contrôlée", async () => {
    received.splice(0);
    reply = {
      status: 200,
      body: {
        basis: "OPEN_OFFERS",
        items: [
          { candidate: CANDIDATE, match: MATCH, offer: { id: "job-1", title: "Commercial" } },
        ],
        nextCursor: null,
      },
    };
    const page = await api().bestCandidates("jeton", EMPTY_DISCOVERY_FILTERS);
    assert.deepEqual(
      page.ok && page.data.items.map((item) => [item.offer?.title, item.match.score]),
      [["Commercial", 48]],
    );
    assert.deepEqual(received, ["GET /v1/recruiter/matching/candidates?limit=20 Bearer jeton"]);
    // Sans offre ouverte : classement par le profil de l'entreprise, sans offre proposée.
    reply = {
      status: 200,
      body: {
        basis: "COMPANY_PROFILE",
        items: [{ candidate: CANDIDATE, match: MATCH, offer: null }],
        nextCursor: null,
      },
    };
    const profile = await api().bestCandidates("jeton", EMPTY_DISCOVERY_FILTERS);
    assert.equal(profile.ok && profile.data.items[0]?.offer, null);
    reply = { status: 200, body: { basis: "NO_OPEN_OFFER", items: [], nextCursor: null } };
    const empty = await api().bestCandidates("jeton", EMPTY_DISCOVERY_FILTERS);
    assert.equal(empty.ok && empty.data.basis, "NO_OPEN_OFFER");
    // Offre proposée absente ou base inconnue (ex. popularité) : erreur `parse`.
    reply = {
      status: 200,
      body: {
        basis: "OPEN_OFFERS",
        items: [{ candidate: CANDIDATE, match: MATCH }],
        nextCursor: null,
      },
    };
    assert.equal((await api().bestCandidates("jeton", EMPTY_DISCOVERY_FILTERS)).ok, false);
    reply = { status: 200, body: { basis: "POPULAR", items: [], nextCursor: null } };
    assert.equal((await api().bestCandidates("jeton", EMPTY_DISCOVERY_FILTERS)).ok, false);
  });

  it("tri par pertinence : offre choisie et filtres du fil ; score 0 conservé ; score d'une candidature", async () => {
    received.splice(0);
    const zero: Match = {
      ...MATCH,
      score: 0,
      components: MATCH.components.map((item) => ({
        ...item,
        ratio: 0,
        points: 0,
        status: "NO_MATCH",
      })),
      reasons: [],
    };
    reply = {
      status: 200,
      body: {
        items: [
          { candidate: CANDIDATE, match: MATCH },
          { candidate: { ...CANDIDATE, id: "video-2" }, match: zero },
        ],
        nextCursor: null,
      },
    };
    const page = await api().relevantCandidates("jeton", "job-1", {
      ...EMPTY_DISCOVERY_FILTERS,
      city: { ...REF("c1"), regionId: "r1" },
    });
    assert.deepEqual(page.ok && page.data.items.map((item) => item.match.score), [48, 0]);
    reply = { status: 200, body: { match: MATCH } };
    await api().applicationMatch("jeton", "app-1");
    assert.deepEqual(received, [
      "GET /v1/recruiter/jobs/job-1/candidates?cityId=c1&limit=20 Bearer jeton",
      "GET /v1/recruiter/applications/app-1/match Bearer jeton",
    ]);
  });

  it("réponse 2xx inattendue : erreur `parse`, jamais un score douteux", async () => {
    reply = { status: 200, body: { match: { ...MATCH, score: "48" } } };
    assert.equal((await api().jobMatch("jeton", "job-1")).ok, false);
    reply = { status: 200, body: { items: [{ job: JOB }], nextCursor: null } };
    const page = await api().recommendations("jeton");
    assert.deepEqual(!page.ok && page.error, { kind: "parse", status: 200 });
  });

  it("erreurs de l'API → messages (401, 403 restreinte, 404, 409, 429, 5xx)", () => {
    const http = (status: number, errors: { path: string; code: string }[] = []): ApiError => ({
      kind: "http",
      status,
      problem: { type: "x", title: "x", status, code: "X", errors },
    });
    assert.equal(describeJobsError(http(401)).sessionExpired, true);
    assert.equal(
      describeJobsError(http(409, [{ path: "profile", code: "required" }])).key,
      "jobs.errors.profileRequired",
    );
    assert.equal(describeJobsError(http(429)).key, "jobs.errors.tooManyRequests");
    assert.equal(describeJobsError(http(500)).key, "jobs.errors.unavailable");
    assert.equal(
      describeRecruiterError(http(403, [{ path: "company", code: "restricted" }])).key,
      "recruiter.errors.companyRestricted",
    );
    assert.equal(describeRecruiterError(http(404)).key, "recruiter.errors.notFound");
    assert.equal(
      describeRecruiterError(http(409, [{ path: "company", code: "required" }])).key,
      "recruiter.errors.companyRequired",
    );
    assert.equal(
      describeRecruiterError(http(400, [{ path: "cursor", code: "custom" }])).key,
      "recruiter.errors.listOutdated",
    );
  });
});

describe("matching : présentation du score (aucun recalcul)", () => {
  it("règle des données manquantes : offre muette → moitié des points ; profil vide → 0 ; poids inchangés", () => {
    const notes = MATCH.components.map((item) => missingDataNote(item));
    assert.deepEqual(notes, [
      null,
      null,
      "matching.missing.profile",
      "matching.missing.offer",
      "matching.missing.offer",
      "matching.missing.offer",
    ]);
    for (const item of MATCH.components.filter(
      (component) => component.status === "NOT_SPECIFIED",
    )) {
      assert.equal(item.points, item.weight / 2);
    }
    // Pondérations affichées : celles de l'API, somme 100 (jamais redistribuées par l'application).
    assert.equal(
      MATCH.components.reduce((sum, item) => sum + item.weight, 0),
      100,
    );
    assert.deepEqual(
      MATCH.components.map((item) => item.criterion),
      [...MATCH_CRITERIA],
    );
  });

  it("raisons principales : 2 points forts puis 1 écart, dans l'ordre de l'API", () => {
    assert.deepEqual(
      mainReasons(MATCH).map((reason) => `${reason.kind}:${reason.criterion}`),
      ["STRENGTH:skills", "STRENGTH:occupation", "GAP:location"],
    );
    assert.deepEqual(mainReasons({ reasons: [] }), []);
  });

  it("score, points et précisions", () => {
    assert.deepEqual(
      [scoreTone(100), scoreTone(75), scoreTone(50), scoreTone(25), scoreTone(0)],
      ["success", "success", "primary", "warning", "neutral"],
    );
    assert.deepEqual(
      [formatPoints(7.5), formatPoints(3.33), formatPoints(12), formatPoints(0)],
      ["7,5", "3,3", "12", "0"],
    );
    assert.deepEqual(reasonParams({ details: { distanceKm: 23, label: "x", years: 2 } }), {
      distanceKm: 23,
      years: 2,
    });
    assert.deepEqual(reasonParams(undefined), {});
    assert.equal(matchCode("SAME_CITY"), "SAME_CITY");
    assert.equal(matchCode("NOUVELLE_REGLE"), "UNKNOWN");
  });

  it("textes FR : 6 critères, chaque raison connue, notes des données manquantes, fil et tri", () => {
    const keys = new Set(flattenKeys(fr));
    for (const criterion of MATCH_CRITERIA)
      assert.ok(keys.has(`matching.criteria.${criterion}`), criterion);
    for (const code of [...MATCH_CODES, "UNKNOWN"])
      assert.ok(keys.has(`matching.codes.${code}`), code);
    for (const key of [
      "matching.missing.offer",
      "matching.missing.profile",
      "matching.feed.recommended",
      "matching.relevance.allVisible",
      "jobs.detail.startDate",
      "jobs.detail.educationLevel",
      "recruiter.editor.startDate",
      "recruiter.editor.educationLevel",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});

describe("offre : critères du matching dans le formulaire du recruteur", () => {
  it("date de prise de poste et niveau de formation : relus, envoyés, vides → null", () => {
    const form = jobFormFromJob(null);
    assert.equal(form.startDate, "");
    assert.equal(form.educationLevelId, null);
    const input = toJobInput({ ...form, title: "x", description: "y" });
    assert.equal(input.startDate, null);
    assert.equal(input.educationLevelId, null);
    const filled = toJobInput({
      ...form,
      title: "x",
      description: "y",
      startDate: " 2027-03-01 ",
      educationLevelId: "bac3",
    });
    assert.deepEqual([filled.startDate, filled.educationLevelId], ["2027-03-01", "bac3"]);
  });

  it("date impossible refusée avant envoi ; date passée permise (poste à pourvoir dès que possible)", () => {
    const base = { ...jobFormFromJob(null), title: "x", description: "y" };
    assert.equal(
      validateJobForm({ ...base, startDate: "2027-02-30" }, "2026-10-04").startDate,
      "recruiter.form.date",
    );
    assert.equal(
      validateJobForm({ ...base, startDate: "2025-01-01" }, "2026-10-04").startDate,
      undefined,
    );
    assert.equal(validateJobForm(base, "2026-10-04").startDate, undefined);
  });
});
