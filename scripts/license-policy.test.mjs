// @ts-check
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  closureMismatch,
  evaluate,
  inventoryName,
  packageNameOf,
  parseLockfileGraph,
  runtimeClosure,
  satisfies,
} from "./license-policy.mjs";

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

// --- D-050 : fermeture d'exécution calculée sur le lockfile (lockfile synthétique, format pnpm 9.0)

const LOCKFILE = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    devDependencies:
      eslint:
        specifier: 10.11.0
        version: 10.11.0

  apps/mobile:
    dependencies:
      expo:
        specifier: 57.0.25
        version: 57.0.25(react@19.2.3)
      runtime-lib:
        specifier: 1.0.0
        version: 1.0.0
    devDependencies:
      typescript:
        specifier: 6.0.3
        version: 6.0.3

  packages/config:
    dependencies:
      shared:
        specifier: workspace:*
        version: link:../shared

packages:

  '@expo/cli@57.0.27':
    resolution: {integrity: sha512-x}

  native-bin-darwin@1.0.0:
    resolution: {integrity: sha512-x}
    cpu: [arm64]
    os: [darwin]

snapshots:

  '@expo/cli@57.0.27':
    dependencies:
      caniuse-lite: 1.0.30001812
      glob: 13.0.6

  caniuse-lite@1.0.30001812: {}

  eslint@10.11.0: {}

  expo@57.0.25(react@19.2.3):
    dependencies:
      '@expo/cli': 57.0.27
      react: 19.2.3

  glob@13.0.6:
    dependencies:
      minimatch: 10.0.0
      string-width-cjs: string-width@4.2.3

  minimatch@10.0.0: {}

  native-bin-darwin@1.0.0:
    optional: true

  react@19.2.3: {}

  runtime-lib@1.0.0:
    dependencies:
      minimatch: 10.0.0
    optionalDependencies:
      native-bin-darwin: 1.0.0
    transitivePeerDependencies:
      - supports-color

  string-width@4.2.3: {}

  typescript@6.0.3: {}
`;

test("lockfile : graphe des projets, dépendances de production seulement, alias et liens exclus", () => {
  const graph = parseLockfileGraph(LOCKFILE);
  assert.deepEqual(graph.importers.get("apps/mobile"), [
    "expo@57.0.25(react@19.2.3)",
    "runtime-lib@1.0.0",
  ]);
  assert.deepEqual(graph.importers.get("packages/config"), []);
  assert.deepEqual(graph.snapshots.get("glob@13.0.6"), ["minimatch@10.0.0", "string-width@4.2.3"]);
  assert.deepEqual(graph.snapshots.get("runtime-lib@1.0.0"), [
    "minimatch@10.0.0",
    "native-bin-darwin@1.0.0",
  ]);
  assert.deepEqual([...graph.platformRestricted], ["native-bin-darwin"]);
  assert.equal(packageNameOf("@babel/core@7.29.7(supports-color@10.2.2)"), "@babel/core");
});

test("lockfile : format inconnu ou snapshot absent → erreur (jamais de contrôle partiel)", () => {
  assert.throws(
    () => parseLockfileGraph(LOCKFILE.replace("'9.0'", "'6.0'")),
    /format non pris en charge/,
  );
  assert.throws(() => parseLockfileGraph(`\n${LOCKFILE}`), /format non pris en charge/);
  const broken = parseLockfileGraph(LOCKFILE.replace("  react@19.2.3: {}\n", ""));
  assert.throws(() => runtimeClosure(broken, "apps/", []), /snapshot absente pour react@19\.2\.3/);
});

test("fermeture sans racine d'outillage : toute la production des applications, sans le développement", () => {
  const names = runtimeClosure(parseLockfileGraph(LOCKFILE), "apps/", []);
  assert.deepEqual([...names].sort(), [
    "@expo/cli",
    "caniuse-lite",
    "expo",
    "glob",
    "minimatch",
    "native-bin-darwin",
    "react",
    "runtime-lib",
    "string-width",
  ]);
});

test("racine d'outillage : sous-arbre exclu, mais un paquet aussi atteint par l'exécution reste exécution", () => {
  const names = runtimeClosure(parseLockfileGraph(LOCKFILE), "apps/", ["@expo/cli"]);
  assert.deepEqual([...names].sort(), [
    "@expo/cli",
    "expo",
    "minimatch",
    "native-bin-darwin",
    "react",
    "runtime-lib",
  ]);
  const policy = {
    allowed: ["MIT"],
    allowedForDevTooling: ["BlueOak-1.0.0", "CC-BY-4.0"],
    toolingRoots: { decision: "D-050", reason: "test", packages: ["@expo/cli"] },
  };
  const packages = [
    { name: "caniuse-lite", versions: ["1.0.30001812"], license: "CC-BY-4.0" },
    { name: "glob", versions: ["13.0.6"], license: "BlueOak-1.0.0" },
    { name: "minimatch", versions: ["10.0.0"], license: "BlueOak-1.0.0" },
  ];
  assert.deepEqual(
    evaluate(packages, policy, names).map((v) => `${v.name}:${v.status}`),
    ["caniuse-lite:dev-tooling", "glob:dev-tooling", "minimatch:rejected"],
  );
});

test("D-050 : la racine elle-même reste contrôlée comme exécution (cas Metro de @expo/cli), son sous-arbre non", () => {
  // Metro embarque @expo/cli/build/metro-require/require.js : la racine est dans la fermeture d'exécution et sa
  // licence doit être dans la liste générale ; ses dépendances (glob, caniuse-lite) restent de l'outillage.
  const names = runtimeClosure(parseLockfileGraph(LOCKFILE), "apps/", ["@expo/cli"]);
  assert.equal(names.has("@expo/cli"), true);
  assert.equal(names.has("glob"), false);
  assert.equal(names.has("caniuse-lite"), false);
  const policy = {
    allowed: ["MIT"],
    allowedForDevTooling: ["BlueOak-1.0.0", "CC-BY-4.0"],
    toolingRoots: { decision: "D-050", reason: "test", packages: ["@expo/cli"] },
  };
  const mit = [{ name: "@expo/cli", versions: ["57.0.27"], license: "MIT" }];
  assert.equal(evaluate(mit, policy, names)[0]?.status, "allowed");
  // Une racine sous licence d'outillage seulement serait refusée : être racine n'autorise pas sa propre licence.
  const blueOak = [{ name: "@expo/cli", versions: ["57.0.27"], license: "BlueOak-1.0.0" }];
  assert.equal(evaluate(blueOak, policy, names)[0]?.status, "rejected");
});

test("CC-BY-4.0 (D-051) : jamais acceptée comme dépendance d'exécution", () => {
  const policy = { allowed: ["MIT"], allowedForDevTooling: ["CC-BY-4.0"] };
  const pkg = [{ name: "caniuse-lite", versions: ["1.0.0"], license: "CC-BY-4.0" }];
  assert.equal(evaluate(pkg, policy, new Set(["caniuse-lite"]))[0]?.status, "rejected");
  assert.equal(evaluate(pkg, policy, new Set())[0]?.status, "dev-tooling");
});

test("garde-fou pnpm : écart signalé, sauf binaire d'une autre plateforme non installé", () => {
  const lock = new Set(["expo", "react", "native-bin-darwin"]);
  const restricted = new Set(["native-bin-darwin"]);
  assert.deepEqual(
    closureMismatch(lock, new Set(["expo", "react"]), new Set(["expo", "react"]), restricted),
    { onlyLockfile: [], onlyPnpm: [] },
  );
  // Binaire de plateforme pourtant installé ici mais absent de --prod : écart réel.
  assert.deepEqual(
    closureMismatch(
      lock,
      new Set(["expo", "react"]),
      new Set(["expo", "react", "native-bin-darwin"]),
      restricted,
    ),
    { onlyLockfile: ["native-bin-darwin"], onlyPnpm: [] },
  );
  assert.deepEqual(
    closureMismatch(new Set(["expo"]), new Set(["expo", "left-pad"]), new Set(), new Set()),
    { onlyLockfile: [], onlyPnpm: ["left-pad"] },
  );
});

test("lockfile du dépôt : lisible, et la fermeture de apps/* n'est jamais vide", () => {
  const text = readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
  const graph = parseLockfileGraph(text);
  assert.ok(runtimeClosure(graph, "apps/", []).size > 0);
});
