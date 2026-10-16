import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { fr } from "../../i18n/resources/fr.ts";
import { createApiClient } from "../api/client.ts";
import { createAuthApi } from "./authApi.ts";
import {
  endSession,
  restoreSession,
  sessionAccess,
  type SessionState,
  startSession,
  type TokenStore,
} from "./session.ts";
import type { SessionGrant, User } from "./types.ts";

// Serveur local au format de apps/api (/v1/auth/me, /v1/auth/logout) ; la réponse de /me est réglée par test.
const received: { method: string; path: string; authorization: string | undefined }[] = [];
let meReply: { status: number; body?: unknown } = { status: 200 };
let server: Server;
let baseUrl: string;
let closedUrl: string;

const USER: User = {
  id: "u1",
  role: "CANDIDATE",
  email: "a@example.com",
  phone: null,
  createdAt: "2026-09-27T00:00:00.000Z",
};
const TOKEN = "t".repeat(43);
const GRANT: SessionGrant = {
  session: { token: TOKEN, expiresAt: "2026-10-27T00:00:00.000Z" },
  user: USER,
};
const UNAUTHORIZED = {
  type: "urn:choofcv:problem:unauthorized",
  title: "Unauthorized",
  status: 401,
  code: "UNAUTHORIZED",
};

before(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        path: request.url ?? "",
        authorization: request.headers.authorization,
      });
      if (request.url === "/v1/auth/logout") {
        response.writeHead(204).end();
        return;
      }
      response.writeHead(meReply.status, { "content-type": "application/json" });
      response.end(meReply.body === undefined ? "" : JSON.stringify(meReply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // Port libéré : API injoignable.
  const closed = createServer();
  await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
  closedUrl = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
  await new Promise<void>((resolve) => closed.close(() => resolve()));
});

after(() => {
  server.close();
});

beforeEach(() => {
  received.splice(0);
  meReply = { status: 200, body: { user: USER } };
});

/** Trousseau en mémoire ; `failing` simule un trousseau qui refuse l'opération. */
function memoryStore(
  initial: string | null,
  failing: ("load" | "save" | "remove")[] = [],
): TokenStore & { token: string | null } {
  const store: TokenStore & { token: string | null } = {
    token: initial,
    load: () =>
      failing.includes("load")
        ? Promise.reject(new Error("trousseau"))
        : Promise.resolve(store.token),
    save: (token) => {
      if (failing.includes("save")) return Promise.reject(new Error("trousseau"));
      store.token = token;
      return Promise.resolve();
    },
    remove: () => {
      if (failing.includes("remove")) return Promise.reject(new Error("trousseau"));
      store.token = null;
      return Promise.resolve();
    },
  };
  return store;
}

const api = (url = baseUrl) => createAuthApi(createApiClient({ baseUrl: url }));

describe("restauration de la session au démarrage", () => {
  it("aucun jeton enregistré : accès, sans appel à l'API", async () => {
    assert.deepEqual(await restoreSession(memoryStore(null), api()), { status: "signedOut" });
    assert.deepEqual(received, []);
  });

  it("jeton valide : /me avec Authorization: Bearer, session restaurée", async () => {
    const store = memoryStore(TOKEN);
    assert.deepEqual(await restoreSession(store, api()), {
      status: "signedIn",
      user: USER,
      token: TOKEN,
    });
    assert.deepEqual(received, [
      { method: "GET", path: "/v1/auth/me", authorization: `Bearer ${TOKEN}` },
    ]);
    assert.equal(store.token, TOKEN);
  });

  it("jeton refusé (401, expiré ou révoqué) : jeton effacé, retour à l'accès avec message", async () => {
    meReply = { status: 401, body: UNAUTHORIZED };
    const store = memoryStore(TOKEN);
    assert.deepEqual(await restoreSession(store, api()), {
      status: "signedOut",
      notice: "expired",
    });
    assert.equal(store.token, null);
  });

  it("API injoignable, indisponible ou réponse inattendue : jeton conservé, nouvel essai possible", async () => {
    const offline = memoryStore(TOKEN);
    assert.deepEqual(await restoreSession(offline, api(closedUrl)), { status: "unreachable" });
    assert.equal(offline.token, TOKEN);

    meReply = { status: 503, body: { ...UNAUTHORIZED, status: 503, code: "SERVICE_UNAVAILABLE" } };
    const unavailable = memoryStore(TOKEN);
    assert.deepEqual(await restoreSession(unavailable, api()), { status: "unreachable" });
    assert.equal(unavailable.token, TOKEN);

    meReply = { status: 200, body: { user: { ...USER, role: "ADMIN" } } };
    const unexpected = memoryStore(TOKEN);
    assert.deepEqual(await restoreSession(unexpected, api()), { status: "unreachable" });
    assert.equal(unexpected.token, TOKEN);
  });

  it("trousseau illisible : traité comme sans session", async () => {
    assert.deepEqual(await restoreSession(memoryStore(TOKEN, ["load"]), api()), {
      status: "signedOut",
    });
    assert.deepEqual(received, []);
  });
});

describe("ouverture et fermeture de session", () => {
  it("ouverture : jeton rangé dans le trousseau, utilisateur de la réponse de l'API", async () => {
    const store = memoryStore(null);
    const { state, persisted } = await startSession(store, GRANT);
    assert.deepEqual(state, { status: "signedIn", user: USER, token: TOKEN });
    assert.equal(persisted, true);
    assert.equal(store.token, TOKEN);
  });

  it("trousseau qui refuse l'écriture : session ouverte pour cette utilisation, sans plantage", async () => {
    const { state, persisted } = await startSession(memoryStore(null, ["save"]), GRANT);
    assert.equal(state.status, "signedIn");
    assert.equal(persisted, false);
  });

  it("déconnexion : révocation côté API (Bearer), puis jeton effacé de l'appareil", async () => {
    const store = memoryStore(TOKEN);
    assert.deepEqual(await endSession(store, api(), TOKEN), { status: "signedOut" });
    assert.deepEqual(received, [
      { method: "POST", path: "/v1/auth/logout", authorization: `Bearer ${TOKEN}` },
    ]);
    assert.equal(store.token, null);
  });

  it("déconnexion hors réseau : l'appareil est nettoyé quand même", async () => {
    const store = memoryStore(TOKEN);
    assert.deepEqual(await endSession(store, api(closedUrl), TOKEN), { status: "signedOut" });
    assert.equal(store.token, null);
  });

  it("session expirée : aucun appel inutile, jeton effacé, message prévu", async () => {
    const store = memoryStore(TOKEN);
    assert.deepEqual(await endSession(store, api(), TOKEN, "expired"), {
      status: "signedOut",
      notice: "expired",
    });
    assert.deepEqual(received, []);
    assert.equal(store.token, null);
  });

  it("trousseau qui refuse l'effacement : état déconnecté quand même", async () => {
    assert.deepEqual(await endSession(memoryStore(TOKEN, ["remove"]), api(), TOKEN), {
      status: "signedOut",
    });
  });
});

describe("garde de navigation", () => {
  it("chaque état de session ouvre uniquement les écrans prévus", () => {
    const cases: [SessionState, ReturnType<typeof sessionAccess>][] = [
      [{ status: "restoring" }, "loading"],
      [{ status: "unreachable" }, "unreachable"],
      [{ status: "signedOut" }, "access"],
      [{ status: "signedOut", notice: "expired" }, "access"],
      [{ status: "signedIn", user: USER, token: TOKEN }, "CANDIDATE"],
      [{ status: "signedIn", user: { ...USER, role: "RECRUITER" }, token: TOKEN }, "RECRUITER"],
    ];
    for (const [state, access] of cases) {
      assert.equal(sessionAccess(state), access, JSON.stringify(state));
    }
  });

  it("textes FR de la reprise de session", () => {
    const keys = new Set(flattenKeys(fr));
    for (const key of [
      "session.unreachableTitle",
      "session.unreachableMessage",
      "session.continueSignedOut",
      "auth.errors.sessionExpired",
      "auth.errors.unavailable",
      "common.retry",
    ]) {
      assert.ok(keys.has(key), key);
    }
  });
});
