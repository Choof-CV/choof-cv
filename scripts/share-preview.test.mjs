import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPreviewServer } from "./share-preview.mjs";

async function fixture(t, expiresAt = new Date(Date.now() + 60000).toISOString()) {
  const dist = await mkdtemp(join(tmpdir(), "choofcv-preview-"));
  await writeFile(join(dist, "index.html"), "<html>CHOOF CV</html>");
  await writeFile(join(dist, "app.js"), 'fetch("https://choofcv-preview.invalid/api")');
  await writeFile(join(dist, "app.js.map"), "private source");
  const calls = [];
  const activeSessions = new Map([
    ["candidate-session", { id: "candidate-id", role: "candidate" }],
    ["recruiter-session", { id: "recruiter-id", role: "recruiter" }],
    ["staff-session", { id: "staff-id", role: "admin" }],
  ]);
  const upstream = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({
      path: req.url,
      method: req.method,
      body: Buffer.concat(chunks).toString("utf8"),
      authorization: req.headers.authorization,
      range: req.headers.range,
    });
    if (req.url === "/v1/auth/me") {
      const session = activeSessions.get(req.headers.authorization?.replace(/^Bearer /, ""));
      res.writeHead(session?.statusCode ?? (session ? 200 : 401), {
        "Content-Type": "application/json",
      });
      res.end(JSON.stringify(session ?? { code: "UNAUTHORIZED" }));
      return;
    }
    if (req.url === "/v1/auth/login") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ token: "candidate-session", expiresAt: "2099-01-01T00:00:00Z" }));
      return;
    }
    if (req.url === "/v1/auth/verify") {
      const verified = JSON.parse(Buffer.concat(chunks).toString("utf8")).code === "123456";
      res.writeHead(verified ? 200 : 401, { "Content-Type": "application/json" });
      res.end(JSON.stringify(verified ? { verified: true } : { code: "INVALID_OR_EXPIRED_CODE" }));
      return;
    }
    if (/^\/v1\/candidate\/video-cvs\/[a-f0-9-]{36}\/video$/.test(req.url)) {
      res.writeHead(req.headers.range ? 206 : 200, {
        "Content-Type": "video/mp4",
        "Accept-Ranges": "bytes",
      });
      res.end(req.headers.range ? "v" : "video-bytes");
      return;
    }
    if (req.url.startsWith("/v1/recruiter")) {
      res.writeHead(401);
      res.end();
      return;
    }
    res.writeHead(req.headers.range ? 206 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ items: [], nextCursor: null }));
  });
  await new Promise((done) => upstream.listen(0, "127.0.0.1", done));
  const config = {
    token: "a".repeat(48),
    dist,
    port: 0,
    expiresAt,
    upstream: "http://127.0.0.1:" + upstream.address().port,
    publicOrigin: "https://preview.example.test",
  };
  const server = createPreviewServer(config);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => {
    server.closeAllConnections();
    upstream.closeAllConnections();
    await Promise.all([
      new Promise((done) => server.close(done)),
      new Promise((done) => upstream.close(done)),
    ]);
    await rm(dist, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  return { base, url: base + "/p/" + config.token, config, calls, activeSessions };
}

test("preview files and API require the private link and never expose source maps", async (t) => {
  const { base, url, calls } = await fixture(t);
  for (const path of ["/", "/api/v1/talents", "/p/wrong/", "/.env"]) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  assert.equal((await fetch(url + "/")).status, 200);
  const script = await fetch(url + "/app.js");
  assert.equal(await script.text(), 'fetch("https://preview.example.test/api")');
  assert.equal(script.headers.get("referrer-policy"), "no-referrer");
  assert.equal((await fetch(url + "/app.js.map")).status, 404);
  assert.equal(calls.length, 0);
});

test("the proxy retains account authorization and video ranges but refuses admin routes", async (t) => {
  const { url, calls } = await fixture(t);
  assert.equal((await fetch(url + "/api/v1/talents?limit=20")).status, 200);
  assert.equal(
    (
      await fetch(url + "/api/v1/talents/video/video", {
        headers: { Authorization: "Bearer test-session", Range: "bytes=0-3" },
      })
    ).status,
    206,
  );
  assert.equal(calls[1].authorization, "Bearer test-session");
  assert.equal(calls[1].range, "bytes=0-3");
  assert.equal(calls[0].path, "/v1/talents?limit=20");
  assert.equal((await fetch(url + "/api/v1/recruiter/discovery")).status, 401);
  const count = calls.length;
  for (const path of ["/api/v1/admin/users", "/api/health", "/api/v1/auth/%2f..%2fadmin/users"]) {
    assert.equal((await fetch(url + path)).status, 404);
  }
  assert.equal(calls.length, count);
  assert.equal(
    (await fetch(url + "/api/v1/talents", { headers: { Origin: "https://other.test" } })).status,
    403,
  );
  assert.equal(calls.length, count);
});

test("expired links stop serving both application files and API requests", async (t) => {
  const { url, calls } = await fixture(t, new Date(Date.now() - 1).toISOString());
  assert.equal((await fetch(url + "/")).status, 410);
  assert.equal((await fetch(url + "/api/v1/talents")).status, 410);
  assert.equal(calls.length, 0);
});

test("the shared visitor preview forwards only anonymous reads and never account actions", async (t) => {
  const { url, config, calls } = await fixture(t);
  config.readOnly = true;
  assert.equal((await fetch(url + "/")).status, 200);
  assert.equal((await fetch(url + "/api/v1/talents")).status, 200);
  assert.equal((await fetch(url + "/api/v1/auth/legal")).status, 200);
  const count = calls.length;
  for (const path of [
    "/api/v1/auth/me",
    "/api/v1/recruiter/discovery",
    "/api/v1/candidate/profile",
  ]) {
    const response = await fetch(url + path);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, "PREVIEW_READ_ONLY");
  }
  assert.equal(
    (
      await fetch(url + "/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
  assert.equal((await fetch(url + "/api/v1/talents", { method: "DELETE" })).status, 403);
  assert.equal(calls.length, count);
});

test("account preview forwards login, signup and code verification with their original results", async (t) => {
  const { url, config, calls } = await fixture(t);
  config.requireSession = true;
  const loginBody = { email: "candidate@example.test", password: "test-password-only" };
  const login = await fetch(url + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: config.publicOrigin },
    body: JSON.stringify(loginBody),
  });
  assert.equal(login.status, 200);
  const grant = await login.json();
  assert.equal(grant.token, "candidate-session");
  assert.deepEqual(JSON.parse(calls[0].body), loginBody);
  assert.equal(calls[0].method, "POST");

  const me = await fetch(url + "/api/v1/auth/me", {
    headers: { Authorization: "Bearer " + grant.token },
  });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).role, "candidate");

  for (const route of ["signup", "resend", "forgot-password", "reset-password"]) {
    const response = await fetch(url + "/api/v1/auth/" + route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "candidate@example.test" }),
    });
    assert.equal(response.status, 200);
  }
  for (const [code, status] of [
    ["000000", 401],
    ["123456", 200],
  ]) {
    const response = await fetch(url + "/api/v1/auth/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challengeId: "test-challenge", code }),
    });
    assert.equal(response.status, status);
  }
  assert.equal(calls.filter((call) => call.path === "/v1/auth/me").length, 2);
});

test("account preview checks valid non-staff sessions before every private request", async (t) => {
  const { url, config, calls, activeSessions } = await fixture(t);
  config.requireSession = true;
  const profile = url + "/api/v1/candidate/profile";
  assert.equal((await fetch(profile)).status, 401);
  assert.equal(calls.length, 0);
  for (const [token, status] of [
    ["invalid-session", 401],
    ["staff-session", 403],
  ]) {
    assert.equal(
      (await fetch(profile, { headers: { Authorization: "Bearer " + token } })).status,
      status,
    );
  }
  assert.equal(calls.filter((call) => call.path === "/v1/candidate/profile").length, 0);
  assert.equal(
    (await fetch(profile, { headers: { Authorization: "Bearer candidate-session" } })).status,
    200,
  );
  const forwarded = calls.find((call) => call.path === "/v1/candidate/profile");
  assert.equal(forwarded.authorization, "Bearer candidate-session");
  activeSessions.delete("candidate-session");
  const count = calls.filter((call) => call.path === "/v1/candidate/profile").length;
  assert.equal(
    (await fetch(profile, { headers: { Authorization: "Bearer candidate-session" } })).status,
    401,
  );
  assert.equal(calls.filter((call) => call.path === "/v1/candidate/profile").length, count);
  // Public reads remain available after logout.
  assert.equal((await fetch(url + "/api/v1/talents")).status, 200);
});

test("account preview keeps origin, administration and backend role checks", async (t) => {
  const { url, config, calls } = await fixture(t);
  config.requireSession = true;
  assert.equal(
    (
      await fetch(url + "/api/v1/auth/login", {
        method: "POST",
        headers: { Origin: "https://other.test", "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
  for (const path of [
    "/api/v1/admin/users",
    "/api/v1/auth/bootstrap",
    "/api/v1/auth/admin/users",
  ]) {
    assert.equal(
      (await fetch(url + path, { headers: { Authorization: "Bearer candidate-session" } })).status,
      404,
    );
  }
  assert.equal(calls.length, 0);
  assert.equal(
    (
      await fetch(url + "/api/v1/recruiter/discovery", {
        headers: { Authorization: "Bearer candidate-session" },
      })
    ).status,
    401,
  );
  assert.equal(calls[0].path, "/v1/auth/me");
  assert.equal(calls[1].path, "/v1/recruiter/discovery");
});

test("account preview fails closed on incomplete or unavailable session responses", async (t) => {
  const { url, config, calls, activeSessions } = await fixture(t);
  config.requireSession = true;
  activeSessions.set("incomplete-session", { role: "candidate" });
  activeSessions.set("unavailable-session", { statusCode: 503 });
  for (const token of ["incomplete-session", "unavailable-session"]) {
    const response = await fetch(url + "/api/v1/candidate/profile", {
      headers: { Authorization: "Bearer " + token },
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "SERVICE_UNAVAILABLE");
  }
  assert.equal(calls.filter((call) => call.path === "/v1/candidate/profile").length, 0);
});

test("browser media sessions retain range streaming and only authorize their video", async (t) => {
  const { url, config, calls, activeSessions } = await fixture(t);
  config.requireSession = true;
  const path = "/api/v1/candidate/video-cvs/11111111-1111-4111-8111-111111111111/video";
  const prepare = await fetch(url + path, {
    method: "HEAD",
    headers: {
      Authorization: "Bearer candidate-session",
      Range: "bytes=0-0",
      "X-ChooFCV-Video-Session": "1",
    },
  });
  assert.equal(prepare.status, 206);
  assert.equal(prepare.headers.get("x-choofcv-video-session"), "ready");
  const cookieHeader = prepare.headers.get("set-cookie");
  assert.ok(cookieHeader);
  assert.match(cookieHeader, /HttpOnly; Secure; SameSite=Strict/);
  assert.ok(cookieHeader.includes("Path=/p/" + config.token + path));
  assert.ok(!cookieHeader.includes("candidate-session"));
  const cookie = cookieHeader.split(";")[0];
  assert.ok(cookie);
  const video = await fetch(url + path, { headers: { Cookie: cookie, Range: "bytes=0-0" } });
  assert.equal(video.status, 206);
  assert.equal(await video.text(), "v");
  assert.equal(calls.at(-1).authorization, "Bearer candidate-session");
  assert.equal(calls.at(-1).range, "bytes=0-0");
  for (const blocked of ["/api/v1/candidate/profile", path.replace("11111111-", "22222222-")]) {
    assert.equal((await fetch(url + blocked, { headers: { Cookie: cookie } })).status, 401);
  }
  assert.equal((await fetch(url + path)).status, 401);
  assert.equal(
    (await fetch(url + path, { headers: { Cookie: cookie, Authorization: "Bearer invalid" } }))
      .status,
    401,
  );
  activeSessions.delete("candidate-session");
  const count = calls.filter((call) => call.path.endsWith("/video")).length;
  assert.equal((await fetch(url + path, { headers: { Cookie: cookie } })).status, 401);
  assert.equal(calls.filter((call) => call.path.endsWith("/video")).length, count);
});

test("browser media sessions expire independently of the preview link", async (t) => {
  const now = Date.now();
  const { url, config, calls } = await fixture(t, new Date(now + 3600000).toISOString());
  config.requireSession = true;
  const path = "/api/v1/candidate/video-cvs/11111111-1111-4111-8111-111111111111/video";
  const prepare = await fetch(url + path, {
    method: "HEAD",
    headers: { Authorization: "Bearer candidate-session", "X-ChooFCV-Video-Session": "1" },
  });
  const cookie = prepare.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  t.mock.method(Date, "now", () => now + 301000);
  const count = calls.length;
  assert.equal((await fetch(url + path, { headers: { Cookie: cookie } })).status, 401);
  assert.equal(calls.length, count);
});
