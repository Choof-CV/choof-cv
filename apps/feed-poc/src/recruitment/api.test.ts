import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { ApiError, apiOrigin, canRegister, request, type Meeting } from "./api.ts";

test("API origin rejects credentials, unsupported protocols and misleading routes", () => {
  assert.equal(apiOrigin(" http://192.168.1.12:3000/ "), "http://192.168.1.12:3000");
  for (const value of [
    "file:///tmp/api",
    "https://user:secret@example.com",
    "http://localhost:3000/v1",
    "http://localhost/?token=secret",
    "http://localhost/#x",
  ])
    assert.throws(() => apiOrigin(value));
});

test("mobile HTTP client carries bearer credentials and JSON without including them in URL", async () => {
  const server = createServer(async (req, res) => {
    assert.equal(req.url, "/v1/profiles/candidate");
    assert.equal(req.method, "PUT");
    assert.equal(req.headers.authorization, "Bearer opaque-session");
    assert.equal(req.headers["content-type"], "application/json");
    let body = "";
    for await (const chunk of req) body += String(chunk);
    assert.deepEqual(JSON.parse(body), { city: "Rabat" });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true }));
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    assert.deepEqual(
      await request(
        `http://127.0.0.1:${address.port}`,
        "profiles/candidate",
        "opaque-session",
        "PUT",
        { city: "Rabat" },
      ),
      { ok: true },
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("expired and non-JSON failures retain their status for session recovery", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { code: "SESSION_EXPIRED" } }), { status: 401 });
    await assert.rejects(
      request("http://localhost:3000", "auth/me", "expired"),
      (error) =>
        error instanceof ApiError && error.status === 401 && error.code === "SESSION_EXPIRED",
    );
    globalThis.fetch = async () => new Response("Gateway unavailable", { status: 502 });
    await assert.rejects(
      request("http://localhost:3000", "auth/me"),
      (error) => error instanceof ApiError && error.status === 502,
    );
    globalThis.fetch = async () => new Response("<html>Wrong server</html>", { status: 200 });
    await assert.rejects(
      request("http://localhost:3000", "auth/me"),
      (error) => error instanceof ApiError && error.code === "INVALID_RESPONSE",
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("signup is public: no empty bearer header is sent", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_input, init) => {
      assert.equal(new Headers(init?.headers).has("Authorization"), false);
      return new Response(JSON.stringify({ challengeId: "challenge" }));
    };
    assert.deepEqual(
      await request("http://localhost:3000", "auth/signup", "", "POST", {
        email: "test@example.com",
      }),
      { challengeId: "challenge" },
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("registration hides expired, closed, ineligible and already registered events", () => {
  const event = {
    eligible: true,
    status: "published",
    endsAt: "2026-10-08T10:00:00Z",
    registrations: [],
  } as unknown as Meeting;
  const now = Date.parse("2026-10-07T10:00:00Z");
  assert.equal(canRegister(event, now), true);
  assert.equal(canRegister({ ...event, status: "cancelled" }, now), false);
  assert.equal(canRegister({ ...event, eligible: false }, now), false);
  assert.equal(canRegister(event, Date.parse(event.endsAt)), false);
  assert.equal(
    canRegister(
      { ...event, registrations: [{ status: "confirmed" }] as Meeting["registrations"] },
      now,
    ),
    false,
  );
});
