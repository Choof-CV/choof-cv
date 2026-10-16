import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { ar } from "../../i18n/resources/ar.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import type { VideoCv } from "../videoCv/types.ts";
import {
  activeFilterCount,
  appendPage,
  applicationInput,
  APPLY_STEPS,
  canApply,
  canWithdrawApplication,
  describeJobsError,
  EMPTY_FILTERS,
  eligibleVideoCvs,
  EXPERIENCE_CHOICES,
  formatDate,
  isActiveApplication,
  jobsChangeVersion,
  type JobsErrorKey,
  markJobsChanged,
  stepComplete,
} from "./jobs.ts";
import { createJobsApi, PAGE_SIZE, searchParams } from "./jobsApi.ts";
import { APPLICATION_STATUSES, JOB_AVAILABILITIES, type JobSummary } from "./types.ts";

// Réponses de TEST uniquement.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const OTHER = "1c7a1f6e-2222-4333-8444-a55566667777";
const OWNER_KEYS = ["candidateId", "userId", "ownerId", "profileOwnerId"];
const JOB: JobSummary = {
  id: ID,
  title: "Offre de test",
  company: { id: OTHER, name: "Entreprise Test" },
  city: null,
  contractType: null,
  minExperienceYears: 0,
  remotePossible: false,
  requiresMobility: false,
  publishedAt: "2026-10-01T09:00:00.000Z",
  closesAt: null,
  availability: "OPEN",
  isFavorite: false,
  application: null,
};
const video = (patch: Partial<VideoCv>): VideoCv => ({
  publicListing: false,
  id: ID,
  status: "PUBLISHED",
  title: "Présentation",
  occupation: null,
  skills: [],
  durationMs: 45_000,
  width: 1080,
  height: 1920,
  sizeBytes: 1,
  mimeType: "video/mp4",
  thumbnail: { mimeType: "image/jpeg", width: 540, height: 960 },
  refusalReason: null,
  moderationReason: null,
  missingForPublication: [],
  processedAt: null,
  publishedAt: null,
  archivedAt: null,
  createdAt: "2026-10-01T09:00:00.000Z",
  updatedAt: "2026-10-01T09:00:00.000Z",
  ...patch,
});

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
      const json = (status: number, body: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      };
      if (request.headers.authorization === "Bearer expire") {
        response.writeHead(401, { "content-type": "application/problem+json" });
        response.end(JSON.stringify({ type: "x", title: "x", status: 401, code: "UNAUTHORIZED" }));
        return;
      }
      const url = request.url ?? "";
      if (request.method === "DELETE") {
        response.writeHead(204);
        response.end();
        return;
      }
      if (url.startsWith("/v1/candidate/jobs?")) {
        return json(200, { items: [JOB], nextCursor: url.includes("cursor=") ? null : "suite" });
      }
      if (request.method === "POST" && url === "/v1/candidate/applications") {
        return json(201, { application: { id: OTHER, status: "SENT" } });
      }
      return json(200, { items: [], nextCursor: null });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const http = (status: number, errors?: { path: string; code: string }[]): ApiError => ({
  kind: "http",
  status,
  problem: {
    type: "x",
    title: "x",
    status,
    code: "X",
    ...(errors === undefined ? {} : { errors }),
  },
});

describe("offres, favoris, candidatures : client API", () => {
  it("routes, méthodes, jeton ; identifiants d'offre ou de candidature uniquement", async () => {
    const api = createJobsApi(createApiClient({ baseUrl }));
    await api.search("jeton", EMPTY_FILTERS);
    await api.detail("jeton", ID);
    await api.favorites("jeton");
    await api.addFavorite("jeton", ID);
    await api.removeFavorite("jeton", ID);
    await api.applications("jeton", "curseur");
    await api.application("jeton", OTHER);
    await api.apply("jeton", { jobOfferId: ID, videoCvId: OTHER, attachCv: true });
    await api.withdraw("jeton", OTHER);
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        `GET /v1/candidate/jobs?limit=${String(PAGE_SIZE)}`,
        `GET /v1/candidate/jobs/${ID}`,
        `GET /v1/candidate/favorites?limit=${String(PAGE_SIZE)}`,
        `POST /v1/candidate/favorites/${ID}`,
        `DELETE /v1/candidate/favorites/${ID}`,
        `GET /v1/candidate/applications?cursor=curseur&limit=${String(PAGE_SIZE)}`,
        `GET /v1/candidate/applications/${OTHER}`,
        "POST /v1/candidate/applications",
        `POST /v1/candidate/applications/${OTHER}/withdraw`,
      ],
    );
    assert.ok(calls.every((call) => call.authorization === "Bearer jeton"));
    // Candidature : l'offre, le CV vidéo choisi, le CV PDF joint ou non — aucun identifiant de candidat.
    assert.deepEqual(JSON.parse(calls[7]?.body ?? "{}"), {
      jobOfferId: ID,
      videoCvId: OTHER,
      attachCv: true,
    });
    for (const call of calls) {
      for (const key of OWNER_KEYS) {
        assert.equal(call.body.includes(key) || call.url.includes(key), false, key);
      }
    }
  });

  it("recherche : mot-clé (2 caractères au moins) et critères choisis seulement, encodés", async () => {
    assert.deepEqual(searchParams(EMPTY_FILTERS), {
      q: undefined,
      occupationId: undefined,
      cityId: undefined,
      contractTypeId: undefined,
      maxExperienceYears: undefined,
      remote: undefined,
      cursor: undefined,
      limit: PAGE_SIZE,
    });
    assert.equal(searchParams({ ...EMPTY_FILTERS, q: " a " }).q, undefined);
    const api = createJobsApi(createApiClient({ baseUrl }));
    const first = await api.search("jeton", {
      q: " Développeur & co ",
      occupation: { id: ID, code: "C", labelFr: "M", labelAr: "م" },
      city: { id: OTHER, code: "V", labelFr: "V", labelAr: "م", regionId: ID },
      contractTypeId: ID,
      maxExperienceYears: 0,
      remoteOnly: true,
    });
    assert.equal(first.ok && first.data.nextCursor, "suite");
    await api.search("jeton", EMPTY_FILTERS, "suite");
    const [search, next] = received.splice(0);
    assert.equal(
      search?.url,
      `/v1/candidate/jobs?q=D%C3%A9veloppeur%20%26%20co&occupationId=${ID}&cityId=${OTHER}` +
        `&contractTypeId=${ID}&maxExperienceYears=0&remote=true&limit=${String(PAGE_SIZE)}`,
    );
    assert.equal(next?.url, `/v1/candidate/jobs?cursor=suite&limit=${String(PAGE_SIZE)}`);
  });

  it("session expirée : message et retour à la connexion ; serveur injoignable : erreur réseau", async () => {
    const api = createJobsApi(createApiClient({ baseUrl }));
    const expired = await api.search("expire", EMPTY_FILTERS);
    assert.deepEqual(!expired.ok && describeJobsError(expired.error), {
      key: "jobs.errors.sessionExpired",
      sessionExpired: true,
    });
    received.splice(0);
    const offline = createJobsApi(createApiClient({ baseUrl: "http://127.0.0.1:1" }));
    const failed = await offline.favorites("jeton");
    assert.deepEqual(!failed.ok && describeJobsError(failed.error), {
      key: "jobs.errors.network",
      sessionExpired: false,
    });
  });
});

describe("offres, favoris, candidatures : règles de l'interface", () => {
  it("erreurs de l'API → messages distincts (codes stables)", () => {
    const cases: [ApiError, JobsErrorKey][] = [
      [{ kind: "network", message: "x" }, "jobs.errors.network"],
      [{ kind: "timeout", timeoutMs: 1 }, "jobs.errors.timeout"],
      [{ kind: "config", reason: "x" }, "jobs.errors.config"],
      [{ kind: "parse", status: 200 }, "jobs.errors.unexpected"],
      [http(404), "jobs.errors.notFound"],
      [http(409, [{ path: "profile", code: "required" }]), "jobs.errors.profileRequired"],
      [http(409, [{ path: "jobOfferId", code: "job_unavailable" }]), "jobs.errors.jobUnavailable"],
      [http(409, [{ path: "jobOfferId", code: "already_applied" }]), "jobs.errors.alreadyApplied"],
      [http(409, [{ path: "jobOfferId", code: "withdrawn" }]), "jobs.errors.withdrawn"],
      [http(409, [{ path: "videoCvId", code: "not_published" }]), "jobs.errors.videoNotPublished"],
      [http(409, [{ path: "attachCv", code: "cv_missing" }]), "jobs.errors.cvMissing"],
      [http(409, [{ path: "status", code: "not_withdrawable" }]), "jobs.errors.notWithdrawable"],
      [http(400, [{ path: "videoCvId", code: "not_found" }]), "jobs.errors.videoNotFound"],
      [http(400, [{ path: "jobOfferId", code: "not_found" }]), "jobs.errors.notFound"],
      [http(400, [{ path: "limit", code: "too_big" }]), "jobs.errors.invalidRequest"],
      // API indisponible : message distinct de l'erreur inattendue.
      [http(500), "jobs.errors.unavailable"],
    ];
    for (const [error, key] of cases) {
      assert.deepEqual(describeJobsError(error), { key, sessionExpired: false }, key);
    }
  });

  it("pagination : pages ajoutées sans doublon, page suivante de la dernière réponse", () => {
    const merged = appendPage(
      { items: [{ id: "a" }, { id: "b" }], nextCursor: "c1" },
      { items: [{ id: "b" }, { id: "c" }], nextCursor: null },
      (item) => item.id,
    );
    assert.deepEqual(merged, { items: [{ id: "a" }, { id: "b" }, { id: "c" }], nextCursor: null });
  });

  it("filtres : critères actifs comptés (hors mot-clé), choix d'expérience", () => {
    assert.equal(activeFilterCount(EMPTY_FILTERS), 0);
    assert.equal(activeFilterCount({ ...EMPTY_FILTERS, q: "vendeur" }), 0);
    assert.equal(
      activeFilterCount({
        ...EMPTY_FILTERS,
        contractTypeId: ID,
        maxExperienceYears: 0,
        remoteOnly: true,
      }),
      3,
    );
    assert.deepEqual([...EXPERIENCE_CHOICES], [0, 1, 2, 5, 10]);
  });

  it("candidature possible seulement sur une offre ouverte sans candidature existante", () => {
    assert.equal(canApply(JOB), true);
    assert.equal(canApply({ ...JOB, availability: "PAUSED" }), false);
    assert.equal(canApply({ ...JOB, availability: "CLOSED" }), false);
    assert.equal(canApply({ ...JOB, application: { id: OTHER, status: "WITHDRAWN" } }), false);
  });

  it("CV vidéo proposés : publiés uniquement", () => {
    const items = [
      video({ id: "pub" }),
      video({ id: "draft", status: "DRAFT" }),
      video({ id: "archived", status: "ARCHIVED" }),
      video({ id: "processing", status: "PROCESSING" }),
    ];
    assert.deepEqual(
      eligibleVideoCvs(items).map((item) => item.id),
      ["pub"],
    );
  });

  it("étapes : profil requis, CV vidéo requis, CV PDF facultatif ; corps envoyé", () => {
    assert.deepEqual([...APPLY_STEPS], ["profile", "video", "cv", "summary"]);
    const draft = { profileReady: true, videoCvId: null, attachCv: false };
    assert.equal(stepComplete("profile", { ...draft, profileReady: false }), false);
    assert.equal(stepComplete("profile", draft), true);
    assert.equal(stepComplete("video", draft), false);
    assert.equal(stepComplete("cv", draft), true);
    assert.equal(stepComplete("summary", draft), false);
    assert.equal(applicationInput(ID, draft), null);
    assert.equal(applicationInput(ID, { ...draft, profileReady: false, videoCvId: OTHER }), null);
    assert.deepEqual(applicationInput(ID, { ...draft, videoCvId: OTHER, attachCv: true }), {
      jobOfferId: ID,
      videoCvId: OTHER,
      attachCv: true,
    });
  });

  it("statuts du CDC, candidatures en cours, retrait selon l'API", () => {
    assert.deepEqual(
      [...APPLICATION_STATUSES],
      ["SENT", "VIEWED", "SHORTLISTED", "INTERVIEW", "HIRED", "REJECTED", "WITHDRAWN"],
    );
    assert.deepEqual(APPLICATION_STATUSES.filter(isActiveApplication), [
      "SENT",
      "VIEWED",
      "SHORTLISTED",
      "INTERVIEW",
    ]);
    assert.equal(canWithdrawApplication({ canWithdraw: true }), true);
    assert.equal(canWithdrawApplication({ canWithdraw: false }), false);
  });

  it("date courte ; changements signalés entre écrans (rechargement au retour seulement si besoin)", () => {
    assert.equal(formatDate("2026-10-01T12:00:00.000Z"), "01/10/2026");
    assert.equal(formatDate("pas une date"), "");
    const before = jobsChangeVersion();
    assert.equal(jobsChangeVersion(), before);
    markJobsChanged();
    assert.equal(jobsChangeVersion(), before + 1);
  });

  it("textes FR : statuts, disponibilités, étapes, erreurs ; catalogue AR complet", () => {
    const keys = new Set(flattenKeys(fr));
    for (const status of APPLICATION_STATUSES) assert.ok(keys.has(`jobs.status.${status}`), status);
    for (const availability of JOB_AVAILABILITIES) {
      assert.ok(keys.has(`jobs.availability.${availability}`), availability);
    }
    for (const step of APPLY_STEPS) assert.ok(keys.has(`jobs.apply.steps.${step}`), step);
    for (const key of [
      "navigation.jobDetail",
      "navigation.apply",
      "navigation.applicationDetail",
      "navigation.favorites",
    ]) {
      assert.ok(keys.has(key), key);
    }
    const errorKeys: JobsErrorKey[] = [
      "jobs.errors.notFound",
      "jobs.errors.profileRequired",
      "jobs.errors.jobUnavailable",
      "jobs.errors.alreadyApplied",
      "jobs.errors.withdrawn",
      "jobs.errors.videoNotFound",
      "jobs.errors.videoNotPublished",
      "jobs.errors.cvMissing",
      "jobs.errors.notWithdrawable",
      "jobs.errors.invalidRequest",
      "jobs.errors.sessionExpired",
      "jobs.errors.network",
      "jobs.errors.timeout",
      "jobs.errors.config",
      "jobs.errors.forbidden",
      "jobs.errors.tooManyRequests",
      "jobs.errors.listOutdated",
      "jobs.errors.unavailable",
      "jobs.errors.unexpected",
    ];
    for (const key of errorKeys) assert.ok(keys.has(key), key);
    assert.equal(Object.keys(fr.jobs.errors).length, errorKeys.length);
    assert.deepEqual(flattenKeys(ar.jobs), flattenKeys(fr.jobs));
  });
});
