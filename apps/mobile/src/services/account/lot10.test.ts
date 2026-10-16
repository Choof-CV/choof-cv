import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { createAuthApi } from "../auth/authApi.ts";
import { describeAuthError } from "../auth/authErrors.ts";
import {
  CONTENT_KINDS,
  createContentApi,
  isAppConfig,
  isBelowMinimum,
} from "../content/content.ts";
import { createDiscoveryApi } from "../discovery/discoveryApi.ts";
import { isNotification, notificationTarget } from "../notifications/notifications.ts";
import type { AppNotification } from "../notifications/types.ts";
import { createAccountApi, describeAccountError, isDataRequest, isPreferences } from "./account.ts";

// Lot 10 (écarts MVP) : réponses de TEST uniquement, au format de l'API (apps/api/src/{account,admin-platform}).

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
      response.end(reply.status === 204 ? undefined : JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const http = (
  status: number,
  code: string,
  errors: { path: string; code: string }[] = [],
): ApiError => ({
  kind: "http",
  status,
  problem: { type: "x", title: "x", status, code, errors },
});

describe("récupération du mot de passe (§9.2)", () => {
  it("demande d'un code puis nouveau mot de passe ; compte en suppression : message dédié", async () => {
    const auth = createAuthApi(createApiClient({ baseUrl }));
    received.splice(0);
    reply = {
      status: 202,
      body: {
        verification: {
          channel: "EMAIL",
          destination: "a***@example.com",
          expiresInSeconds: 600,
          resendAvailableInSeconds: 60,
        },
      },
    };
    assert.equal((await auth.forgotPassword("alice@example.com")).ok, true);
    reply = { status: 204, body: null };
    assert.equal((await auth.resetPassword("alice@example.com", "123456", "nouveau-mdp")).ok, true);
    assert.deepEqual(received, [
      'POST /v1/auth/password/forgot {"identifier":"alice@example.com"}',
      'POST /v1/auth/password/reset {"identifier":"alice@example.com","code":"123456","password":"nouveau-mdp"}',
    ]);
    assert.equal(
      describeAuthError(http(403, "ACCOUNT_DELETION_PENDING")).key,
      "auth.errors.deletionPending",
    );
    assert.equal(
      describeAuthError(http(400, "VERIFICATION_CODE_EXPIRED")).key,
      "auth.errors.codeExpired",
    );
  });
});

describe("compte de la session (§5, §6.1, §11, §13)", () => {
  it("préférences : langue et push par catégorie ; demandes sur les données ; formes contrôlées", async () => {
    const push = { messages: true, invitations: false, speedMeetings: true };
    assert.equal(isPreferences({ language: "ar", push }), true);
    assert.equal(isPreferences({ language: "en", push }), false);
    assert.equal(isPreferences({ language: null, push: { messages: true } }), false);
    assert.equal(
      isDataRequest({
        id: "r1",
        kind: "DELETION",
        status: "PENDING",
        createdAt: "2026-10-05",
        handledAt: null,
      }),
      true,
    );
    assert.equal(
      isDataRequest({
        id: "r1",
        kind: "PURGE",
        status: "PENDING",
        createdAt: "x",
        handledAt: null,
      }),
      false,
    );
    const account = createAccountApi(createApiClient({ baseUrl }));
    received.splice(0);
    reply = { status: 200, body: { language: "fr", push } };
    assert.equal((await account.setPreferences("jeton", { language: "fr", push })).ok, true);
    reply = {
      status: 202,
      body: {
        request: {
          id: "r1",
          kind: "DELETION",
          status: "PENDING",
          createdAt: "2026-10-05",
          handledAt: null,
        },
      },
    };
    assert.equal((await account.requestDeletion("jeton", "secret")).ok, true);
    reply = { status: 200, body: { format: "autre" } };
    const odd = await account.exportData("jeton");
    assert.deepEqual(!odd.ok && odd.error, { kind: "parse", status: 200 });
    assert.equal(
      received[0],
      `PUT /v1/account/preferences ${JSON.stringify({ language: "fr", push })}`,
    );
    assert.equal(received[1], 'POST /v1/account/deletion-request {"password":"secret"}');
    assert.equal(
      describeAccountError(
        http(400, "VALIDATION_FAILED", [{ path: "password", code: "invalid_password" }]),
      ).key,
      "account.errors.invalidPassword",
    );
    assert.equal(describeAccountError(http(401, "UNAUTHORIZED")).sessionExpired, true);
    assert.equal(
      describeAccountError(http(503, "SERVICE_UNAVAILABLE")).key,
      "account.errors.unavailable",
    );
  });
});

describe("contenus et versions minimales (§10)", () => {
  it("pages publiques sans session ; bannières avec session ; configuration de l'application", async () => {
    const content = createContentApi(createApiClient({ baseUrl }));
    received.splice(0);
    reply = {
      status: 200,
      body: {
        page: {
          kind: "TERMS",
          language: "fr",
          title: "Conditions",
          body: "Texte.",
          version: 2,
          publishedAt: "2026-10-05T00:00:00.000Z",
          updatedAt: "2026-10-05T00:00:00.000Z",
        },
      },
    };
    assert.equal((await content.page("TERMS", "fr")).ok, true);
    reply = { status: 200, body: { minVersion: { ios: "1.2.0", android: null } } };
    assert.equal((await content.appConfig()).ok, true);
    assert.deepEqual(received, ["GET /v1/content/pages/TERMS?language=fr", "GET /v1/app/config"]);
    assert.equal(isAppConfig({ minVersion: { ios: 1 } }), false);
  });

  it("comparaison de versions : bloquante seulement sous la version minimale connue", () => {
    assert.equal(isBelowMinimum("1.1.9", "1.2.0"), true);
    assert.equal(isBelowMinimum("1.2.0", "1.2.0"), false);
    assert.equal(isBelowMinimum("2.0.0", "1.9.9"), false);
    assert.equal(isBelowMinimum("1.10.0", "1.9.0"), false);
    assert.equal(isBelowMinimum("0.0.0", null), false);
    assert.equal(isBelowMinimum(null, "1.0.0"), false);
    assert.equal(isBelowMinimum("dev", "1.0.0"), false);
  });
});

describe("fil de découverte (§7.2) et notifications (§10)", () => {
  it("ignorer, rétablir, vue, profils ignorés : routes du recruteur de la session", async () => {
    const discovery = createDiscoveryApi(createApiClient({ baseUrl }));
    received.splice(0);
    reply = { status: 204, body: null };
    await discovery.dismiss("jeton", "v1");
    await discovery.undismiss("jeton", "v1");
    await discovery.recordView("jeton", "v1");
    reply = { status: 200, body: { items: [], nextCursor: null } };
    assert.equal((await discovery.dismissals("jeton")).ok, true);
    assert.deepEqual(received, [
      "POST /v1/recruiter/candidates/v1/dismiss",
      "DELETE /v1/recruiter/candidates/v1/dismiss",
      "POST /v1/recruiter/candidates/v1/view",
      "GET /v1/recruiter/candidate-dismissals?limit=20",
    ]);
  });

  it("communication, offre retirée, compétence proposée : formes et écran ouvert selon le rôle", () => {
    const base: AppNotification = {
      id: "n1",
      type: "JOB_OFFER_REMOVED",
      read: false,
      createdAt: "2026-10-05T00:00:00.000Z",
      count: null,
      status: null,
      invitationKind: null,
      target: {
        conversationId: null,
        applicationId: null,
        invitationId: null,
        videoCvId: null,
        reportId: null,
        speedMeetingId: null,
        jobOfferId: "j1",
      },
      jobTitle: "Offre test",
      companyName: null,
      candidateName: null,
      speedMeeting: null,
      announcement: null,
      removalReason: "Offre trompeuse.",
      skillProposal: null,
    };
    assert.equal(isNotification(base), true);
    assert.deepEqual(notificationTarget(base, "RECRUITER"), {
      screen: "RecruiterJobDetail",
      params: { jobId: "j1" },
    });
    const announcement = {
      ...base,
      type: "ANNOUNCEMENT" as const,
      announcement: { title: "T", body: "B" },
    };
    assert.equal(isNotification(announcement), true);
    assert.equal(notificationTarget(announcement, "CANDIDATE"), null);
    const skill = {
      ...base,
      type: "SKILL_PROPOSAL" as const,
      skillProposal: {
        label: "Kotlin",
        status: "APPROVED" as const,
        addedToProfile: true,
        reason: null,
      },
    };
    assert.equal(isNotification(skill), true);
    assert.deepEqual(notificationTarget(skill, "CANDIDATE"), {
      screen: "ProfileTab",
      params: undefined,
    });
    assert.equal(
      isNotification({ ...skill, skillProposal: { label: "K", status: "MAYBE" } }),
      false,
    );
  });

  it("textes FR : recherche de mot de passe, compte, contenus, mise à jour, ignorer", () => {
    const keys = new Set(flattenKeys(fr));
    for (const kind of CONTENT_KINDS) assert.ok(keys.has(`content.kinds.${kind}`), kind);
    for (const key of [
      "auth.login.forgot",
      "auth.forgot.codeSent",
      "auth.errors.deletionPending",
      "account.data.deleteWarning",
      "account.notifications.speedMeetings",
      "update.message",
      "discovery.dismissedToast",
      "recruiter.job.removedReason",
      "navigation.forgotPassword",
      "navigation.recruiterCandidateDismissals",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
