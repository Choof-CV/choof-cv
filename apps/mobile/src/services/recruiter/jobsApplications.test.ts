import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { describeJobsError } from "../jobs/jobs.ts";
import { createJobsApi } from "../jobs/jobsApi.ts";
import { isApplicationDetailResponse, isJobsPage, isJobSummary } from "../jobs/responses.ts";
import type { ApplicationDetail, JobSummary } from "../jobs/types.ts";
import { describeRecruiterError } from "./recruiter.ts";
import { type AppendFile, createRecruiterApi } from "./recruiterApi.ts";
import {
  isReceivedApplicationResponse,
  isReceivedApplicationsPage,
  isRecruiterJob,
} from "./responses.ts";
import {
  JOB_OFFER_STATUSES,
  type ReceivedApplication,
  type ReceivedApplicationDetail,
  type RecruiterJob,
} from "./types.ts";

// Réponses de TEST uniquement, au format de apps/api/src/{recruiter,candidate-jobs}/*.schemas.ts.
const JOB_ID = "0b6f0f5e-1111-4222-8333-944455556666";
const APP_ID = "1c7a1f6e-2222-4333-8444-a55566667777";
const REF = (id: string) => ({ id, code: `TEST_${id}`, labelFr: id, labelAr: id });
const JOB: RecruiterJob = {
  id: JOB_ID,
  status: "DRAFT",
  open: false,
  title: "Poste test",
  description: "Description test",
  missions: null,
  occupation: REF("occ"),
  sector: null,
  city: { ...REF("city"), regionId: "region" },
  contractType: REF("contract"),
  minExperienceYears: 2,
  remotePossible: true,
  requiresMobility: false,
  closesAt: null,
  startDate: "2027-03-01",
  educationLevel: REF("bac3"),
  skills: [
    { ...REF("s1"), required: true },
    { ...REF("s2"), required: false },
  ],
  languages: [{ ...REF("l1"), minLevel: "FLUENT", required: true }],
  missingForPublication: [],
  applications: { total: 1, byStatus: { SENT: 1 } as RecruiterJob["applications"]["byStatus"] },
  publishedAt: null,
  closedAt: null,
  archivedAt: null,
  removal: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};
const SUMMARY: JobSummary = {
  id: JOB_ID,
  title: "Poste test",
  company: { id: "company", name: "Entreprise test" },
  city: null,
  contractType: null,
  minExperienceYears: 0,
  remotePossible: false,
  requiresMobility: false,
  publishedAt: "2026-10-02T00:00:00.000Z",
  closesAt: null,
  availability: "OPEN",
  isFavorite: false,
  application: null,
};
const APPLICATION: ApplicationDetail = {
  id: APP_ID,
  status: "SENT",
  job: { ...SUMMARY, application: { id: APP_ID, status: "SENT" } },
  videoCv: { id: "video", title: "Vidéo test", durationMs: 45_000 },
  cv: null,
  canWithdraw: true,
  statusChangedAt: "2026-10-03T00:00:00.000Z",
  withdrawnAt: null,
  createdAt: "2026-10-03T00:00:00.000Z",
  updatedAt: "2026-10-03T00:00:00.000Z",
  history: [{ from: null, to: "SENT", at: "2026-10-03T00:00:00.000Z" }],
};
const RECEIVED: ReceivedApplication = {
  id: APP_ID,
  status: "SENT",
  job: { id: JOB_ID, title: "Poste test" },
  candidate: { firstName: "Alice", lastName: "Test", headline: null, city: null },
  videoCv: { title: "Vidéo test", durationMs: 45_000 },
  hasCv: false,
  allowedStatuses: ["VIEWED", "SHORTLISTED", "REJECTED"],
  statusChangedAt: "2026-10-03T00:00:00.000Z",
  createdAt: "2026-10-03T00:00:00.000Z",
};
const RECEIVED_DETAIL: ReceivedApplicationDetail = {
  ...RECEIVED,
  profile: {
    profile: {
      firstName: "Alice",
      lastName: "Test",
      headline: null,
      city: null,
      mobilityRegions: [],
      availability: "IMMEDIATE",
      availableFrom: null,
      workTypes: ["FULL_TIME"],
    },
    hasPhoto: false,
    experiences: [],
    educations: [],
    skills: [REF("s1")],
    languages: [{ language: REF("l1"), level: "FLUENT" }],
  },
  video: {
    title: "Vidéo test",
    durationMs: 45_000,
    width: 1080,
    height: 1920,
    mimeType: "video/mp4",
  },
  cv: null,
  history: [{ from: null, to: "SENT", at: "2026-10-03T00:00:00.000Z", by: "CANDIDATE" }],
  notes: [],
};
const appendBlob: AppendFile = (form, file) => {
  form.append("file", new Blob(["x"], { type: file.mimeType }), file.name);
};

// Serveur local de test (pas l'API réelle) : garde l'état comme la base (offre, candidature, notes).
let job: RecruiterJob = JOB;
let received: ReceivedApplicationDetail = RECEIVED_DETAIL;
let applied: ApplicationDetail | null = null;
let override: { status: number; body: unknown } | null = null;
let server: Server;
let baseUrl: string;

const TRANSITIONS: Record<string, RecruiterJob["status"]> = {
  publish: "PUBLISHED",
  pause: "PAUSED",
  resume: "PUBLISHED",
  close: "CLOSED",
  archive: "ARCHIVED",
};
const problem = (status: number, code: string, errors: { path: string; code: string }[] = []) => ({
  type: "x",
  title: "x",
  status,
  code,
  errors,
});

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
    request.on("end", () => {
      const send = (status: number, body: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      };
      if (override !== null) {
        send(override.status, override.body);
        return;
      }
      const url = request.url ?? "";
      const method = request.method ?? "";
      const transition =
        /^\/v1\/recruiter\/jobs\/[^/]+\/(publish|pause|resume|close|archive)$/.exec(url);
      if (method === "POST" && transition?.[1] !== undefined) {
        const next = TRANSITIONS[transition[1]] ?? job.status;
        job = { ...job, status: next, open: next === "PUBLISHED" };
        send(200, { job });
        return;
      }
      if (method === "POST" && url.endsWith("/duplicate")) {
        send(201, { job: { ...job, id: "copy", status: "DRAFT", open: false } });
        return;
      }
      if (method === "POST" && url === "/v1/candidate/applications") {
        if (applied !== null) {
          send(409, problem(409, "CONFLICT", [{ path: "jobOfferId", code: "already_applied" }]));
          return;
        }
        applied = APPLICATION;
        send(201, { application: applied });
        return;
      }
      if (method === "GET" && url.startsWith("/v1/candidate/jobs?")) {
        const application = applied === null ? null : { id: applied.id, status: applied.status };
        send(200, { items: [{ ...SUMMARY, application }], nextCursor: null });
        return;
      }
      if (method === "GET" && url.startsWith(`/v1/recruiter/jobs/${JOB_ID}/applications`)) {
        send(200, { items: applied === null ? [] : [RECEIVED], nextCursor: null });
        return;
      }
      if (method === "POST" && url.endsWith("/status")) {
        const { status } = JSON.parse(raw) as {
          status: ReceivedApplication["allowedStatuses"][number];
        };
        if (!received.allowedStatuses.includes(status)) {
          send(409, problem(409, "CONFLICT", [{ path: "status", code: "invalid_transition" }]));
          return;
        }
        received = { ...received, status, allowedStatuses: ["INTERVIEW", "REJECTED"] };
        if (applied !== null) applied = { ...applied, status };
        send(200, { application: received });
        return;
      }
      if (method === "POST" && url.endsWith("/notes")) {
        const { body } = JSON.parse(raw) as { body: string };
        const note = {
          id: `note${String(received.notes.length + 1)}`,
          body,
          author: { firstName: "Recruteur", lastName: "Test" },
          mine: true,
          createdAt: "2026-10-04T00:00:00.000Z",
        };
        received = { ...received, notes: [...received.notes, note] };
        send(201, { application: received });
        return;
      }
      if (method === "GET" && url === `/v1/candidate/applications/${APP_ID}`) {
        send(200, { application: applied });
        return;
      }
      response.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const recruiter = () => createRecruiterApi(createApiClient({ baseUrl }), appendBlob);
const candidate = () => createJobsApi(createApiClient({ baseUrl }));

describe("offres recruteur (serveur local de test, pas l'API réelle)", () => {
  it("chaque statut d'offre de l'API est accepté ; critères obligatoires et souhaités lus", () => {
    for (const status of JOB_OFFER_STATUSES) {
      assert.equal(isRecruiterJob({ ...JOB, status }), true, status);
    }
    assert.equal(isRecruiterJob({ ...JOB, status: "ONLINE" }), false);
    assert.equal(isRecruiterJob({ ...JOB, skills: [REF("s1")] }), false);
    assert.equal(isRecruiterJob({ ...JOB, missingForPublication: ["title"] }), false);
    assert.equal(
      isRecruiterJob({ ...JOB, applications: { total: 1, byStatus: { UNKNOWN: 1 } } }),
      false,
    );
  });

  it("publier, mettre en pause, reprendre, clôturer : le statut affiché est celui renvoyé", async () => {
    job = JOB;
    override = null;
    const expected = {
      publish: "PUBLISHED",
      pause: "PAUSED",
      resume: "PUBLISHED",
      close: "CLOSED",
    };
    for (const [transition, status] of Object.entries(expected)) {
      const result = await recruiter().transition(
        "jeton",
        JOB_ID,
        transition as keyof typeof expected,
      );
      assert.equal(result.ok && result.data.job.status, status, transition);
    }
    const copy = await recruiter().duplicate("jeton", JOB_ID);
    assert.equal(copy.ok && copy.data.job.status, "DRAFT");
  });

  it("action non confirmée (réponse inattendue) → erreur ; transition refusée → message", async () => {
    override = { status: 200, body: { job: { ...JOB, status: "LIVE" } } };
    const odd = await recruiter().transition("jeton", JOB_ID, "publish");
    assert.deepEqual(!odd.ok && odd.error, { kind: "parse", status: 200 });
    override = {
      status: 409,
      body: problem(409, "CONFLICT", [{ path: "status", code: "invalid_transition" }]),
    };
    const refused = await recruiter().transition("jeton", JOB_ID, "close");
    assert.equal(
      !refused.ok && describeRecruiterError(refused.error).key,
      "recruiter.errors.invalidTransition",
    );
    override = null;
  });
});

describe("candidature : du candidat au recruteur (serveur local de test)", () => {
  it("postuler → statut « envoyée » → l'offre indique la candidature → double candidature refusée", async () => {
    applied = null;
    received = RECEIVED_DETAIL;
    const input = { jobOfferId: JOB_ID, videoCvId: "video", attachCv: false };
    const result = await candidate().apply("jeton", input);
    assert.equal(result.ok && result.data.application.status, "SENT");

    const jobs = await candidate().search("jeton", {
      q: "",
      occupation: null,
      city: null,
      contractTypeId: null,
      maxExperienceYears: null,
      remoteOnly: false,
    });
    assert.deepEqual(jobs.ok && jobs.data.items[0]?.application, { id: APP_ID, status: "SENT" });

    const again = await candidate().apply("jeton", input);
    assert.equal(!again.ok && describeJobsError(again.error).key, "jobs.errors.alreadyApplied");
  });

  it("le recruteur voit la candidature, change son statut ; le candidat voit le nouveau statut", async () => {
    const list = await recruiter().applications("jeton", JOB_ID);
    assert.equal(list.ok && list.data.items.length, 1);

    const changed = await recruiter().changeStatus("jeton", APP_ID, "SHORTLISTED");
    assert.equal(changed.ok && changed.data.application.status, "SHORTLISTED");
    const mine = await candidate().application("jeton", APP_ID);
    assert.equal(mine.ok && mine.data.application.status, "SHORTLISTED");

    // Transition non permise par l'API (« retenue » n'est pas proposée depuis la présélection ici).
    const refused = await recruiter().changeStatus("jeton", APP_ID, "HIRED");
    assert.equal(
      !refused.ok && describeRecruiterError(refused.error).key,
      "recruiter.errors.invalidTransition",
    );
  });

  it("note interne : ajoutée et relue côté recruteur ; jamais dans la candidature du candidat", async () => {
    const noted = await recruiter().addNote("jeton", APP_ID, "Note privée de test");
    assert.equal(noted.ok && noted.data.application.notes[0]?.body, "Note privée de test");
    assert.equal(noted.ok && noted.data.application.notes[0]?.mine, true);
    const mine = await candidate().application("jeton", APP_ID);
    assert.ok(mine.ok);
    assert.equal("notes" in mine.data.application, false);
  });

  it("formes inattendues refusées (statut inconnu, note sans texte, historique)", () => {
    assert.equal(isApplicationDetailResponse({ application: APPLICATION }), true);
    assert.equal(
      isApplicationDetailResponse({ application: { ...APPLICATION, status: "ACCEPTED" } }),
      false,
    );
    assert.equal(isReceivedApplicationResponse({ application: RECEIVED_DETAIL }), true);
    assert.equal(
      isReceivedApplicationResponse({
        application: { ...RECEIVED_DETAIL, notes: [{ id: "n", mine: true }] },
      }),
      false,
    );
    assert.equal(
      isReceivedApplicationResponse({
        application: { ...RECEIVED_DETAIL, allowedStatuses: ["WITHDRAWN"] },
      }),
      false,
    );
    assert.equal(isJobSummary({ ...SUMMARY, application: { id: APP_ID, status: "?" } }), false);
  });
});

describe("listes : pagination, liste vide, erreurs", () => {
  it("fin de liste, liste vide, curseur vide refusé", () => {
    assert.equal(isJobsPage({ items: [], nextCursor: null }), true);
    assert.equal(isJobsPage({ items: [SUMMARY], nextCursor: "c2" }), true);
    assert.equal(isJobsPage({ items: [SUMMARY], nextCursor: "" }), false);
    assert.equal(isReceivedApplicationsPage({ items: [RECEIVED], nextCursor: null }), true);
    assert.equal(isReceivedApplicationsPage({ items: [{ id: APP_ID }], nextCursor: null }), false);
  });

  it("candidat : 401, 403, 404, 409, 429, curseur refusé, 5xx, réseau", () => {
    const http = (status: number, errors: { path: string; code: string }[] = []): ApiError => ({
      kind: "http",
      status,
      problem: problem(status, "X", errors),
    });
    const cases: [ApiError, string][] = [
      [http(401), "jobs.errors.sessionExpired"],
      [http(403), "jobs.errors.forbidden"],
      [http(404), "jobs.errors.notFound"],
      [http(409, [{ path: "jobOfferId", code: "already_applied" }]), "jobs.errors.alreadyApplied"],
      [http(429), "jobs.errors.tooManyRequests"],
      [http(400, [{ path: "cursor", code: "custom" }]), "jobs.errors.listOutdated"],
      [http(503), "jobs.errors.unavailable"],
      [http(502), "jobs.errors.unavailable"],
      [{ kind: "network", message: "x" }, "jobs.errors.network"],
      [{ kind: "parse", status: 200 }, "jobs.errors.unexpected"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeJobsError(error).key, key, JSON.stringify(error));
    }
  });

  it("textes FR des nouveaux messages", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "jobs.errors.forbidden",
      "jobs.errors.tooManyRequests",
      "jobs.errors.listOutdated",
      "jobs.errors.unavailable",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
