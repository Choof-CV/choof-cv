import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ApiError, ApiResult } from "../api/types.ts";
import { UPLOAD_ATTEMPTS, type UploadSession, uploadInChunks } from "./resumableUpload.ts";

// Serveur d'envoi simulé : il garde les octets reçus dans l'ordre, comme l'API.
function server(size: number, chunkSizeBytes = 4) {
  const received: number[] = [];
  const state = { id: "session-1", exists: true, failNext: 0, loseNextResponse: false, starts: 0 };
  const ok = <T>(data: T): ApiResult<T> => ({
    ok: true,
    data,
    status: 200,
    requestId: "r",
    durationMs: 1,
  });
  const ko = (error: ApiError): ApiResult<never> => ({
    ok: false,
    error,
    requestId: "r",
    durationMs: 1,
  });
  const view = (): { upload: UploadSession } => ({
    upload: { id: state.id, sizeBytes: size, receivedBytes: received.length, chunkSizeBytes },
  });
  return {
    received,
    state,
    deps: {
      start: () => {
        state.starts += 1;
        state.exists = true;
        received.length = 0;
        return Promise.resolve(ok(view()));
      },
      status: () =>
        Promise.resolve(
          state.exists ? ok(view()) : ko({ kind: "http", status: 404, problem: undefined }),
        ),
      send: (_id: string, position: number, bytes: Uint8Array) => {
        if (state.failNext > 0) {
          state.failNext -= 1;
          return Promise.resolve(ko({ kind: "network", message: "coupure" }));
        }
        if (position !== received.length) {
          return Promise.resolve(
            ko({
              kind: "http",
              status: 409,
              problem: {
                type: "t",
                title: "Conflict",
                status: 409,
                code: "CONFLICT",
                receivedBytes: received.length,
              },
            }),
          );
        }
        received.push(...bytes);
        if (state.loseNextResponse) {
          state.loseNextResponse = false;
          return Promise.resolve(ko({ kind: "timeout", timeoutMs: 1 }));
        }
        return Promise.resolve(ok(view()));
      },
      read: (position: number, length: number) =>
        Promise.resolve(Uint8Array.from({ length }, (_, i) => (position + i) % 256)),
      wait: () => Promise.resolve(),
    },
  };
}
const expected = (size: number) => Array.from({ length: size }, (_, i) => i % 256);

describe("envoi par morceaux avec reprise", () => {
  it("envoi complet, dans l'ordre, avancement signalé jusqu'à 100 %", async () => {
    const fake = server(10);
    const progress: number[] = [];
    const result = await uploadInChunks({
      ...fake.deps,
      onProgress: (received) => progress.push(received),
    });
    assert.deepEqual(result, { ok: true, uploadId: "session-1" });
    assert.deepEqual(fake.received, expected(10));
    assert.deepEqual(progress, [0, 4, 8, 10]);
  });

  it("réponse perdue après réception : pas de doublon, la suite reprend à la bonne position", async () => {
    const fake = server(10);
    fake.state.loseNextResponse = true;
    const result = await uploadInChunks(fake.deps);
    assert.equal(result.ok, true);
    assert.deepEqual(fake.received, expected(10));
  });

  it("coupures passagères : nouveaux essais automatiques, envoi terminé", async () => {
    const fake = server(10);
    fake.state.failNext = UPLOAD_ATTEMPTS - 1;
    const result = await uploadInChunks(fake.deps);
    assert.equal(result.ok, true);
    assert.deepEqual(fake.received, expected(10));
  });

  it("coupure durable : arrêt avec la session et l'avancement ; reprise plus tard au même endroit", async () => {
    const fake = server(12);
    const first = await uploadInChunks({
      ...fake.deps,
      send: (id, position, bytes) => {
        if (position >= 8) fake.state.failNext = 1;
        return fake.deps.send(id, position, bytes);
      },
    });
    assert.equal(first.ok, false);
    if (first.ok) return;
    assert.equal(first.uploadId, "session-1");
    assert.equal(first.receivedBytes, 8);
    const resumed = await uploadInChunks(fake.deps, first.uploadId);
    assert.deepEqual(resumed, { ok: true, uploadId: "session-1" });
    assert.equal(fake.state.starts, 1);
    assert.deepEqual(fake.received, expected(12));
  });

  it("session expirée à la reprise : nouvelle session, envoi complet", async () => {
    const fake = server(6);
    fake.state.exists = false;
    const result = await uploadInChunks(fake.deps, "ancienne-session");
    assert.equal(result.ok, true);
    assert.equal(fake.state.starts, 1);
    assert.deepEqual(fake.received, expected(6));
  });

  it("refus définitif (ex. session expirée pendant l'envoi) : arrêt immédiat, sans nouvel essai", async () => {
    const fake = server(10);
    let calls = 0;
    const result = await uploadInChunks({
      ...fake.deps,
      send: () => {
        calls += 1;
        return Promise.resolve({
          ok: false,
          error: { kind: "http", status: 404 },
          requestId: "r",
          durationMs: 1,
        });
      },
    });
    assert.equal(result.ok, false);
    assert.equal(calls, 1);
  });
});
