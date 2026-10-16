import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { createApiClient } from "../api/client.ts";
import { createTalentsApi, isPublicTalent, type PublicTalent } from "./talentsApi.ts";

// Réponses de TEST uniquement.
const ID = "0b6f0f5e-1111-4222-8333-944455556666";
const TALENT: PublicTalent = {
  id: ID,
  video: {
    title: "Développeuse web",
    durationMs: 45_000,
    width: 1080,
    height: 1920,
    hasStream: true,
    hasSubtitles: false,
    occupation: null,
    skills: [],
    publishedAt: "2026-10-15T09:00:00.000Z",
  },
  candidate: {
    firstName: "Salma",
    headline: null,
    city: null,
    availability: "IMMEDIATE",
    availableFrom: null,
    workTypes: ["FULL_TIME"],
  },
};

const received: { url: string; authorization?: string }[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((request, response) => {
    received.push({ url: request.url ?? "", authorization: request.headers.authorization });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify(
        request.url?.endsWith("/subtitles")
          ? { subtitles: null }
          : { items: [TALENT], nextCursor: "suite" },
      ),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("fil public : client API", () => {
  it("appels sans session : jamais d'en-tête d'autorisation ; pages courtes ; curseur transmis", async () => {
    const api = createTalentsApi(createApiClient({ baseUrl }));
    const first = await api.search(null);
    assert.equal(first.ok, true);
    await api.search("suite");
    await api.subtitles(ID);
    assert.deepEqual(
      received.map((item) => item.url),
      ["/v1/talents?limit=5", "/v1/talents?limit=5&cursor=suite", `/v1/talents/${ID}/subtitles`],
    );
    assert.ok(received.every((item) => item.authorization === undefined));
  });

  it("lecture : streaming HLS s'il existe, sinon fichier progressif", () => {
    const api = createTalentsApi(createApiClient({ baseUrl }));
    assert.equal(api.playbackUrl(TALENT), `${baseUrl}/v1/talents/${ID}/video/stream.m3u8`);
    assert.equal(
      api.playbackUrl({ ...TALENT, video: { ...TALENT.video, hasStream: false } }),
      `${baseUrl}/v1/talents/${ID}/video`,
    );
  });

  it("forme contrôlée : un champ inattendu ou manquant est refusé", () => {
    assert.equal(isPublicTalent(TALENT), true);
    assert.equal(
      isPublicTalent({ ...TALENT, candidate: { ...TALENT.candidate, firstName: 1 } }),
      false,
    );
    assert.equal(
      isPublicTalent({ ...TALENT, candidate: { ...TALENT.candidate, workTypes: ["X"] } }),
      false,
    );
    assert.equal(
      isPublicTalent({ ...TALENT, video: { ...TALENT.video, hasStream: "oui" } }),
      false,
    );
  });
});
