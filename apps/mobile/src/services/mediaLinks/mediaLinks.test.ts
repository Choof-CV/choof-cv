import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ApiResult } from "../api/types.ts";
import { createMediaLinks, type IssuedLink, MEDIA_LINK_BATCH } from "./mediaLinks.ts";

const BASE = "http://192.168.1.6:3000";
const PHOTO = "/v1/candidate/profile/photo/content";

function harness(options: { fail?: boolean; ttlMs?: number } = {}) {
  let clock = 1_000_000;
  const calls: { token: string; paths: string[] }[] = [];
  let flushes: (() => void)[] = [];
  const links = createMediaLinks({
    baseUrl: BASE,
    now: () => clock,
    schedule: (flush) => flushes.push(flush),
    request: (token, paths) => {
      calls.push({ token, paths });
      const result: ApiResult<{ links: IssuedLink[] }> = options.fail
        ? { ok: false, error: { kind: "network", message: "x" }, requestId: "r", durationMs: 1 }
        : {
            ok: true,
            status: 200,
            requestId: "r",
            durationMs: 1,
            data: {
              links: paths.map((path) => ({
                path,
                url: `${path}?link=${token}-${String(calls.length)}`,
                expiresAt: new Date(clock + (options.ttlMs ?? 3_600_000)).toISOString(),
              })),
            },
          };
      return Promise.resolve(result);
    },
  });
  const run = async () => {
    const pending = flushes;
    flushes = [];
    for (const flush of pending) flush();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    links,
    calls,
    run,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe("liens de fichiers à durée limitée", () => {
  it("demandes du même instant regroupées en un seul appel ; lien complet renvoyé", async () => {
    const h = harness();
    const a = h.links.link("jeton", `${BASE}${PHOTO}`);
    const b = h.links.link("jeton", `${BASE}/v1/recruiter/company/logo`);
    await h.run();
    assert.equal(await a, `${BASE}${PHOTO}?link=jeton-1`);
    assert.equal(await b, `${BASE}/v1/recruiter/company/logo?link=jeton-1`);
    assert.equal(h.calls.length, 1);
    assert.deepEqual(h.calls[0]?.paths, [PHOTO, "/v1/recruiter/company/logo"]);
  });

  it("lien gardé en mémoire, redemandé 5 minutes avant son expiration", async () => {
    const h = harness();
    const first = h.links.link("jeton", `${BASE}${PHOTO}`);
    await h.run();
    await first;
    assert.equal(await h.links.link("jeton", `${BASE}${PHOTO}`), `${BASE}${PHOTO}?link=jeton-1`);
    assert.equal(h.calls.length, 1);
    h.advance(56 * 60_000);
    const renewed = h.links.link("jeton", `${BASE}${PHOTO}`);
    await h.run();
    assert.equal(await renewed, `${BASE}${PHOTO}?link=jeton-2`);
  });

  it("paramètre d'adresse conservé (version contre le cache) ; sessions séparées", async () => {
    const h = harness();
    const versioned = h.links.link("jeton", `${BASE}/v1/candidate/video-cvs/x/thumbnail?v=2026`);
    const other = h.links.link("autre", `${BASE}${PHOTO}`);
    await h.run();
    assert.equal(await versioned, `${BASE}/v1/candidate/video-cvs/x/thumbnail?link=jeton-1&v=2026`);
    assert.equal(await other, `${BASE}${PHOTO}?link=autre-2`);
    assert.deepEqual(
      h.calls.map((call) => call.token),
      ["jeton", "autre"],
    );
  });

  it("au-delà de 50 adresses : plusieurs appels", async () => {
    const h = harness();
    const pending = Array.from({ length: MEDIA_LINK_BATCH + 1 }, (_, i) =>
      h.links.link("jeton", `${BASE}/v1/candidate/video-cvs/${String(i)}/thumbnail`),
    );
    await h.run();
    await Promise.all(pending);
    assert.deepEqual(
      h.calls.map((call) => call.paths.length),
      [MEDIA_LINK_BATCH, 1],
    );
  });

  it("échec, adresse étrangère à l'API : null (lecture avec la session gardée par l'écran)", async () => {
    const h = harness({ fail: true });
    const failed = h.links.link("jeton", `${BASE}${PHOTO}`);
    await h.run();
    assert.equal(await failed, null);
    assert.equal(await h.links.link("jeton", "https://ailleurs.example/x.png"), null);
  });

  it("déconnexion : liens oubliés", async () => {
    const h = harness();
    const first = h.links.link("jeton", `${BASE}${PHOTO}`);
    await h.run();
    await first;
    h.links.clear();
    const again = h.links.link("jeton", `${BASE}${PHOTO}`);
    await h.run();
    await again;
    assert.equal(h.calls.length, 2);
  });
});
