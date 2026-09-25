// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluate, inventoryName, satisfies } from "./license-policy.mjs";

const accepted = new Set(["MIT", "Apache-2.0", "BSD-3-Clause"]);

test("accepte une licence autorisée", () => {
  assert.equal(satisfies("MIT", accepted), true);
});

test("refuse une licence non autorisée", () => {
  assert.equal(satisfies("GPL-3.0-only", accepted), false);
  assert.equal(satisfies("AGPL-3.0-or-later", accepted), false);
  assert.equal(satisfies("UNKNOWN", accepted), false);
  assert.equal(satisfies("", accepted), false);
});

test("OR : une seule alternative autorisée suffit", () => {
  assert.equal(satisfies("(MIT OR GPL-3.0-only)", accepted), true);
  assert.equal(satisfies("GPL-2.0-only OR SSPL-1.0", accepted), false);
});

test("AND : toutes les licences doivent être autorisées", () => {
  assert.equal(satisfies("MIT AND Apache-2.0", accepted), true);
  assert.equal(satisfies("MIT AND GPL-3.0-only", accepted), false);
});

test("WITH : refusé sauf si l'expression complète est autorisée", () => {
  assert.equal(satisfies("Apache-2.0 WITH LLVM-exception", accepted), false);
  assert.equal(
    satisfies("Apache-2.0 WITH LLVM-exception", new Set(["Apache-2.0 WITH LLVM-exception"])),
    true,
  );
});

test("parenthèses imbriquées", () => {
  assert.equal(satisfies("(MIT AND (Apache-2.0 OR GPL-3.0-only))", accepted), true);
  assert.equal(satisfies("(GPL-3.0-only AND (MIT OR Apache-2.0))", accepted), false);
});

test("binaires de plateforme : nom neutre, identique sur tous les systèmes", () => {
  const base = { versions: ["2.11.2"], license: "MIT", platformSpecific: true };
  const names = ["@turbo/windows-64", "@turbo/linux-64", "@turbo/darwin-arm64"].map((name) =>
    inventoryName({ ...base, name }),
  );
  assert.deepEqual(new Set(names), new Set(["@turbo/* (binaire de plateforme)"]));
  assert.equal(
    inventoryName({ ...base, name: "tool-linux-x64-gnu" }),
    "tool-* (binaire de plateforme)",
  );
  assert.equal(inventoryName({ ...base, name: "turbo", platformSpecific: false }), "turbo");
});

test("licence d'outillage acceptée hors production, refusée en production", () => {
  const policy = { allowed: ["MIT"], allowedForDevTooling: ["BlueOak-1.0.0"] };
  const packages = [
    { name: "minimatch", versions: ["10.0.0"], license: "BlueOak-1.0.0" },
    { name: "copyleft", versions: ["1.0.0"], license: "GPL-3.0-only" },
    { name: "left-pad", versions: ["1.0.0"], license: "MIT" },
  ];

  const dev = evaluate(packages, policy, new Set());
  assert.deepEqual(
    dev.map((verdict) => verdict.status),
    ["dev-tooling", "rejected", "allowed"],
  );

  const runtime = evaluate(packages, policy, new Set(["minimatch"]));
  assert.equal(runtime[0]?.status, "rejected");
});

test("exception par paquet : licence acceptée pour le seul paquet nommé, y compris en production", () => {
  const policy = {
    allowed: ["MIT"],
    allowedForDevTooling: [],
    allowedForPackages: [
      { license: "Python-2.0", packages: ["argparse"], decision: "D-047", reason: "test" },
    ],
  };
  const packages = [
    { name: "argparse", versions: ["2.0.1"], license: "Python-2.0" },
    { name: "autre-paquet", versions: ["1.0.0"], license: "Python-2.0" },
  ];
  const verdicts = evaluate(packages, policy, new Set(["argparse", "autre-paquet"]));
  assert.deepEqual(
    verdicts.map((verdict) => verdict.status),
    ["package-exception", "rejected"],
  );
});
