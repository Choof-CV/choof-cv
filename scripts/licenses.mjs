// @ts-check
// Inventaire et contrôle des licences (CDC §12.3, décisions D-035, D-036, D-050 et D-051).
//   node scripts/licenses.mjs check      → échoue si une licence n'est pas autorisée
//                                         ou si docs/LICENSE-INVENTORY.md n'est pas à jour
//   node scripts/licenses.mjs inventory  → régénère docs/LICENSE-INVENTORY.md
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  closureMismatch,
  evaluate,
  inventoryName,
  parseLockfileGraph,
  runtimeClosure,
} from "./license-policy.mjs";

const POLICY_FILE = "license-policy.json";
const INVENTORY_FILE = "docs/LICENSE-INVENTORY.md";
const LOCKFILE = "pnpm-lock.yaml";

/**
 * @typedef {import("./license-policy.mjs").LicensedPackage} LicensedPackage
 * @typedef {import("./license-policy.mjs").LicenseVerdict} LicenseVerdict
 * @typedef {{ name: string, version: string, license: string, usage: string }} NonNpmTool
 * @typedef {import("./license-policy.mjs").LicensePolicy & { nonNpmTools: NonNpmTool[] }} Policy
 */

/**
 * Exécute pnpm, que le script soit lancé via `pnpm run` ou directement.
 * @param {string[]} args
 * @returns {string}
 */
function runPnpm(args) {
  const execPath = process.env["npm_execpath"];
  const result =
    execPath && /\.[cm]?js$/.test(execPath)
      ? spawnSync(process.execPath, [execPath, ...args], { encoding: "utf8" })
      : spawnSync("pnpm", args, { encoding: "utf8", shell: process.platform === "win32" });
  if (result.status !== 0) {
    throw new Error(`pnpm ${args.join(" ")} a échoué :\n${result.stderr}`);
  }
  return result.stdout;
}

/**
 * @param {string[]} args
 * @returns {LicensedPackage[]}
 */
function listLicenses(args) {
  const output = runPnpm(["licenses", "list", "--json", ...args]).trim();
  if (output === "") {
    return [];
  }
  /** @type {Record<string, (LicensedPackage & { paths?: string[] })[]>} */
  const byLicense = JSON.parse(output);
  return Object.values(byLicense)
    .flat()
    .map(({ name, versions, license, paths }) => ({
      name,
      versions,
      license,
      platformSpecific: isPlatformSpecific(paths?.[0]),
    }));
}

/**
 * Un paquet est propre à une plateforme si son package.json déclare `os` ou `cpu`.
 * @param {string | undefined} packageDir
 * @returns {boolean}
 */
function isPlatformSpecific(packageDir) {
  if (!packageDir) {
    return false;
  }
  try {
    const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
    return Array.isArray(manifest.os) || Array.isArray(manifest.cpu);
  } catch {
    return false;
  }
}

/**
 * Paquets d'exécution des applications (D-050) : fermeture des dépendances de production de apps/*, calculée sur
 * le lockfile en s'arrêtant aux racines d'outillage (racines incluses et contrôlées, sous-arbre exclu). Garde-fou : sans racines, la fermeture doit correspondre à
 * `pnpm licenses list --prod --filter ./apps/**` ; sinon le contrôle échoue.
 * @param {Policy} policy
 * @param {LicensedPackage[]} installed - inventaire complet (`pnpm licenses list`)
 * @returns {Set<string>}
 */
function appRuntimePackages(policy, installed) {
  const graph = parseLockfileGraph(readFileSync(LOCKFILE, "utf8"));
  const pnpmProd = new Set(listLicenses(["--prod", "--filter", "./apps/**"]).map((p) => p.name));
  const mismatch = closureMismatch(
    runtimeClosure(graph, "apps/", []),
    pnpmProd,
    new Set(installed.map((p) => p.name)),
    graph.platformRestricted,
  );
  if (mismatch.onlyLockfile.length > 0 || mismatch.onlyPnpm.length > 0) {
    throw new Error(
      `Fermeture de production du lockfile différente de pnpm licenses list --prod :\n` +
        `  lockfile seul : ${mismatch.onlyLockfile.join(", ") || "—"}\n` +
        `  pnpm seul : ${mismatch.onlyPnpm.join(", ") || "—"}`,
    );
  }
  return runtimeClosure(graph, "apps/", policy.toolingRoots?.packages ?? []);
}

/**
 * @param {LicenseVerdict[]} verdicts
 * @param {Policy} policy
 * @returns {string}
 */
function renderInventory(verdicts, policy) {
  const labels = {
    allowed: "Autorisée",
    "dev-tooling": "Autorisée (outillage de développement uniquement)",
    "package-exception": "Autorisée pour ce seul paquet (exception nominative)",
    rejected: "**NON AUTORISÉE**",
  };
  const exceptions = (policy.allowedForPackages ?? []).map(
    (e) => `${e.license} : ${e.packages.join(", ")} (${e.decision} — ${e.reason})`,
  );
  const rows = [
    ...new Set(
      verdicts.map(
        (v) =>
          `| ${inventoryName(v)} | ${v.versions.join(", ")} | ${v.license} | ${labels[v.status]} |`,
      ),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const tools = policy.nonNpmTools.map(
    (t) => `| ${t.name} | ${t.version} | ${t.license} | ${t.usage} |`,
  );

  return [
    "# Inventaire des licences",
    "",
    "> Fichier généré par `pnpm licenses:inventory` — ne pas modifier à la main.",
    `> Politique : \`${POLICY_FILE}\` (CDC §12.3, décisions D-035, D-036, D-040 et D-046 à D-051).`,
    "",
    `Licences autorisées : ${policy.allowed.join(", ")}.`,
    `Licences autorisées pour l'outillage de développement uniquement : ${policy.allowedForDevTooling.join(", ")}.`,
    ...(exceptions.length > 0
      ? [`Licences autorisées pour un paquet nommé uniquement : ${exceptions.join(" ; ")}.`]
      : []),
    ...(policy.toolingRoots
      ? [
          `Racines d'outillage (${policy.toolingRoots.decision}), contrôlées elles-mêmes comme dépendances d'exécution, dont le sous-arbre n'est pas une dépendance ` +
            `d'exécution des applications, sauf paquet également atteint par un chemin d'exécution : ` +
            `${policy.toolingRoots.packages.join(", ")}.`,
        ]
      : []),
    "",
    "## Dépendances npm (toutes, y compris développement)",
    "",
    "| Paquet | Versions | Licence | Statut |",
    "|---|---|---|---|",
    ...rows,
    "",
    "## Outils hors npm",
    "",
    "| Outil | Version | Licence | Usage |",
    "|---|---|---|---|",
    ...tools,
    "",
  ].join("\n");
}

function main() {
  const command = process.argv[2];
  if (command !== "check" && command !== "inventory") {
    console.error("Usage : node scripts/licenses.mjs <check|inventory>");
    process.exit(2);
  }

  /** @type {Policy} */
  const policy = JSON.parse(readFileSync(POLICY_FILE, "utf8"));
  const all = listLicenses([]);
  const appRuntime = existsSync("apps") ? appRuntimePackages(policy, all) : new Set();
  const verdicts = evaluate(all, policy, appRuntime);
  const inventory = renderInventory(verdicts, policy);

  if (command === "inventory") {
    writeFileSync(INVENTORY_FILE, inventory);
    console.log(`${INVENTORY_FILE} régénéré (${verdicts.length} paquets).`);
    return;
  }

  const rejected = verdicts.filter((v) => v.status === "rejected");
  const devTooling = verdicts.filter((v) => v.status === "dev-tooling");
  const packageExceptions = verdicts.filter((v) => v.status === "package-exception");
  console.log(
    `${verdicts.length} paquets analysés : ` +
      `${verdicts.length - rejected.length - devTooling.length - packageExceptions.length} autorisés, ` +
      `${devTooling.length} outillage de développement, ${packageExceptions.length} exception(s) nominative(s), ` +
      `${rejected.length} non autorisés.`,
  );

  let failed = false;
  if (rejected.length > 0) {
    failed = true;
    console.error("\nLicences non autorisées (validation écrite requise, CDC §12.3) :");
    for (const v of rejected) {
      console.error(`  - ${v.name}@${v.versions.join(",")} : ${v.license}`);
    }
  }
  const current = existsSync(INVENTORY_FILE) ? readFileSync(INVENTORY_FILE, "utf8") : "";
  if (current.replace(/\r\n/g, "\n") !== inventory) {
    failed = true;
    console.error(`\n${INVENTORY_FILE} n'est pas à jour : exécuter \`pnpm licenses:inventory\`.`);
  }
  if (failed) {
    process.exit(1);
  }
  console.log("Contrôle des licences : OK.");
}

main();
