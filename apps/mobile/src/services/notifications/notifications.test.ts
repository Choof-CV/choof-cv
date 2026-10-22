import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import {
  type DeviceRegistrationApi,
  type PushDevice,
  registerPush,
  unregisterPush,
} from "../push/pushRegistration.ts";
import {
  createNotificationsApi,
  isNotification,
  notificationTarget,
  pushTarget,
} from "./notifications.ts";
import { type AppNotification, NOTIFICATION_TYPES } from "./types.ts";

// Réponses de TEST uniquement, au format de apps/api/src/notifications/notifications.schemas.ts.
const NOTIFICATION: AppNotification = {
  id: "n1",
  type: "MESSAGE",
  read: false,
  createdAt: "2026-10-04T10:00:00.000Z",
  count: 2,
  status: null,
  invitationKind: null,
  target: {
    conversationId: "c1",
    applicationId: null,
    invitationId: null,
    videoCvId: null,
    reportId: null,
    speedMeetingId: null,
    jobOfferId: null,
  },
  jobTitle: "Offre test",
  companyName: "Entreprise test",
  candidateName: null,
  speedMeeting: null,
  announcement: null,
  removalReason: null,
  skillProposal: null,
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
      received.push(`${request.method ?? ""} ${request.url ?? ""} ${raw}`);
      response.writeHead(reply.status, { "content-type": "application/json" });
      response.end(reply.status === 204 ? "" : JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("notifications : client API (serveur local de test)", () => {
  it("liste, non lues, lecture ; réponses contrôlées", async () => {
    const api = createNotificationsApi(createApiClient({ baseUrl }));
    reply = { status: 200, body: { items: [NOTIFICATION], nextCursor: null } };
    const list = await api.list("jeton", { unreadOnly: true });
    assert.equal(list.ok && list.data.items[0]?.count, 2);
    reply = { status: 200, body: { unread: 3, unreadMessages: 1 } };
    assert.deepEqual((await api.unread("jeton")).ok, true);
    reply = { status: 200, body: { unread: 7, unreadMessages: 2, unreadSpeedMeetings: 3 } };
    const counters = await api.unread("jeton");
    assert.equal(counters.ok && counters.data.unreadSpeedMeetings, 3);
    for (const invalid of ["3", -1, 1.5, null]) {
      reply = { status: 200, body: { unread: 7, unreadMessages: 2, unreadSpeedMeetings: invalid } };
      assert.equal((await api.unread("jeton")).ok, false);
    }
    reply = { status: 200, body: { unread: "3" } };
    assert.equal((await api.unread("jeton")).ok, false);
    reply = { status: 200, body: { notification: { ...NOTIFICATION, read: true } } };
    const read = await api.read("jeton", "n1");
    assert.equal(read.ok && read.data.notification.read, true);
    reply = {
      status: 200,
      body: { items: [{ ...NOTIFICATION, type: "PROMOTION" }], nextCursor: null },
    };
    assert.equal((await api.list("jeton")).ok, false);
    assert.ok(
      received.some((line) => line.startsWith("GET /v1/notifications?unreadOnly=true&limit=20")),
    );
    assert.ok(received.some((line) => line.startsWith("POST /v1/notifications/n1/read")));
  });

  it("appareil : enregistrement (plateforme, jeton), retrait", async () => {
    const api = createNotificationsApi(createApiClient({ baseUrl }));
    reply = { status: 204, body: null };
    received.splice(0);
    await api.registerDevice("jeton", "IOS", "apns-token-0123456789");
    await api.unregisterDevice("jeton", "apns-token-0123456789");
    assert.deepEqual(received, [
      'POST /v1/devices {"platform":"IOS","token":"apns-token-0123456789"}',
      'POST /v1/devices/unregister {"token":"apns-token-0123456789"}',
    ]);
  });
});

describe("notifications : écran ouvert selon le type et le rôle", () => {
  it("conversation, candidature, invitation ; rien pour un objet absent ou un autre rôle", () => {
    const target = (patch: Partial<AppNotification>, role: "CANDIDATE" | "RECRUITER") =>
      notificationTarget({ ...NOTIFICATION, ...patch }, role);
    assert.deepEqual(target({}, "CANDIDATE"), {
      screen: "Conversation",
      params: { conversationId: "c1" },
    });
    assert.deepEqual(
      target(
        {
          type: "APPLICATION_STATUS",
          target: {
            conversationId: null,
            applicationId: "a1",
            invitationId: null,
            videoCvId: null,
            reportId: null,
            speedMeetingId: null,
            jobOfferId: null,
          },
        },
        "CANDIDATE",
      ),
      { screen: "ApplicationDetail", params: { applicationId: "a1" } },
    );
    assert.deepEqual(
      target(
        {
          type: "APPLICATION_RECEIVED",
          target: {
            conversationId: null,
            applicationId: "a1",
            invitationId: null,
            videoCvId: null,
            reportId: null,
            speedMeetingId: null,
            jobOfferId: null,
          },
        },
        "RECRUITER",
      ),
      { screen: "RecruiterApplicationDetail", params: { applicationId: "a1" } },
    );
    assert.deepEqual(
      target(
        {
          type: "INVITATION",
          target: {
            conversationId: null,
            applicationId: null,
            invitationId: "i1",
            videoCvId: null,
            reportId: null,
            speedMeetingId: null,
            jobOfferId: null,
          },
        },
        "CANDIDATE",
      ),
      {
        screen: "InvitationDetail",
        params: { invitationId: "i1" },
      },
    );
    assert.deepEqual(target({ type: "INVITATION_RESPONSE" }, "RECRUITER"), {
      screen: "RecruiterInvitations",
      params: undefined,
    });
    assert.equal(
      target(
        {
          type: "APPLICATION_STATUS",
          target: {
            conversationId: null,
            applicationId: "a1",
            invitationId: null,
            videoCvId: null,
            reportId: null,
            speedMeetingId: null,
            jobOfferId: null,
          },
        },
        "RECRUITER",
      ),
      null,
    );
    assert.equal(
      target(
        {
          target: {
            conversationId: null,
            applicationId: null,
            invitationId: null,
            videoCvId: null,
            reportId: null,
            speedMeetingId: null,
            jobOfferId: null,
          },
        },
        "CANDIDATE",
      ),
      null,
    );
  });

  it("décisions de l'administration : onglet Profil de l'espace concerné ; signalement sans écran", () => {
    const decision = (patch: Partial<AppNotification>, role: "CANDIDATE" | "RECRUITER") =>
      notificationTarget(
        {
          ...NOTIFICATION,
          target: {
            conversationId: null,
            applicationId: null,
            invitationId: null,
            videoCvId: null,
            reportId: null,
            speedMeetingId: null,
            jobOfferId: null,
          },
          ...patch,
        },
        role,
      );
    const profile = { screen: "ProfileTab", params: undefined };
    assert.deepEqual(
      decision({ type: "COMPANY_VERIFICATION", status: "RESTRICTED" }, "RECRUITER"),
      profile,
    );
    assert.equal(decision({ type: "COMPANY_VERIFICATION" }, "CANDIDATE"), null);
    assert.deepEqual(
      decision({ type: "VIDEO_CV_MODERATION", status: "REFUSED" }, "CANDIDATE"),
      profile,
    );
    assert.equal(decision({ type: "VIDEO_CV_MODERATION" }, "RECRUITER"), null);
    assert.equal(decision({ type: "REPORT_HANDLED", status: "RESOLVED" }, "CANDIDATE"), null);
    assert.equal(decision({ type: "REPORT_HANDLED", status: "DISMISSED" }, "RECRUITER"), null);
  });

  it("push touché : données du push → écran ; données inconnues ignorées", () => {
    assert.deepEqual(
      pushTarget({ notificationId: "n1", type: "MESSAGE", conversationId: "c1" }, "RECRUITER"),
      {
        screen: "Conversation",
        params: { conversationId: "c1" },
      },
    );
    assert.deepEqual(
      pushTarget(
        {
          type: "INVITATION",
          invitationId: "i1",
          videoCvId: null,
          reportId: null,
          speedMeetingId: null,
          jobOfferId: null,
        },
        "CANDIDATE",
      ),
      {
        screen: "InvitationDetail",
        params: { invitationId: "i1" },
      },
    );
    assert.equal(pushTarget({ type: "PROMOTION" }, "CANDIDATE"), null);
    assert.equal(pushTarget(undefined, "CANDIDATE"), null);
  });

  it("nouveaux talents (D-074) : nombre et offre lus ; fil des talents du recruteur ; textes FR et singulier", () => {
    const digest: AppNotification = {
      ...NOTIFICATION,
      type: "TALENT_DIGEST",
      count: 3,
      companyName: null,
      target: { ...NOTIFICATION.target, conversationId: null, jobOfferId: "j1" },
    };
    assert.equal(isNotification(digest), true);
    assert.deepEqual(notificationTarget(digest, "RECRUITER"), {
      screen: "TalentsTab",
      params: undefined,
    });
    assert.equal(notificationTarget(digest, "CANDIDATE"), null);
    assert.deepEqual(pushTarget({ notificationId: "n2", type: "TALENT_DIGEST" }, "RECRUITER"), {
      screen: "TalentsTab",
      params: undefined,
    });
    const keys = new Set(flattenKeys(fr));
    assert.ok(keys.has("notifications.items.TALENT_DIGEST_ONE"));
    assert.ok(fr.notifications.items.TALENT_DIGEST.includes("{{count}}"));
    for (const key of ["title", "hint", "label", "WEEKLY", "DAILY", "OFF"]) {
      assert.ok(keys.has(`account.talentDigest.${key}`), key);
    }
  });

  it("formes du contrat ; textes FR de chaque type", () => {
    assert.equal(isNotification(NOTIFICATION), true);
    assert.equal(
      isNotification({ ...NOTIFICATION, status: "SHORTLISTED", type: "APPLICATION_STATUS" }),
      true,
    );
    assert.equal(isNotification({ ...NOTIFICATION, target: null }), false);
    // Lot 3.K : décisions de l'administration (statut et cibles CV vidéo / signalement).
    const decision = {
      ...NOTIFICATION,
      type: "VIDEO_CV_MODERATION",
      count: null,
      status: "REFUSED",
      target: {
        conversationId: null,
        applicationId: null,
        invitationId: null,
        videoCvId: "v1",
        reportId: null,
        speedMeetingId: null,
        jobOfferId: null,
      },
    };
    assert.equal(isNotification(decision), true);
    assert.equal(
      isNotification({ ...decision, type: "REPORT_HANDLED", status: "DISMISSED" }),
      true,
    );
    assert.equal(isNotification({ ...decision, status: "BANNED" }), false);
    assert.equal(
      isNotification({ ...decision, target: { ...decision.target, reportId: 7 } }),
      false,
    );
    const withoutVideo: Record<string, unknown> = { ...decision.target };
    delete withoutVideo["videoCvId"];
    assert.equal(isNotification({ ...decision, target: withoutVideo }), false);
    const keys = new Set(flattenKeys(fr));
    const NESTED = [
      "INVITATION",
      "COMPANY_VERIFICATION",
      "REPORT_HANDLED",
      "SPEED_MEETING",
      "SKILL_PROPOSAL",
    ];
    for (const status of ["APPROVED", "REJECTED"]) {
      assert.ok(keys.has(`notifications.items.SKILL_PROPOSAL.${status}`), status);
    }
    for (const type of NOTIFICATION_TYPES.filter((type) => !NESTED.includes(type))) {
      assert.ok(keys.has(`notifications.items.${type}`), type);
    }
    for (const status of ["VERIFIED", "REJECTED", "RESTRICTED"]) {
      assert.ok(keys.has(`notifications.items.COMPANY_VERIFICATION.${status}`), status);
    }
    for (const kind of [
      "ALERT",
      "INVITATION",
      "PROMOTED",
      "CANCELLED",
      "REMINDER_EVENT",
      "REMINDER_SLOT",
      "CALLED",
      "DECISION",
      "REMOVED",
    ]) {
      assert.ok(keys.has(`notifications.items.SPEED_MEETING.${kind}`), kind);
    }
    // Lot 9 : notification de Speed Meeting (événement, intitulé, début, urgence, décision).
    const speed = {
      ...NOTIFICATION,
      type: "SPEED_MEETING",
      count: null,
      target: { ...NOTIFICATION.target, conversationId: null, speedMeetingId: "m1" },
      speedMeeting: {
        kind: "ALERT",
        title: "Recrutement express",
        startsAt: "2027-01-15T09:00:00.000Z",
        urgent: true,
        decision: null,
      },
    };
    assert.equal(isNotification(speed), true);
    assert.equal(
      isNotification({ ...speed, speedMeeting: { ...speed.speedMeeting, kind: "PROMO" } }),
      false,
    );
    assert.equal(
      isNotification({ ...speed, speedMeeting: { ...speed.speedMeeting, decision: "HIRED" } }),
      true,
    );
    assert.deepEqual(notificationTarget(speed as AppNotification, "CANDIDATE"), {
      screen: "SpeedMeetingDetail",
      params: { speedMeetingId: "m1" },
    });
    // Entreprise : événement retiré par la modération → son tableau de bord (SM-10).
    assert.deepEqual(notificationTarget(speed as AppNotification, "RECRUITER"), {
      screen: "RecruiterSpeedMeeting",
      params: { speedMeetingId: "m1" },
    });
    assert.equal(
      isNotification({ ...speed, speedMeeting: { ...speed.speedMeeting, kind: "REMOVED" } }),
      true,
    );
    assert.deepEqual(pushTarget({ type: "SPEED_MEETING", speedMeetingId: "m1" }, "CANDIDATE"), {
      screen: "SpeedMeetingDetail",
      params: { speedMeetingId: "m1" },
    });
    for (const status of ["RESOLVED", "DISMISSED"]) {
      assert.ok(keys.has(`notifications.items.REPORT_HANDLED.${status}`), status);
    }
    for (const kind of ["APPLY", "INTERVIEW", "INFO_REQUEST"]) {
      assert.ok(keys.has(`notifications.items.INVITATION.${kind}`), kind);
    }
  });
});

describe("push : enregistrement de l'appareil (doublures, aucun push réel)", () => {
  const ok: ApiResult<undefined> = {
    ok: true,
    data: undefined,
    status: 204,
    requestId: "r",
    durationMs: 1,
  };
  const failed: ApiResult<undefined> = {
    ok: false,
    error: { kind: "network", message: "x" },
    requestId: "r",
    durationMs: 1,
  };
  const device = (patch: Partial<PushDevice> = {}): PushDevice & { asked: number } => {
    const fake = {
      asked: 0,
      supported: () => true,
      permission: () => Promise.resolve("undetermined" as const),
      requestPermission: () => {
        fake.asked += 1;
        return Promise.resolve("granted" as const);
      },
      token: () => Promise.resolve({ platform: "IOS" as const, token: "apns-token-0123456789" }),
      ...patch,
    };
    return fake;
  };
  const api = (result: ApiResult<undefined> = ok) => {
    const calls: string[] = [];
    const registration: DeviceRegistrationApi = {
      registerDevice: (session, platform, token) => {
        calls.push(`register ${session} ${platform} ${token}`);
        return Promise.resolve(result);
      },
      unregisterDevice: (session, token) => {
        calls.push(`unregister ${session} ${token}`);
        return Promise.resolve(result);
      },
    };
    return { registration, calls };
  };

  it("autorisation demandée une fois, jeton natif envoyé à l'API pour la session", async () => {
    const fake = device();
    const { registration, calls } = api();
    assert.deepEqual(await registerPush(fake, registration, "session"), {
      status: "registered",
      deviceToken: "apns-token-0123456789",
    });
    assert.equal(fake.asked, 1);
    assert.deepEqual(calls, ["register session IOS apns-token-0123456789"]);
  });

  it("Expo Go (non pris en charge) : rien demandé ; refus respecté : aucun envoi", async () => {
    const { registration, calls } = api();
    const expoGo = device({ supported: () => false });
    assert.deepEqual(await registerPush(expoGo, registration, "session"), {
      status: "unsupported",
    });
    assert.equal(expoGo.asked, 0);
    const refused = device({ permission: () => Promise.resolve("denied") });
    assert.deepEqual(await registerPush(refused, registration, "session"), { status: "denied" });
    assert.equal(refused.asked, 0);
    assert.deepEqual(calls, []);
  });

  it("échec du jeton ou de l'API : sans effet sur l'application ; retrait à la déconnexion", async () => {
    const { registration } = api(failed);
    assert.deepEqual(await registerPush(device(), registration, "session"), { status: "failed" });
    const broken = device({ token: () => Promise.reject(new Error("aucun jeton")) });
    assert.deepEqual(await registerPush(broken, api().registration, "session"), {
      status: "failed",
    });
    const removal = api();
    await unregisterPush(removal.registration, "session", "apns-token-0123456789");
    await unregisterPush(removal.registration, "session", null);
    assert.deepEqual(removal.calls, ["unregister session apns-token-0123456789"]);
  });
});
