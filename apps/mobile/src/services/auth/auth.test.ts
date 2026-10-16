import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApiClient } from "../api/client.ts";
import type { ApiError } from "../api/types.ts";
import { createAuthApi } from "./authApi.ts";
import { describeAuthError } from "./authErrors.ts";

// Serveur local qui enregistre les requêtes et renvoie des réponses au format de apps/api (/v1/auth).
interface Received {
  method: string;
  path: string;
  authorization: string | undefined;
  contentType: string | undefined;
  body: unknown;
}
const received: Received[] = [];
let server: Server;
let baseUrl: string;

const GRANT = {
  session: { token: "t".repeat(43), expiresAt: "2026-10-27T00:00:00.000Z" },
  user: {
    id: "u1",
    role: "CANDIDATE",
    email: "a@example.com",
    phone: null,
    createdAt: "2026-09-27T00:00:00.000Z",
  },
};

// Réponse d'inscription et de renvoi (202) : destinataire masqué, comme `maskIdentifier` côté API.
const PENDING = {
  verification: {
    channel: "EMAIL",
    destination: "r***@example.com",
    expiresInSeconds: 600,
    resendAvailableInSeconds: 60,
  },
};

before(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        path: request.url ?? "",
        authorization: request.headers.authorization,
        contentType: request.headers["content-type"],
        body: raw === "" ? undefined : JSON.parse(raw),
      });
      if (request.url === "/v1/auth/logout") {
        response.writeHead(204).end();
        return;
      }
      if (request.url === "/v1/auth/me") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ user: GRANT.user }));
        return;
      }
      const pending = request.url === "/v1/auth/register" || request.url === "/v1/auth/resend-code";
      response.writeHead(pending ? 202 : 200, { "content-type": "application/json" });
      response.end(JSON.stringify(pending ? PENDING : GRANT));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("appels d'authentification (/v1/auth)", () => {
  it("inscription, vérification, renvoi, connexion : POST JSON, sans jeton", async () => {
    const api = createAuthApi(createApiClient({ baseUrl }));
    const consents = { terms: true, privacy: true, dataProcessing: true } as const;
    const register = await api.register({
      role: "RECRUITER",
      identifier: "r@example.com",
      password: "12345678",
      consents,
    });
    assert.deepEqual(register.ok && register.data, PENDING);
    const verify = await api.verify("r@example.com", "123456");
    assert.equal(verify.ok && verify.data.user.id, GRANT.user.id);
    const resend = await api.resendCode("r@example.com");
    assert.equal(resend.ok && resend.data.verification.resendAvailableInSeconds, 60);
    const login = await api.login("r@example.com", "12345678");
    assert.equal(login.ok && login.data.session.token, GRANT.session.token);

    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((c) => [c.method, c.path]),
      [
        ["POST", "/v1/auth/register"],
        ["POST", "/v1/auth/verify"],
        ["POST", "/v1/auth/resend-code"],
        ["POST", "/v1/auth/login"],
      ],
    );
    assert.ok(calls.every((c) => c.authorization === undefined));
    assert.ok(calls.every((c) => c.contentType === "application/json"));
    assert.deepEqual(calls[0]?.body, {
      role: "RECRUITER",
      identifier: "r@example.com",
      password: "12345678",
      consents,
    });
    assert.deepEqual(calls[1]?.body, { identifier: "r@example.com", code: "123456" });
    assert.deepEqual(calls[2]?.body, { identifier: "r@example.com" });
    assert.deepEqual(calls[3]?.body, { identifier: "r@example.com", password: "12345678" });
  });

  it("session (/me) et déconnexion : jeton envoyé en Authorization: Bearer ; 204 sans corps accepté", async () => {
    const api = createAuthApi(createApiClient({ baseUrl }));
    const me = await api.me("jeton-de-test");
    assert.equal(me.ok && me.data.user.role, "CANDIDATE");
    const logout = await api.logout("jeton-de-test");
    assert.equal(logout.ok && logout.status, 204);
    const calls = received.splice(0);
    assert.deepEqual(
      calls.map((c) => [c.method, c.path, c.authorization, c.body]),
      [
        ["GET", "/v1/auth/me", "Bearer jeton-de-test", undefined],
        ["POST", "/v1/auth/logout", "Bearer jeton-de-test", undefined],
      ],
    );
  });
});

describe("messages d'erreur (codes stables de l'API)", () => {
  const http = (code: string, extensions: Record<string, unknown> = {}): ApiError => ({
    kind: "http",
    status: 400,
    problem: { type: "urn:x", title: "x", status: 400, code, ...extensions },
  });

  it("codes d'authentification → clés i18n", () => {
    const cases: [ApiError, string][] = [
      [http("INVALID_CREDENTIALS"), "auth.errors.invalidCredentials"],
      [http("IDENTIFIER_ALREADY_REGISTERED"), "auth.errors.alreadyRegistered"],
      [http("VERIFICATION_CODE_EXPIRED"), "auth.errors.codeExpired"],
      [http("VERIFICATION_DELIVERY_UNAVAILABLE"), "auth.errors.deliveryUnavailable"],
      [http("UNAUTHORIZED"), "auth.errors.sessionExpired"],
      // Lot 3.K : compte suspendu par l'administration ; compte d'administration refusé dans l'application.
      [http("ACCOUNT_SUSPENDED"), "auth.errors.suspended"],
      [http("STAFF_ACCOUNT"), "auth.errors.staffAccount"],
      [http("CODE_INCONNU"), "auth.errors.unexpected"],
      [{ kind: "network", message: "x" }, "auth.errors.network"],
      [{ kind: "timeout", timeoutMs: 10_000 }, "auth.errors.timeout"],
      [{ kind: "config", reason: "x" }, "auth.errors.config"],
      [{ kind: "parse", status: 200 }, "auth.errors.unexpected"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeAuthError(error).key, key, JSON.stringify(error));
    }
  });

  it("API indisponible (5xx, relais) : message distinct de l'erreur inattendue", () => {
    const status = (code: number, problemCode?: string): ApiError => ({
      kind: "http",
      status: code,
      problem:
        problemCode === undefined
          ? undefined
          : { type: "urn:x", title: "x", status: code, code: problemCode },
    });
    const cases: [ApiError, string][] = [
      [status(503, "SERVICE_UNAVAILABLE"), "auth.errors.unavailable"],
      [status(500, "INTERNAL_ERROR"), "auth.errors.unavailable"],
      [status(502), "auth.errors.unavailable"],
      [status(504), "auth.errors.unavailable"],
      // Le code métier reste prioritaire sur le statut.
      [status(503, "VERIFICATION_DELIVERY_UNAVAILABLE"), "auth.errors.deliveryUnavailable"],
      [status(404), "auth.errors.unexpected"],
    ];
    for (const [error, key] of cases) {
      assert.equal(describeAuthError(error).key, key, JSON.stringify(error));
    }
  });

  it("compte non vérifié : bascule vers la saisie du code", () => {
    const view = describeAuthError(http("ACCOUNT_NOT_VERIFIED"));
    assert.equal(view.key, "auth.errors.notVerified");
    assert.equal(view.needsVerification, true);
  });

  it("code incorrect : essais restants ; dernier essai épuisé", () => {
    assert.deepEqual(
      describeAuthError(http("VERIFICATION_CODE_INVALID", { remainingAttempts: 3 })).params,
      { remaining: 3 },
    );
    assert.equal(
      describeAuthError(http("VERIFICATION_CODE_INVALID", { remainingAttempts: 0 })).key,
      "auth.errors.codeInvalidLast",
    );
  });

  it("trop de tentatives : délai d'attente transmis", () => {
    const view = describeAuthError(http("TOO_MANY_REQUESTS", { retryAfterSeconds: 42 }));
    assert.equal(view.key, "auth.errors.tooManyRequests");
    assert.deepEqual(view.params, { seconds: 42 });
  });

  it("identifiants invalides de la nouvelle API : message distinct d'une session expirée", () => {
    assert.equal(
      describeAuthError(http("UNAUTHORIZED", { reason: "INVALID_CREDENTIALS" })).key,
      "auth.errors.invalidCredentials",
    );
    assert.equal(describeAuthError(http("UNAUTHORIZED")).key, "auth.errors.sessionExpired");
  });

  it("validation serveur : erreur par champ, d'après le chemin (jamais la valeur)", () => {
    const view = describeAuthError(
      http("VALIDATION_FAILED", {
        errors: [
          { path: "identifier", code: "custom" },
          { path: "password", code: "too_small" },
          { path: "consents.privacy", code: "invalid_value" },
          { path: "inconnu", code: "x" },
        ],
      }),
    );
    assert.equal(view.key, "auth.errors.invalidForm");
    assert.deepEqual(view.fields, {
      identifier: "auth.errors.invalidIdentifier",
      password: "auth.errors.passwordLength",
      consents: "auth.errors.consentsRequired",
    });
  });
});

it("verification failures are distinct from an expired authenticated session", () => {
  const error = (code: string, reason?: string): ApiError => ({
    kind: "http",
    status: 401,
    problem: { type: "about:blank", title: "Unauthorized", status: 401, code, reason },
  });
  assert.equal(
    describeAuthError(error("UNAUTHORIZED", "INVALID_OR_EXPIRED_CODE")).key,
    "auth.errors.codeInvalidOrExpired",
  );
  assert.equal(describeAuthError(error("VERIFICATION_EXPIRED")).key, "auth.errors.codeExpired");
  assert.equal(
    describeAuthError(error("ACCOUNT_VERIFIED_LOGIN_REQUIRED")).key,
    "auth.errors.verifiedLoginRequired",
  );
  assert.equal(describeAuthError(error("UNAUTHORIZED")).key, "auth.errors.sessionExpired");
});
