import assert from "node:assert/strict";
import { test } from "node:test";
import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/types.ts";
import { createRecipeAuthApi } from "./recipeAuthApi.ts";

const ok = <T>(data: T): ApiResult<T> => ({
  ok: true,
  data,
  status: 200,
  requestId: "test",
  durationMs: 1,
});
function fixture(overrides: Partial<Record<string, ApiResult<unknown>>> = {}) {
  const requests: { path: string; body?: unknown }[] = [];
  const client = {
    baseUrl: "http://192.168.1.8:3000",
    get: async (path: string) =>
      path === "/v1/auth/legal"
        ? ok({ version: "2026-10-07" })
        : ok({
            id: "candidate-id",
            role: "candidate",
            email: "amina@example.test",
            createdAt: "2026-10-07T10:00:00Z",
          }),
    post: async (path: string, body?: unknown) => {
      requests.push({ path, body });
      const override = overrides[path];
      if (override) return override;
      return path === "/v1/auth/login"
        ? ok({ token: "opaque-token", expiresAt: "2026-10-07T18:00:00Z" })
        : path === "/v1/auth/signup" ||
            path === "/v1/auth/resend" ||
            path === "/v1/auth/forgot-password"
          ? ok({ challengeId: `challenge-${requests.length}` })
          : ok({ ok: true });
    },
  } as unknown as ApiClient;
  return { api: createRecipeAuthApi(client), requests };
}

test("original three-step registration maps role and legal versions, then verifies and grants the real session", async () => {
  const { api, requests } = fixture();
  const registered = await api.register({
    role: "CANDIDATE",
    identifier: "amina@example.test",
    password: "long-password-123",
    language: "ar",
    consents: { terms: true, privacy: true, dataProcessing: true },
    consentDocuments: { TERMS: "terms", PRIVACY: "privacy", DATA_PROCESSING: "processing" },
  });
  assert.ok(registered.ok);
  assert.equal(registered.data.verification.channel, "EMAIL");
  assert.equal(registered.data.verification.destination, "a***@example.test");
  assert.deepEqual(requests[0]?.body, {
    email: "amina@example.test",
    password: "long-password-123",
    name: "amina",
    role: "candidate",
    language: "ar",
    termsVersion: "2026-10-07",
    privacyVersion: "2026-10-07",
    processingConsent: true,
    consentDocuments: { terms: "terms", privacy: "privacy", dataProcessing: "processing" },
  });
  await api.resendCode("amina@example.test");
  const verified = await api.verify("amina@example.test", "123456");
  assert.ok(verified.ok);
  assert.equal(verified.data.user.role, "CANDIDATE");
  assert.equal(verified.data.session.token, "opaque-token");
  assert.deepEqual(requests.find((item) => item.path === "/v1/auth/verify")?.body, {
    challengeId: "challenge-2",
    code: "123456",
  });
  assert.equal((await api.verify("amina@example.test", "123456")).ok, false);
});

test("verification and reset challenges cannot be used interchangeably", async () => {
  const { api, requests } = fixture();
  await api.forgotPassword("amina@example.test");
  assert.equal((await api.verify("amina@example.test", "123456")).ok, false);
  assert.equal(
    (await api.resetPassword("other@example.test", "123456", "long-password-123")).ok,
    false,
  );
  assert.equal(
    (await api.resetPassword("amina@example.test", "123456", "long-password-123")).ok,
    true,
  );
  assert.equal(
    (await api.resetPassword("amina@example.test", "123456", "long-password-123")).ok,
    false,
  );
  assert.deepEqual(requests.find((item) => item.path === "/v1/auth/reset-password")?.body, {
    challengeId: "challenge-1",
    code: "123456",
    password: "long-password-123",
  });
});

test("restoration maps a server-owned user and refuses unexpected roles or response shapes", async () => {
  const { api } = fixture();
  const restored = await api.me("opaque-token");
  assert.ok(restored.ok);
  assert.equal(restored.data.user.createdAt, "2026-10-07T10:00:00Z");
  let revoked = false;
  const client = {
    post: async (path: string) => {
      if (path.endsWith("logout")) revoked = true;
      return ok({ token: "staff", expiresAt: "2026-10-07T18:00:00Z" });
    },
    get: async () =>
      ok({
        id: "admin-id",
        role: "admin",
        email: "admin@example.test",
        createdAt: "2026-10-07T10:00:00Z",
      }),
  } as unknown as ApiClient;
  assert.equal(
    (await createRecipeAuthApi(client).login("admin@example.test", "long-password-123")).ok,
    false,
  );
  assert.equal(revoked, true);
});

test("successful verification survives failed automatic login and consumes the code once", async () => {
  const denied: ApiResult<unknown> = {
    ok: false,
    error: {
      kind: "http",
      status: 401,
      problem: {
        type: "about:blank",
        title: "Unauthorized",
        status: 401,
        code: "UNAUTHORIZED",
        reason: "INVALID_CREDENTIALS",
      },
    },
    requestId: "failed-login",
    durationMs: 700,
  };
  const { api, requests } = fixture({ "/v1/auth/login": denied });
  await api.register({
    role: "CANDIDATE",
    identifier: "amina@example.test",
    password: "new-password-123",
    consents: { terms: true, privacy: true, dataProcessing: true },
    consentDocuments: { TERMS: "terms", PRIVACY: "privacy", DATA_PROCESSING: "processing" },
  });
  const verified = await api.verify("amina@example.test", "123456");
  assert.equal(verified.ok, false);
  if (verified.ok || verified.error.kind !== "http") throw new Error("Expected login handoff");
  assert.equal(verified.error.problem?.code, "ACCOUNT_VERIFIED_LOGIN_REQUIRED");
  assert.equal(verified.requestId, "failed-login");
  await api.verify("amina@example.test", "123456");
  assert.equal(requests.filter((item) => item.path === "/v1/auth/verify").length, 1);
  assert.equal(requests.filter((item) => item.path === "/v1/auth/login").length, 1);
});

test("a resent code verifies after reopening the app without a cached password", async () => {
  const { api, requests } = fixture();
  await api.resendCode("amina@example.test");
  const verified = await api.verify("amina@example.test", "123456");
  assert.equal(verified.ok, false);
  if (verified.ok || verified.error.kind !== "http") throw new Error("Expected login handoff");
  assert.equal(verified.error.problem?.code, "ACCOUNT_VERIFIED_LOGIN_REQUIRED");
  assert.equal(requests.filter((item) => item.path === "/v1/auth/verify").length, 1);
  assert.equal(requests.filter((item) => item.path === "/v1/auth/login").length, 0);
});

test("an incorrect code remains retryable and never claims the account is verified", async () => {
  const denied: ApiResult<unknown> = {
    ok: false,
    error: {
      kind: "http",
      status: 401,
      problem: {
        type: "about:blank",
        title: "Unauthorized",
        status: 401,
        code: "UNAUTHORIZED",
        reason: "INVALID_OR_EXPIRED_CODE",
      },
    },
    requestId: "invalid-code",
    durationMs: 1,
  };
  const { api, requests } = fixture({ "/v1/auth/verify": denied });
  await api.resendCode("amina@example.test");
  assert.equal(await api.verify("amina@example.test", "000000"), denied);
  assert.equal(await api.verify("amina@example.test", "111111"), denied);
  assert.equal(requests.filter((item) => item.path === "/v1/auth/verify").length, 2);
  assert.equal(requests.filter((item) => item.path === "/v1/auth/login").length, 0);
});

test("an expired local challenge is cleared before contacting the API", async (t) => {
  let now = 1_000;
  t.mock.method(Date, "now", () => now);
  const { api, requests } = fixture();
  await api.resendCode("amina@example.test");
  now += 600_001;
  const verified = await api.verify("amina@example.test", "123456");
  assert.equal(verified.ok, false);
  if (verified.ok || verified.error.kind !== "http") throw new Error("Expected expired code");
  assert.equal(verified.error.problem?.code, "VERIFICATION_EXPIRED");
  assert.equal(requests.filter((item) => item.path === "/v1/auth/verify").length, 0);
});
