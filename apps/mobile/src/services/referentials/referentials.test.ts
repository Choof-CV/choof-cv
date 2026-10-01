import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApiClient } from "../api/client.ts";
import { referentialLabel } from "./label.ts";
import { createReferentialsApi } from "./referentialsApi.ts";

// Serveur local : enregistre les requêtes et renvoie une liste au format de /v1/referentials (valeurs de TEST).
const received: { url: string; authorization: string | undefined }[] = [];
let server: Server;
let baseUrl: string;

const ITEM = {
  id: "0b6f0f5e-1111-4222-8333-944455556666",
  code: "TEST_CITY",
  labelFr: "Ville test",
  labelAr: "مدينة تجريبية",
  sortOrder: 0,
  regionId: "1c7a1a6f-1111-4222-8333-944455556666",
};

before(async () => {
  server = createServer((request, response) => {
    received.push({ url: request.url ?? "", authorization: request.headers.authorization });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ items: [ITEM] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("client des référentiels (/v1/referentials)", () => {
  it("chaque référentiel : GET avec le jeton de session, liste typée", async () => {
    const api = createReferentialsApi(createApiClient({ baseUrl }));
    const results = await Promise.all([
      api.regions("jeton"),
      api.cities("jeton"),
      api.occupations("jeton"),
      api.skills("jeton"),
      api.languages("jeton"),
      api.educationLevels("jeton"),
      api.contractTypes("jeton"),
    ]);
    assert.ok(results.every((result) => result.ok && result.data.items.length === 1));
    const calls = received.splice(0);
    assert.deepEqual(calls.map((call) => call.url).sort(), [
      "/v1/referentials/cities",
      "/v1/referentials/contract-types",
      "/v1/referentials/education-levels",
      "/v1/referentials/languages",
      "/v1/referentials/occupations",
      "/v1/referentials/regions",
      "/v1/referentials/skills",
    ]);
    assert.ok(calls.every((call) => call.authorization === "Bearer jeton"));
  });

  it("filtres : seuls les paramètres renseignés sont envoyés, valeurs encodées (arabe, espaces)", async () => {
    const api = createReferentialsApi(createApiClient({ baseUrl }));
    await api.cities("jeton", { regionId: ITEM.regionId, q: "fès test", limit: 20 });
    await api.occupations("jeton", { kind: "FAMILY" });
    await api.skills("jeton", { q: "برمجة" });
    const urls = received.splice(0).map((call) => call.url);
    assert.deepEqual(urls, [
      `/v1/referentials/cities?regionId=${ITEM.regionId}&q=f%C3%A8s%20test&limit=20`,
      "/v1/referentials/occupations?kind=FAMILY",
      `/v1/referentials/skills?q=${encodeURIComponent("برمجة")}`,
    ]);
  });
});

describe("libellé selon la langue de l'interface", () => {
  it("arabe en interface arabe, français en interface française", () => {
    assert.equal(referentialLabel(ITEM, "ar"), "مدينة تجريبية");
    assert.equal(referentialLabel(ITEM, "fr"), "Ville test");
  });
});
