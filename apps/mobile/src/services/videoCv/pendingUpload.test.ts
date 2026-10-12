import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPendingUploadStore,
  PENDING_UPLOAD_KEY,
  PENDING_UPLOAD_MAX_AGE_MS,
} from "./pendingUpload.ts";

const video = {
  uri: "file:///cache/ImagePicker/video.mov",
  name: "video.mov",
  mimeType: "video/quicktime",
  size: 12_000_000,
  durationMs: 45_000,
  width: 1080,
  height: 1920,
};
const uploadId = "2b1f6a1e-6c7d-4b8e-9f00-1a2b3c4d5e6f";

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => Promise.resolve(items.get(key) ?? null),
    setItem: (key: string, value: string) => {
      items.set(key, value);
      return Promise.resolve();
    },
    removeItem: (key: string) => {
      items.delete(key);
      return Promise.resolve();
    },
  };
}

test("envoi interrompu conservé 24 h puis effacé ; effacé à la demande", async () => {
  const storage = memoryStorage();
  let now = 5_000;
  const store = createPendingUploadStore(storage, () => now);
  assert.equal(await store.load(), null);

  await store.save({ uploadId, video, replaceId: null });
  assert.deepEqual(await store.load(), { uploadId, video, replaceId: null, savedAt: 5_000 });

  now += PENDING_UPLOAD_MAX_AGE_MS + 1;
  assert.equal(await store.load(), null);
  assert.equal(storage.items.has(PENDING_UPLOAD_KEY), false);

  await store.save({ uploadId, video, replaceId: "a-remplacer" });
  await store.clear();
  assert.equal(await store.load(), null);
});

test("valeur corrompue ou incomplète : ignorée et effacée ; stockage en panne : sans erreur", async () => {
  const storage = memoryStorage();
  const store = createPendingUploadStore(storage);
  for (const raw of [
    "{pas du json",
    JSON.stringify({ uploadId: "x", video, replaceId: null, savedAt: Date.now() }),
    JSON.stringify({
      uploadId,
      video: { ...video, uri: "" },
      replaceId: null,
      savedAt: Date.now(),
    }),
  ]) {
    storage.items.set(PENDING_UPLOAD_KEY, raw);
    assert.equal(await store.load(), null);
    assert.equal(storage.items.has(PENDING_UPLOAD_KEY), false);
  }

  const broken = createPendingUploadStore({
    getItem: () => Promise.reject(new Error("panne")),
    setItem: () => Promise.reject(new Error("panne")),
    removeItem: () => Promise.reject(new Error("panne")),
  });
  await broken.save({ uploadId, video, replaceId: null });
  assert.equal(await broken.load(), null);
});
