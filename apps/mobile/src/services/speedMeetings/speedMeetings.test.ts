import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { MATCH_CRITERIA } from "../matching/types.ts";
import {
  isCandidateSpeedMeeting,
  isRecruiterRegistration,
  isRecruiterSpeedMeeting,
} from "./responses.ts";
import {
  attendanceActions,
  canDecide,
  candidateActions,
  describeSpeedMeetingError,
  meetingActions,
  slotCount,
  speedMeetingFormFrom,
  toSpeedMeetingInput,
  validateSpeedMeetingForm,
} from "./speedMeetings.ts";
import { createSpeedMeetingsApi } from "./speedMeetingsApi.ts";
import {
  ATTENDANCES,
  type CandidateSpeedMeeting,
  REGISTRATION_STATUSES,
  type RecruiterRegistration,
  type RecruiterSpeedMeeting,
  SPEED_MEETING_ACCESS,
  SPEED_MEETING_DECISIONS,
  SPEED_MEETING_MODES,
  SPEED_MEETING_STATUSES,
} from "./types.ts";

// Réponses de TEST uniquement, au format de apps/api/src/speed-meetings/speed-meetings.schemas.ts (Lot 9).
const REF = (id: string) => ({ id, code: `TEST_${id}`, labelFr: id, labelAr: id });
const BASE = {
  id: "m1",
  status: "PUBLISHED" as const,
  title: "Recrutement express",
  description: null,
  city: { ...REF("casa"), regionId: "r1" },
  mode: "REMOTE" as const,
  address: null,
  access: "REGISTRATION" as const,
  urgent: true,
  date: "2027-01-15",
  startTime: "10:00",
  endTime: "11:00",
  startsAt: "2027-01-15T09:00:00.000Z",
  endsAt: "2027-01-15T10:00:00.000Z",
  interviewMinutes: 10,
  places: 2,
  placesLeft: 1,
  criteria: {
    occupation: REF("dev"),
    region: null,
    minExperienceYears: 2,
    skills: [REF("js")],
    availableByEvent: true,
  },
  cancelReason: null,
};
const RECRUITER: RecruiterSpeedMeeting = {
  ...BASE,
  jobOffer: null,
  visioUrl: "https://visio.example.com/salle",
  alertReach: null,
  alert: { sentAt: "2027-01-14T09:00:00.000Z", count: 5 },
  dashboard: {
    confirmed: 1,
    waitlisted: 0,
    invited: 0,
    declined: 0,
    cancelled: 0,
    checkedIn: 0,
    inInterview: 0,
    done: 0,
    noShow: 0,
    decisions: { SHORTLISTED: 0, FURTHER_INTERVIEW: 0, HIRED: 0, REJECTED: 0, TO_REVIEW: 0 },
  },
  removal: null,
  publishedAt: "2027-01-14T09:00:00.000Z",
  openedAt: null,
  closedAt: null,
  cancelledAt: null,
  createdAt: "2027-01-14T08:00:00.000Z",
  updatedAt: "2027-01-14T09:00:00.000Z",
};
const CANDIDATE: CandidateSpeedMeeting = {
  ...BASE,
  company: { id: "co", name: "Entreprise test" },
  eligible: true,
  registration: null,
};
const REGISTRATION: RecruiterRegistration = {
  id: "r1",
  status: "CONFIRMED",
  invited: false,
  slot: { index: 0, startsAt: "2027-01-15T09:00:00.000Z" },
  waitlistPosition: null,
  attendance: "NONE",
  decision: null,
  candidate: {
    firstName: "Alice",
    lastName: "Test",
    headline: null,
    city: null,
    experienceYears: 3,
    videoCvId: "v1",
  },
  checkedInAt: null,
  calledAt: null,
  finishedAt: null,
  decidedAt: null,
  createdAt: "2027-01-14T10:00:00.000Z",
};

let reply: { status: number; body: unknown } = { status: 200, body: {} };
const received: string[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
    request.on("end", () => {
      received.push(`${request.method ?? ""} ${request.url ?? ""} ${raw}`.trim());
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

describe("Speed Meeting : réponses de l'API contrôlées", () => {
  it("statuts, modes, accès, décisions et présence exactement ceux de l'API", () => {
    assert.equal(isRecruiterSpeedMeeting(RECRUITER), true);
    assert.equal(isCandidateSpeedMeeting(CANDIDATE), true);
    assert.equal(isRecruiterRegistration(REGISTRATION), true);
    assert.equal(isRecruiterSpeedMeeting({ ...RECRUITER, status: "OPEN" }), false);
    // Consolidation (SM-10) : retrait par la modération, motif communiqué à l'entreprise.
    assert.equal(
      isRecruiterSpeedMeeting({
        ...RECRUITER,
        status: "REMOVED",
        removal: { reason: "Annonce trompeuse.", removedAt: "2027-01-14T10:00:00.000Z" },
      }),
      true,
    );
    assert.equal(isRecruiterSpeedMeeting({ ...RECRUITER, removal: { reason: 1 } }), false);
    assert.equal(isRecruiterSpeedMeeting({ ...RECRUITER, mode: "HYBRID" }), false);
    assert.equal(
      isRecruiterSpeedMeeting({
        ...RECRUITER,
        dashboard: { ...RECRUITER.dashboard, decisions: {} },
      }),
      false,
    );
    assert.equal(isCandidateSpeedMeeting({ ...CANDIDATE, company: null }), false);
    assert.equal(isRecruiterRegistration({ ...REGISTRATION, decision: "MAYBE" }), false);
    assert.equal(isRecruiterRegistration({ ...REGISTRATION, attendance: "LATE" }), false);
    const waiting = {
      ...CANDIDATE,
      status: "LIVE",
      registration: {
        status: "CONFIRMED",
        invited: false,
        slot: { index: 1, startsAt: "2027-01-15T09:10:00.000Z" },
        waitlistPosition: null,
        attendance: "IN_INTERVIEW",
        decision: null,
        queue: null,
        session: {
          visioUrl: "https://visio.example.com/salle",
          live: { available: false, provider: null, room: null },
        },
      },
    };
    assert.equal(isCandidateSpeedMeeting(waiting), true);
    assert.equal(
      isCandidateSpeedMeeting({
        ...waiting,
        registration: { ...waiting.registration, queue: { position: "1" } },
      }),
      false,
    );
  });
});

describe("Speed Meeting : client API (serveur local de test)", () => {
  const api = () => createSpeedMeetingsApi(createApiClient({ baseUrl }));

  it("candidat : fil, mes inscriptions, inscription en un clic, salle d'attente, consentement", async () => {
    received.splice(0);
    reply = { status: 200, body: { items: [CANDIDATE], nextCursor: null } };
    assert.equal((await api().feed("jeton")).ok, true);
    await api().feed("jeton", { mine: true, companyId: "co" });
    reply = { status: 200, body: { speedMeeting: CANDIDATE } };
    for (const action of ["register", "decline", "unregister", "check-in"] as const) {
      assert.equal((await api().act("jeton", "m1", action)).ok, true);
    }
    reply = { status: 200, body: { enabled: true } };
    assert.equal((await api().setConsent("jeton", true)).ok, true);
    assert.deepEqual(received, [
      "GET /v1/candidate/speed-meetings?limit=20",
      "GET /v1/candidate/speed-meetings?companyId=co&mine=true&limit=20",
      "POST /v1/candidate/speed-meetings/m1/register",
      "POST /v1/candidate/speed-meetings/m1/decline",
      "POST /v1/candidate/speed-meetings/m1/unregister",
      "POST /v1/candidate/speed-meetings/m1/check-in",
      'PUT /v1/candidate/speed-meeting-alerts {"enabled":true}',
    ]);
  });

  it("entreprise : création, publication, invitations collectives, déroulement, décision", async () => {
    received.splice(0);
    reply = { status: 201, body: { speedMeeting: RECRUITER } };
    const input = toSpeedMeetingInput({
      ...speedMeetingFormFrom(null),
      title: "Recrutement express",
      city: { ...REF("casa"), regionId: "r1" },
      date: "2027-01-15",
      startTime: "10:00",
      endTime: "11:00",
      places: "2",
    });
    assert.equal((await api().create("jeton", input)).ok, true);
    reply = { status: 200, body: { speedMeeting: RECRUITER } };
    await api().transition("jeton", "m1", "publish");
    reply = { status: 200, body: { invited: 2, skipped: [] } };
    const invited = await api().invite("jeton", "m1", ["v1", "v2"]);
    assert.equal(invited.ok && invited.data.invited, 2);
    reply = { status: 200, body: { items: [REGISTRATION], nextCursor: "c2" } };
    const page = await api().registrations("jeton", "m1", { cursor: "c1", status: "CONFIRMED" });
    assert.equal(page.ok && page.data.nextCursor, "c2");
    reply = { status: 200, body: { registration: REGISTRATION } };
    await api().attendance("jeton", "m1", "r1", "call");
    await api().decide("jeton", "m1", "r1", "HIRED");
    assert.equal(received[0]?.startsWith("POST /v1/recruiter/speed-meetings {"), true);
    assert.deepEqual(received.slice(1), [
      "POST /v1/recruiter/speed-meetings/m1/publish",
      'POST /v1/recruiter/speed-meetings/m1/invitations {"videoCvIds":["v1","v2"]}',
      "GET /v1/recruiter/speed-meetings/m1/registrations?status=CONFIRMED&cursor=c1&limit=20",
      "POST /v1/recruiter/speed-meetings/m1/registrations/r1/call",
      'PUT /v1/recruiter/speed-meetings/m1/registrations/r1/decision {"decision":"HIRED"}',
    ]);
    // Corps de création : aucun identifiant d'entreprise.
    assert.equal(received[0]?.includes("companyId"), false);
  });

  it("candidat : Speed Meetings recommandés, avec le score de compatibilité de l'API", async () => {
    received.splice(0);
    const match = {
      score: 95,
      components: MATCH_CRITERIA.map((criterion) => ({
        criterion,
        weight: 10,
        ratio: 1,
        points: 10,
        status: "MATCH",
        code: "X",
        details: {},
      })),
      reasons: [{ kind: "STRENGTH", criterion: "skills", code: "SKILLS_ALL", points: 30, lost: 0 }],
      weightsVersion: 1,
      engineVersion: 2,
      computedAt: "2026-10-16T10:00:00.000Z",
    };
    reply = { status: 200, body: { items: [{ speedMeeting: CANDIDATE, match }] } };
    const result = await api().recommended("jeton");
    assert.equal(result.ok && result.data.items[0]?.match.score, 95);
    assert.deepEqual(received, ["GET /v1/candidate/speed-meetings/recommended"]);
    // Score absent : erreur `parse` (jamais un classement sans explication).
    reply = { status: 200, body: { items: [{ speedMeeting: CANDIDATE }] } };
    assert.equal((await api().recommended("jeton")).ok, false);
  });

  it("réponse 2xx inattendue : erreur `parse`, jamais un statut douteux", async () => {
    reply = { status: 200, body: { speedMeeting: { ...CANDIDATE, status: "OPEN" } } };
    const result = await api().detail("jeton", "m1");
    assert.deepEqual(!result.ok && result.error, { kind: "parse", status: 200 });
  });

  it("erreurs de l'API → messages (401, 403, 404, 409, 400, 429, 5xx, réseau)", () => {
    const http = (status: number, errors: { path: string; code: string }[] = []): ApiError => ({
      kind: "http",
      status,
      problem: { type: "x", title: "x", status, code: "X", errors },
    });
    const cases: [ApiError, string][] = [
      [http(401), "speedMeetings.errors.sessionExpired"],
      [
        http(403, [{ path: "company", code: "restricted" }]),
        "speedMeetings.errors.companyRestricted",
      ],
      [http(403, [{ path: "company", code: "not_verified" }]), "speedMeetings.errors.notVerified"],
      [
        http(403, [{ path: "speedMeeting", code: "invitation_required" }]),
        "speedMeetings.errors.invitationOnly",
      ],
      [http(404), "speedMeetings.errors.notFound"],
      [http(409, [{ path: "company", code: "required" }]), "speedMeetings.errors.companyRequired"],
      [http(409, [{ path: "profile", code: "required" }]), "speedMeetings.errors.profileRequired"],
      [http(409, [{ path: "criteria", code: "not_eligible" }]), "speedMeetings.errors.notEligible"],
      [
        http(409, [{ path: "attendance", code: "interview_in_progress" }]),
        "speedMeetings.errors.interviewInProgress",
      ],
      [http(409, [{ path: "status", code: "too_early" }]), "speedMeetings.errors.tooEarly"],
      [
        http(409, [{ path: "date", code: "has_registrations" }]),
        "speedMeetings.errors.hasRegistrations",
      ],
      [
        http(409, [{ path: "status", code: "invalid_status" }]),
        "speedMeetings.errors.invalidStatus",
      ],
      [
        http(400, [{ path: "cityId", code: "unknown_or_inactive" }]),
        "speedMeetings.errors.referenceUnavailable",
      ],
      [http(400, [{ path: "places", code: "custom" }]), "speedMeetings.errors.invalidForm"],
      [http(429), "speedMeetings.errors.tooManyRequests"],
      [http(500), "speedMeetings.errors.unavailable"],
      [{ kind: "network", message: "x" }, "speedMeetings.errors.network"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeSpeedMeetingError(error).key, key, JSON.stringify(error));
    }
    assert.equal(describeSpeedMeetingError(http(401)).sessionExpired, true);
  });
});

describe("Speed Meeting : règles d'affichage (mêmes que l'API)", () => {
  it("candidat : inscription en un clic, confirmation d'invitation, désinscription, salle d'attente", () => {
    assert.equal(candidateActions(CANDIDATE).canRegister, true);
    assert.equal(candidateActions({ ...CANDIDATE, eligible: false }).canRegister, false);
    assert.equal(candidateActions({ ...CANDIDATE, access: "INVITATION" }).canRegister, false);
    const invited = {
      ...CANDIDATE,
      access: "INVITATION" as const,
      eligible: false,
      registration: {
        status: "INVITED" as const,
        invited: true,
        slot: null,
        waitlistPosition: null,
        attendance: "NONE" as const,
        decision: null,
        queue: null,
        session: null,
      },
    };
    assert.deepEqual(
      [
        candidateActions(invited).canRegister,
        candidateActions(invited).confirmsInvitation,
        candidateActions(invited).canDecline,
      ],
      [true, true, true],
    );
    const confirmed = {
      ...CANDIDATE,
      status: "LIVE" as const,
      registration: { ...invited.registration, status: "CONFIRMED" as const, invited: false },
    };
    assert.deepEqual(
      [
        candidateActions(confirmed).canRegister,
        candidateActions(confirmed).canUnregister,
        candidateActions(confirmed).canCheckIn,
      ],
      [false, true, true],
    );
    assert.equal(candidateActions({ ...confirmed, mode: "IN_PERSON" }).canCheckIn, false);
    const interviewed = {
      ...confirmed,
      registration: { ...confirmed.registration, attendance: "DONE" as const },
    };
    assert.equal(candidateActions(interviewed).canUnregister, false);
  });

  it("entreprise : cycle de vie, alerte (urgent seulement), déroulement et décisions", () => {
    assert.deepEqual(meetingActions({ ...RECRUITER, status: "DRAFT" }), {
      canEdit: true,
      canPublish: true,
      canAlert: false,
      canInvite: false,
      canOpen: false,
      canClose: false,
      canCancel: true,
    });
    assert.equal(meetingActions(RECRUITER).canAlert, true);
    assert.equal(meetingActions({ ...RECRUITER, urgent: false }).canAlert, false);
    assert.equal(meetingActions({ ...RECRUITER, access: "INVITATION" }).canAlert, false);
    assert.equal(meetingActions({ ...RECRUITER, status: "LIVE" }).canClose, true);
    assert.deepEqual(attendanceActions(REGISTRATION, "LIVE"), ["check-in", "no-show"]);
    assert.deepEqual(attendanceActions({ ...REGISTRATION, attendance: "CHECKED_IN" }, "LIVE"), [
      "call",
      "no-show",
    ]);
    assert.deepEqual(attendanceActions({ ...REGISTRATION, attendance: "IN_INTERVIEW" }, "LIVE"), [
      "finish",
    ]);
    assert.deepEqual(attendanceActions(REGISTRATION, "PUBLISHED"), []);
    assert.deepEqual(attendanceActions(REGISTRATION, "ENDED"), ["no-show"]);
    assert.deepEqual(attendanceActions({ status: "WAITLISTED", attendance: "NONE" }, "LIVE"), []);
    assert.equal(canDecide(REGISTRATION), false);
    assert.equal(canDecide({ attendance: "DONE" }), true);
    assert.equal(canDecide({ attendance: "NO_SHOW" }), true);
  });

  it("formulaire : une place par créneau, horaires, nombres, lien https ; envoi sans entreprise", () => {
    const form = {
      ...speedMeetingFormFrom(null),
      title: "Recrutement express",
      city: { ...REF("casa"), regionId: "r1" },
      date: "2027-01-15",
      startTime: "10:00",
      endTime: "11:00",
      places: "6",
    };
    assert.equal(slotCount(form), 6);
    assert.deepEqual(validateSpeedMeetingForm(form, "2026-10-05"), {});
    assert.equal(
      validateSpeedMeetingForm({ ...form, places: "7" }, "2026-10-05").places,
      "speedMeetings.form.exceedsSlots",
    );
    assert.equal(
      validateSpeedMeetingForm({ ...form, endTime: "09:00" }, "2026-10-05").endTime,
      "speedMeetings.form.endBeforeStart",
    );
    assert.equal(
      validateSpeedMeetingForm({ ...form, date: "2026-01-01" }, "2026-10-05").date,
      "speedMeetings.form.pastDate",
    );
    assert.equal(
      validateSpeedMeetingForm({ ...form, visioUrl: "http://x" }, "2026-10-05").visioUrl,
      "speedMeetings.form.httpsUrl",
    );
    assert.equal(
      validateSpeedMeetingForm({ ...form, interviewMinutes: "3" }, "2026-10-05").interviewMinutes,
      "speedMeetings.form.number",
    );
    const input = toSpeedMeetingInput({
      ...form,
      mode: "IN_PERSON",
      visioUrl: "https://x",
      alertReach: "",
    });
    assert.equal(input.visioUrl, null);
    assert.equal(input.alertReach, null);
    assert.deepEqual(input.criteria, {
      occupationId: null,
      regionId: null,
      minExperienceYears: null,
      skillIds: [],
      availableByEvent: false,
    });
    assert.deepEqual(speedMeetingFormFrom(RECRUITER).skills, [REF("js")]);
  });

  it("textes FR : chaque statut, mode, accès, inscription, présence, décision", () => {
    const keys = new Set(flattenKeys(fr));
    const groups: [string, readonly string[]][] = [
      ["speedMeetings.status", SPEED_MEETING_STATUSES],
      ["speedMeetings.mode", SPEED_MEETING_MODES],
      ["speedMeetings.access", SPEED_MEETING_ACCESS],
      ["speedMeetings.registration", REGISTRATION_STATUSES],
      ["speedMeetings.toast", REGISTRATION_STATUSES],
      ["speedMeetings.attendance", ATTENDANCES],
      ["speedMeetings.decision", SPEED_MEETING_DECISIONS],
      ["speedMeetings.attendanceAction", ["check-in", "call", "finish", "no-show"]],
      ["speedMeetings.recruiter.done", ["publish", "alert", "open", "close"]],
    ];
    for (const [prefix, values] of groups) {
      for (const value of values) assert.ok(keys.has(`${prefix}.${value}`), `${prefix}.${value}`);
    }
  });
});
