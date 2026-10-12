import assert from "node:assert/strict";
import { test } from "node:test";
import type { ApiClient } from "../api/client.ts";
import { createLiveApi, isLiveView } from "./live.ts";

const room = { id: "iv_1", token: "a.b.c", url: "wss://live.example.test" };

test("isLiveView : salle avec adresse chiffrée (wss) seulement", () => {
  assert.equal(isLiveView({ available: true, provider: "livekit", room }), true);
  assert.equal(isLiveView({ available: false, provider: null, room: null }), true);
  assert.equal(
    isLiveView({ available: true, provider: "livekit", room: { ...room, url: "ws://x" } }),
    false,
  );
  assert.equal(
    isLiveView({ available: true, provider: "livekit", room: { ...room, token: "" } }),
    false,
  );
});

function fakeClient(responses: Record<string, unknown>) {
  const calls: string[] = [];
  const client = {
    get: (path: string) => {
      calls.push(path);
      return Promise.resolve({
        ok: true,
        status: 200,
        data: responses[path],
        requestId: "r",
        durationMs: 1,
      });
    },
  } as unknown as ApiClient;
  return { calls, client };
}

test("salle : bonne route selon l'origine de l'entretien", async () => {
  const live = { available: true, provider: "livekit", room };
  const { calls, client } = fakeClient({
    "/v1/candidate/invitations/i1/live": { live },
    "/v1/recruiter/invitations/i1/live": { live },
    "/v1/recruiter/speed-meetings/m1/registrations/r1/live": { live },
    "/v1/candidate/speed-meetings/m1": {
      speedMeeting: { registration: { session: { visioUrl: null, live } } },
    },
  });
  const api = createLiveApi(client);
  for (const source of [
    { kind: "interview", role: "CANDIDATE", invitationId: "i1" },
    { kind: "interview", role: "RECRUITER", invitationId: "i1" },
    { kind: "speedMeeting", role: "RECRUITER", speedMeetingId: "m1", registrationId: "r1" },
    { kind: "speedMeeting", role: "CANDIDATE", speedMeetingId: "m1" },
  ] as const) {
    const result = await api.room("jeton", source);
    assert.equal(result.ok && result.data.room?.id, "iv_1");
  }
  assert.deepEqual(calls, [
    "/v1/candidate/invitations/i1/live",
    "/v1/recruiter/invitations/i1/live",
    "/v1/recruiter/speed-meetings/m1/registrations/r1/live",
    "/v1/candidate/speed-meetings/m1",
  ]);
});

test("candidat d'un Speed Meeting pas encore appelé : aucune salle", async () => {
  const { client } = fakeClient({
    "/v1/candidate/speed-meetings/m1": { speedMeeting: { registration: { session: null } } },
  });
  const result = await createLiveApi(client).room("jeton", {
    kind: "speedMeeting",
    role: "CANDIDATE",
    speedMeetingId: "m1",
  });
  assert.deepEqual(result.ok && result.data, { available: false, provider: null, room: null });
});
