import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApiClient } from "./client.ts";
import { resolveBaseUrl } from "./config.ts";
import { checkHealth } from "./health.ts";
import { createRequestId, REQUEST_ID_PATTERN } from "./requestId.ts";

// Serveur HTTP local qui imite les réponses de apps/api (formats vérifiés dans son code source).
type Handler = (request: IncomingMessage, response: ServerResponse) => void;
const routes = new Map<string, Handler>();
const received: { path: string; requestId: string | undefined }[] = [];
let server: Server;
let baseUrl: string;

const problem = (response: ServerResponse, status: number, body: Record<string, unknown>) => {
  response.writeHead(status, { "content-type": "application/problem+json" });
  response.end(JSON.stringify(body));
};

before(async () => {
  server = createServer((request, response) => {
    const path = request.url ?? "";
    const requestId = request.headers["x-request-id"];
    received.push({ path, requestId: typeof requestId === "string" ? requestId : undefined });
    if (typeof requestId === "string") {
      response.setHeader("x-request-id", requestId);
    }
    const handler = routes.get(path);
    if (handler) {
      handler(request, response);
    } else {
      problem(response, 404, {
        type: "urn:choofcv:problem:not-found",
        title: "Not Found",
        status: 404,
        code: "NOT_FOUND",
      });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  routes.set("/health", (_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "ok", checks: { database: "up" } }));
  });
  routes.set("/health-db-down", (_request, response) => {
    problem(response, 503, {
      type: "urn:choofcv:problem:service-unavailable",
      title: "Service Unavailable",
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      checks: { database: "down" },
    });
  });
  routes.set("/slow", (_request, response) => {
    setTimeout(() => response.end("{}"), 500);
  });
  routes.set("/slow-body", (_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.flushHeaders();
    setTimeout(() => response.end("{}"), 500);
  });
  routes.set("/not-json", (_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<html></html>");
  });
});

after(() => {
  server.close();
});

describe("adresse de l'API (EXPO_PUBLIC_API_URL)", () => {
  it("accepte http(s)://hôte[:port][/chemin] et retire la barre oblique finale", () => {
    assert.deepEqual(resolveBaseUrl(" http://192.168.1.10:3000/ "), {
      ok: true,
      baseUrl: "http://192.168.1.10:3000",
    });
    assert.deepEqual(resolveBaseUrl("https://api.example.test/base"), {
      ok: true,
      baseUrl: "https://api.example.test/base",
    });
  });

  it("refuse l'absence d'adresse, un autre protocole, des paramètres ou des identifiants", () => {
    for (const raw of [
      undefined,
      "",
      "   ",
      "ftp://host",
      "host:3000",
      "http://host?x=1",
      "http://host/#a",
      "http://user@host",
    ]) {
      assert.equal(resolveBaseUrl(raw).ok, false, String(raw));
    }
  });
});

describe("identifiant de requête (x-request-id)", () => {
  it("respecte le format accepté par l'API", () => {
    for (let i = 0; i < 50; i += 1) {
      assert.match(createRequestId(), REQUEST_ID_PATTERN);
    }
    assert.equal(
      createRequestId(() => 0),
      `mob-${"0".repeat(24)}`,
    );
  });
});

describe("client API", () => {
  it("GET réussi : données, statut, durée, identifiant envoyé puis renvoyé par l'API", async () => {
    const client = createApiClient({ baseUrl, createRequestId: () => "mob-test-0001" });
    const result = await client.get<{ status: string }>("/health");
    assert.equal(result.ok, true);
    assert.equal(result.ok && result.data.status, "ok");
    assert.equal(result.ok && result.status, 200);
    assert.equal(result.requestId, "mob-test-0001");
    assert.ok(result.durationMs >= 0);
    assert.equal(received.at(-1)?.requestId, "mob-test-0001");
  });

  it("erreur HTTP : statut et « problem details » RFC 9457 conservés", async () => {
    const result = await createApiClient({ baseUrl }).get("/inconnu");
    assert.equal(result.ok, false);
    assert.deepEqual(
      !result.ok &&
        result.error.kind === "http" && [result.error.status, result.error.problem?.code],
      [404, "NOT_FOUND"],
    );
  });

  it("délai dépassé : erreur « timeout », sans exception", async () => {
    const result = await createApiClient({ baseUrl, timeoutMs: 100 }).get("/slow");
    assert.deepEqual(!result.ok && result.error, { kind: "timeout", timeoutMs: 100 });
  });

  it("times out while reading a response body after headers arrive", async () => {
    const result = await createApiClient({ baseUrl, timeoutMs: 100 }).get("/slow-body");
    assert.deepEqual(!result.ok && result.error, { kind: "timeout", timeoutMs: 100 });
  });

  it("API injoignable : erreur « network », sans exception", async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    const result = await createApiClient({ baseUrl: `http://127.0.0.1:${port}` }).get("/health");
    assert.equal(!result.ok && result.error.kind, "network");
  });

  it("réponse non JSON : erreur « parse »", async () => {
    const result = await createApiClient({ baseUrl }).get("/not-json");
    assert.deepEqual(!result.ok && result.error, { kind: "parse", status: 200 });
  });

  it("adresse non configurée : erreur « config », aucune requête envoyée", async () => {
    const before = received.length;
    const result = await createApiClient({ baseUrl: undefined }).get("/health");
    assert.equal(!result.ok && result.error.kind, "config");
    assert.equal(received.length, before);
  });
});

describe("GET /health", () => {
  it("200 : API joignable, base disponible", async () => {
    const health = await checkHealth(createApiClient({ baseUrl }));
    assert.equal(health.ok && health.database, "up");
  });

  it("503 SERVICE_UNAVAILABLE + checks.database=down : API joignable, base indisponible", async () => {
    const client = createApiClient({ baseUrl });
    const health = await checkHealth({
      ...client,
      get: (path) => client.get(path === "/health" ? "/health-db-down" : path),
    });
    assert.equal(health.ok && health.database, "down");
  });

  it("autre réponse : erreur transmise telle quelle", async () => {
    const client = createApiClient({ baseUrl });
    const health = await checkHealth({ ...client, get: () => client.get("/inconnu") });
    assert.equal(!health.ok && health.error.kind, "http");
  });
});

it("device configuration refuses phone-local addresses without making network requests", async () => {
  let calls = 0;
  const doFetch: typeof fetch = async () => {
    calls += 1;
    return new Response("{}");
  };
  for (const host of [
    "localhost",
    "localhost.",
    "app.localhost",
    "127.0.0.1",
    "127.1",
    "0.0.0.0",
    "[::1]",
    "[::]",
  ]) {
    const client = createApiClient({
      baseUrl: `http://${host}:3000`,
      requireRemoteHost: true,
      fetch: doFetch,
    });
    const result = await client.get("/health");
    assert.equal(!result.ok && result.error.kind, "config", host);
    assert.equal(client.baseUrl, undefined);
  }
  assert.equal(calls, 0);
  const client = createApiClient({
    baseUrl: "http://192.168.1.6:3000",
    requireRemoteHost: true,
    fetch: doFetch,
  });
  assert.equal((await client.get("/health")).ok, true);
  assert.equal(calls, 1);
});

it("morceau binaire : octets envoyés tels quels, en application/octet-stream", async () => {
  let sent: { headers: Record<string, string>; body: unknown } | undefined;
  const doFetch: typeof fetch = (_url, init) => {
    sent = { headers: init?.headers as Record<string, string>, body: init?.body };
    return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  };
  const client = createApiClient({ baseUrl: "http://192.168.1.6:3000", fetch: doFetch });
  const bytes = Uint8Array.from([0, 1, 2, 255]);
  assert.equal((await client.put("/v1/candidate/video-uploads/x/chunks/0", bytes)).ok, true);
  assert.equal(sent?.headers["Content-Type"], "application/octet-stream");
  assert.equal(sent?.body, bytes);
});
