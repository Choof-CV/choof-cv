import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApiClient } from "../api/client.ts";
import { createAuthApi } from "./authApi.ts";
import { isSessionGrant, isUser, isVerificationPending } from "./authResponses.ts";

// Serveur local : chaque route renvoie une réponse 2xx dont la forme ne respecte PAS le contrat de
// apps/api/src/auth/auth.schemas.ts (relais, page d'erreur, autre version d'API).
const routes = new Map<string, { status: number; contentType: string; body: string }>();
const seen: string[] = [];
let server: Server;
let baseUrl: string;

const USER = {
  id: "u1",
  role: "RECRUITER",
  email: null,
  phone: "+212612345678",
  createdAt: "2026-09-27T00:00:00.000Z",
};

before(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      seen.push(
        `${request.method ?? ""} ${request.url ?? ""} ${request.headers.authorization ?? ""}`,
      );
      const route = routes.get(request.url ?? "");
      if (route === undefined) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(route.status, { "content-type": route.contentType });
      response.end(route.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const json = (status: number, body: unknown) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

describe("réponses de /v1/auth contrôlées avant usage", () => {
  it("connexion ou vérification sans jeton exploitable : erreur, jamais de session", async () => {
    const api = createAuthApi(createApiClient({ baseUrl }));
    routes.set("/v1/auth/login", json(200, {}));
    routes.set(
      "/v1/auth/verify",
      json(200, { session: { token: "", expiresAt: "x" }, user: USER }),
    );
    const login = await api.login("a@example.com", "12345678");
    const verify = await api.verify("a@example.com", "123456");
    assert.deepEqual(!login.ok && login.error, { kind: "parse", status: 200 });
    assert.deepEqual(!verify.ok && verify.error, { kind: "parse", status: 200 });
  });

  it("compte d'administration (Lot 3.K) : session révoquée aussitôt et refusée, jamais ouverte", async () => {
    const api = createAuthApi(createApiClient({ baseUrl }));
    const grant = (role: string) =>
      json(200, {
        session: { token: "jeton-staff", expiresAt: "2026-10-05T00:00:00.000Z" },
        user: { ...USER, role },
      });
    routes.set("/v1/auth/logout", { status: 204, contentType: "application/json", body: "" });
    for (const role of ["ADMIN", "MODERATOR"]) {
      routes.set("/v1/auth/login", grant(role));
      seen.length = 0;
      const login = await api.login("a@example.com", "12345678");
      assert.equal(
        !login.ok && login.error.kind === "http" && login.error.problem?.code,
        "STAFF_ACCOUNT",
      );
      assert.ok(seen.includes("POST /v1/auth/logout Bearer jeton-staff"), role);
    }
    routes.set("/v1/auth/login", grant("RECRUITER"));
    const recruiter = await api.login("a@example.com", "12345678");
    assert.equal(recruiter.ok && recruiter.data.user.role, "RECRUITER");
  });

  it("inscription : l'écran du code n'est ouvert que sur une réponse d'inscription valide", async () => {
    const api = createAuthApi(createApiClient({ baseUrl }));
    const input = {
      role: "CANDIDATE",
      identifier: "a@example.com",
      password: "12345678",
      consents: { terms: true, privacy: true, dataProcessing: true },
    } as const;
    routes.set("/v1/auth/register", json(202, { ok: true }));
    const register = await api.register(input);
    assert.deepEqual(!register.ok && register.error, { kind: "parse", status: 202 });

    routes.set("/v1/auth/register", {
      status: 200,
      contentType: "text/html",
      body: "<html></html>",
    });
    const html = await api.register(input);
    assert.equal(!html.ok && html.error.kind, "parse");
  });

  it("/me : rôle inconnu ou utilisateur absent → erreur", async () => {
    const api = createAuthApi(createApiClient({ baseUrl }));
    routes.set("/v1/auth/me", json(200, { user: { ...USER, role: "ADMIN" } }));
    assert.equal((await api.me("jeton")).ok, false);
    routes.set("/v1/auth/me", json(200, {}));
    assert.equal((await api.me("jeton")).ok, false);
  });

  it("formes du contrat acceptées (adresse ou téléphone, e-mail ou SMS)", () => {
    assert.equal(isUser(USER), true);
    assert.equal(isUser({ ...USER, email: "a@example.com", phone: null }), true);
    assert.equal(isUser({ ...USER, id: 1 }), false);
    assert.equal(
      isSessionGrant({
        session: { token: "t", expiresAt: "2026-10-27T00:00:00.000Z" },
        user: USER,
      }),
      true,
    );
    assert.equal(isSessionGrant({ session: { token: "t" }, user: USER }), false);
    const verification = {
      channel: "SMS",
      destination: "+212******78",
      expiresInSeconds: 600,
      resendAvailableInSeconds: 60,
    };
    assert.equal(isVerificationPending({ verification }), true);
    assert.equal(
      isVerificationPending({ verification: { ...verification, channel: "PUSH" } }),
      false,
    );
  });
});
