import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { ar } from "../../i18n/resources/ar.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import {
  applyInvitationInput,
  describeInvitationError,
  formatDateTime,
  interviewInput,
  invitableJobs,
  invitationStatusKey,
  invitationsChangeVersion,
  markInvitationsChanged,
} from "./invitations.ts";
import { createInvitationsApi } from "./invitationsApi.ts";
import { INVITATION_KINDS, INVITATION_STATUSES, type InterviewForm } from "./types.ts";

// Réponses et identifiants de TEST uniquement.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const JOB = "1c7a1f6e-2222-4333-8444-a55566667777";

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

const http = (status: number, errors: { path: string; code: string }[] = []): ApiError => ({
  kind: "http",
  status,
  problem: { type: "x", title: "x", status, code: "X", errors },
});

describe("invitations : client API", () => {
  it("routes, méthodes, jeton et corps ; aucun identifiant de compte, d'entreprise ou de recruteur", async () => {
    const api = createInvitationsApi(createApiClient({ baseUrl }));
    await api.list("jeton");
    await api.list("jeton", "suite");
    await api.get("jeton", ID);
    await api.accept("jeton", ID);
    await api.decline("jeton", ID);
    await api.answer("jeton", ID, "Oui");
    await api.sent("jeton");
    await api.sent("jeton", { applicationId: ID, cursor: "c" });
    await api.cancel("jeton", ID);
    await api.inviteToApply("jeton", { videoCvId: ID, jobOfferId: JOB, message: "Bonjour" });
    await api.inviteToInterview("jeton", ID, {
      mode: "PHONE",
      scheduledAt: "2030-01-01T09:00:00.000Z",
    });
    await api.requestInfo("jeton", ID, "Disponible ?");
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        "GET /v1/candidate/invitations?limit=20",
        "GET /v1/candidate/invitations?cursor=suite&limit=20",
        `GET /v1/candidate/invitations/${ID}`,
        `POST /v1/candidate/invitations/${ID}/accept`,
        `POST /v1/candidate/invitations/${ID}/decline`,
        `POST /v1/candidate/invitations/${ID}/answer`,
        "GET /v1/recruiter/invitations?limit=20",
        `GET /v1/recruiter/invitations?applicationId=${ID}&cursor=c&limit=20`,
        `POST /v1/recruiter/invitations/${ID}/cancel`,
        "POST /v1/recruiter/invitations",
        `POST /v1/recruiter/applications/${ID}/interview-invitations`,
        `POST /v1/recruiter/applications/${ID}/info-requests`,
      ],
    );
    for (const call of calls) assert.equal(call.authorization, "Bearer jeton");
    assert.deepEqual(JSON.parse(calls[5]?.body ?? ""), { answer: "Oui" });
    assert.deepEqual(JSON.parse(calls[9]?.body ?? ""), {
      videoCvId: ID,
      jobOfferId: JOB,
      message: "Bonjour",
    });
    assert.deepEqual(JSON.parse(calls[11]?.body ?? ""), { question: "Disponible ?" });
    for (const call of calls) {
      assert.doesNotMatch(call.url + call.body, /candidateId|companyId|recruiterId|userId|ownerId/);
    }
  });
});

describe("invitations : règles des écrans", () => {
  const NOW = new Date(2026, 9, 1, 10, 0);
  const form = (extra: Partial<InterviewForm> = {}): InterviewForm => ({
    mode: "PHONE",
    date: "2026-10-08",
    time: "14:30",
    details: "",
    message: "",
    ...extra,
  });

  it("entretien : date et heure locales futures, à moins d'un an ; lieu requis en présentiel", () => {
    const ok = interviewInput(form({ message: "  À bientôt  " }), NOW);
    assert.deepEqual(ok, {
      ok: true,
      input: {
        mode: "PHONE",
        scheduledAt: new Date(2026, 9, 8, 14, 30).toISOString(),
        message: "À bientôt",
      },
    });
    assert.deepEqual(interviewInput(form({ mode: "ON_SITE", details: " Agence centre " }), NOW), {
      ok: true,
      input: {
        mode: "ON_SITE",
        scheduledAt: new Date(2026, 9, 8, 14, 30).toISOString(),
        details: "Agence centre",
      },
    });
    const cases: [Partial<InterviewForm>, string, string][] = [
      [{ date: "08/10/2026" }, "date", "invitations.form.dateInvalid"],
      [{ date: "2026-02-30" }, "date", "invitations.form.dateInvalid"],
      [{ time: "14h30" }, "time", "invitations.form.timeInvalid"],
      [{ time: "24:00" }, "time", "invitations.form.timeInvalid"],
      [{ date: "2026-10-01", time: "10:00" }, "date", "invitations.form.past"],
      [{ date: "2026-09-30" }, "date", "invitations.form.past"],
      [{ date: "2027-10-02" }, "date", "invitations.form.tooFar"],
      [{ mode: "ON_SITE", details: "  " }, "details", "invitations.form.detailsRequired"],
    ];
    for (const [extra, field, error] of cases) {
      assert.deepEqual(
        interviewInput(form(extra), NOW),
        { ok: false, field, error },
        JSON.stringify(extra),
      );
    }
  });

  it("invitation à postuler : mot facultatif omis s'il est vide ; seules les offres ouvertes", () => {
    assert.deepEqual(applyInvitationInput(ID, JOB, "   "), { videoCvId: ID, jobOfferId: JOB });
    assert.deepEqual(applyInvitationInput(ID, JOB, " Bonjour "), {
      videoCvId: ID,
      jobOfferId: JOB,
      message: "Bonjour",
    });
    assert.deepEqual(
      invitableJobs([
        { id: "a", open: true },
        { id: "b", open: false },
      ]).map((job) => job.id),
      ["a"],
    );
  });

  it("libellés de statut : demande d'information acceptée = « répondue »", () => {
    assert.equal(invitationStatusKey("INFO_REQUEST", "ACCEPTED"), "invitations.status.ANSWERED");
    assert.equal(invitationStatusKey("APPLY", "ACCEPTED"), "invitations.status.ACCEPTED");
    assert.equal(invitationStatusKey("INTERVIEW", "EXPIRED"), "invitations.status.EXPIRED");
    assert.match(
      formatDateTime(new Date(2026, 9, 8, 14, 30).toISOString()),
      /^08\/10\/2026 14:30$/,
    );
    const before = invitationsChangeVersion();
    markInvitationsChanged();
    assert.equal(invitationsChangeVersion(), before + 1);
  });

  it("erreurs de l'API → messages (codes stables seulement)", () => {
    const cases: [ApiError, string][] = [
      [{ kind: "network", message: "x" }, "invitations.errors.network"],
      [{ kind: "timeout", timeoutMs: 1 }, "invitations.errors.timeout"],
      [http(404), "invitations.errors.notFound"],
      [http(429), "invitations.errors.dailyLimit"],
      [http(409, [{ path: "company", code: "required" }]), "invitations.errors.companyRequired"],
      [
        http(409, [{ path: "jobOfferId", code: "job_unavailable" }]),
        "invitations.errors.jobUnavailable",
      ],
      [
        http(409, [{ path: "jobOfferId", code: "already_applied" }]),
        "invitations.errors.alreadyApplied",
      ],
      [
        http(409, [{ path: "jobOfferId", code: "already_invited" }]),
        "invitations.errors.alreadyInvited",
      ],
      [
        http(409, [{ path: "application", code: "application_closed" }]),
        "invitations.errors.applicationClosed",
      ],
      [http(409, [{ path: "status", code: "not_pending" }]), "invitations.errors.notPending"],
      [
        http(409, [{ path: "status", code: "already_answered" }]),
        "invitations.errors.alreadyAnswered",
      ],
      [http(409, [{ path: "kind", code: "not_applicable" }]), "invitations.errors.notApplicable"],
      [
        http(400, [{ path: "videoCvId", code: "not_found" }]),
        "invitations.errors.candidateUnavailable",
      ],
      [http(400, [{ path: "jobOfferId", code: "not_found" }]), "invitations.errors.jobNotFound"],
      [http(400, [{ path: "scheduledAt", code: "past" }]), "invitations.errors.pastDate"],
      [http(400, [{ path: "scheduledAt", code: "too_far" }]), "invitations.errors.tooFar"],
      [http(400, [{ path: "details", code: "custom" }]), "invitations.errors.invalidForm"],
      [http(500), "invitations.errors.unexpected"],
    ];
    for (const [error, key] of cases) {
      assert.deepEqual(describeInvitationError(error), { key, sessionExpired: false }, key);
    }
    assert.deepEqual(describeInvitationError(http(401)), {
      key: "invitations.errors.sessionExpired",
      sessionExpired: true,
    });
  });

  it("textes FR de chaque type, statut et erreur ; catalogue AR complet", () => {
    const keys = new Set(flattenKeys(fr));
    for (const kind of INVITATION_KINDS) assert.ok(keys.has(`invitations.kinds.${kind}`), kind);
    for (const status of [...INVITATION_STATUSES, "ANSWERED"]) {
      assert.ok(keys.has(`invitations.status.${status}`), status);
    }
    for (const key of [
      "invitations.errors.dailyLimit",
      "invitations.errors.candidateUnavailable",
      "invitations.form.detailsRequired",
      "invitations.modes.ON_SITE",
      "invitations.modes.PHONE",
      "navigation.invitations",
      "navigation.recruiterInvitations",
      "navigation.inviteToApply",
    ]) {
      assert.ok(keys.has(key), key);
    }
    assert.deepEqual(flattenKeys(ar.invitations), flattenKeys(fr.invitations));
  });
});
