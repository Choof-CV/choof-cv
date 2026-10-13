import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createSignupSourceStore,
  SIGNUP_SOURCE_KEY,
  SIGNUP_SOURCE_MAX_AGE_MS,
  sourceFromUrl,
} from "./signupSource.ts";

test("sourceFromUrl : source ou utm_source, normalisée ; toute autre valeur ignorée", () => {
  assert.equal(sourceFromUrl("choofcv://inscription?source=Salon-Casablanca"), "salon-casablanca");
  assert.equal(
    sourceFromUrl("exp://192.168.1.4:8081/--/inscription?utm_source=ecole_x#a"),
    "ecole_x",
  );
  assert.equal(sourceFromUrl("choofcv://inscription?source=a%20b"), null);
  assert.equal(sourceFromUrl("choofcv://inscription?source=" + "x".repeat(41)), null);
  assert.equal(sourceFromUrl("choofcv://inscription?source=%E0%A4%A"), null);
  assert.equal(sourceFromUrl("choofcv://inscription"), null);
  assert.equal(sourceFromUrl(null), null);
});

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

test("source mémorisée 30 jours, remplacée par un nouveau lien, effacée après l'inscription", async () => {
  const storage = memoryStorage();
  let now = 1_000;
  const store = createSignupSourceStore(storage, () => now);
  assert.equal(await store.pending(), null);

  await store.capture("choofcv://inscription?source=salon-casablanca");
  await store.capture("choofcv://offres");
  assert.equal(await store.pending(), "salon-casablanca");

  await store.capture("choofcv://inscription?source=ecole-x");
  assert.equal(await store.pending(), "ecole-x");

  now += SIGNUP_SOURCE_MAX_AGE_MS + 1;
  assert.equal(await store.pending(), null);

  await store.capture("choofcv://inscription?source=ecole-x");
  await store.clear();
  assert.equal(storage.items.has(SIGNUP_SOURCE_KEY), false);
});

test("stockage en panne ou valeur corrompue : aucune source, sans erreur", async () => {
  const broken = {
    getItem: () => Promise.reject(new Error("panne")),
    setItem: () => Promise.reject(new Error("panne")),
    removeItem: () => Promise.reject(new Error("panne")),
  };
  const store = createSignupSourceStore(broken);
  await store.capture("choofcv://inscription?source=ecole-x");
  assert.equal(await store.pending(), null);
  await store.clear();

  const storage = memoryStorage();
  storage.items.set(SIGNUP_SOURCE_KEY, "{pas du json");
  assert.equal(await createSignupSourceStore(storage).pending(), null);
});
