// @ts-check
// Cohérence entre le contrat TypeScript (src/metrics/types.ts) et les constantes des outils (.mjs),
// qui ne peuvent pas importer le .ts à l'exécution.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ACTIVATION_CAUSES,
  ADB_SCHEMA_ID,
  CAPABILITIES,
  EVENT_TYPES,
  PHASES,
  SCHEMA_ID,
  SERVER_SCHEMA_ID,
} from "./lib/analysis.mjs";

const types = readFileSync(new URL("../src/metrics/types.ts", import.meta.url), "utf8");

/**
 * Chaînes d'un tableau `export const <name> = [...]` de types.ts.
 * @param {string} name
 */
function constArray(name) {
  const block = new RegExp(`export const ${name} = \\[([^\\]]*)\\]`).exec(types)?.[1] ?? "";
  return [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
}

test("identifiants de schéma identiques", () => {
  for (const [name, value] of [
    ["SCHEMA_ID", SCHEMA_ID],
    ["ADB_SCHEMA_ID", ADB_SCHEMA_ID],
    ["SERVER_SCHEMA_ID", SERVER_SCHEMA_ID],
  ]) {
    assert.ok(types.includes(`export const ${name} = "${value}";`), name);
  }
});

test("types d'événements, phases, causes et capacités identiques", () => {
  assert.deepEqual(constArray("EVENT_TYPES"), [...EVENT_TYPES]);
  assert.deepEqual(constArray("PHASES"), [...PHASES]);
  assert.deepEqual(constArray("ACTIVATION_CAUSES"), [...ACTIVATION_CAUSES]);
  assert.deepEqual(constArray("CAPABILITIES"), [...CAPABILITIES]);
  const declared = [...types.matchAll(/^\s*type: "([a-z_]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual([...declared].sort(), [...EVENT_TYPES].sort());
});

test("contrat indépendant de React Native", () => {
  assert.doesNotMatch(types, /from\s+["'](react-native|expo[^"']*|react)["']/);
  assert.doesNotMatch(types, /^import /m);
});
