// @ts-check
// Analyseur des runs du POC feed (LOT 05, contrat de mesure V1, branche poc/feed-perf uniquement).
// Usage : node apps/feed-poc/tools/analyze.mjs <run.jsonl | dossier>... [--out results.json]
// - chaque <run_id>.jsonl est complété, s'ils existent à côté, par <run_id>.adb.json (tools/parse-adb.mjs)
//   et <run_id>.server.jsonl (tools/hls-server.mjs) ;
// - un dossier est lu à plat (fichiers *.jsonl hors *.server.jsonl, sans récursion) ;
// - deux fichiers portant le même run_id : erreur explicite, aucun résultat écrit (code de sortie 1) ;
// - sans --out, le résultat est écrit sur la sortie standard.
// Toute la logique de calcul est dans lib/analysis.mjs (pure, testée). Aucune mesure n'est fabriquée :
// une donnée absente apparaît comme "missing", "not-instrumented", "incomplete-data" ou "insufficient-data".
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { analyzeRuns } from "./lib/analysis.mjs";
import { isMainModule } from "./lib/cli.mjs";

const SERVER_SUFFIX = ".server.jsonl";

/**
 * Développe les arguments en liste triée de fichiers de run (.jsonl, hors journaux serveur).
 * @param {readonly string[]} paths
 * @returns {string[]}
 */
export function collectRunFiles(paths) {
  const files = new Set();
  for (const p of paths) {
    const full = resolve(p);
    if (statSync(full).isDirectory()) {
      for (const name of readdirSync(full)) {
        if (name.endsWith(".jsonl") && !name.endsWith(SERVER_SUFFIX)) files.add(join(full, name));
      }
    } else if (!full.endsWith(SERVER_SUFFIX)) {
      files.add(full);
    }
  }
  return [...files].sort();
}

/**
 * Lit les runs et leurs fichiers compagnons, puis produit l'objet results.json.
 * Seuls les noms de fichiers (pas les chemins absolus) figurent dans le résultat.
 * @param {readonly string[]} files
 */
export function analyzeFiles(files) {
  const inputs = files.map((file) => {
    const base = file.replace(/\.jsonl$/, "");
    const adbPath = `${base}.adb.json`;
    const serverPath = `${base}${SERVER_SUFFIX}`;
    /** @type {{ file: string, data: unknown } | null} */
    let adb = null;
    if (existsSync(adbPath)) {
      /** @type {unknown} */
      let data;
      try {
        data = JSON.parse(readFileSync(adbPath, "utf8"));
      } catch {
        data = null;
      }
      adb = { file: basename(adbPath), data };
    }
    const server = existsSync(serverPath)
      ? { file: basename(serverPath), text: readFileSync(serverPath, "utf8") }
      : null;
    return { file: basename(file), text: readFileSync(file, "utf8"), adb, server };
  });
  return analyzeRuns(inputs);
}

/**
 * Sérialisation stable (indentation fixe, fin de ligne finale).
 * @param {unknown} results
 */
export function formatResults(results) {
  return `${JSON.stringify(results, null, 2)}\n`;
}

function main() {
  const args = process.argv.slice(2);
  /** @type {string | null} */
  let out = null;
  const paths = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = /** @type {string} */ (args[i]);
    if (arg === "--out") {
      out = args[i + 1] ?? null;
      i += 1;
      if (out === null) {
        console.error("--out : chemin attendu");
        process.exit(2);
      }
    } else {
      paths.push(arg);
    }
  }
  if (paths.length === 0) {
    console.error(
      "Usage : node apps/feed-poc/tools/analyze.mjs <run.jsonl | dossier>... [--out results.json]",
    );
    process.exit(2);
  }
  const files = collectRunFiles(paths);
  if (files.length === 0) {
    console.error("Aucun fichier .jsonl trouvé.");
    process.exit(2);
  }
  let text;
  try {
    text = formatResults(analyzeFiles(files));
  } catch (error) {
    console.error(`Analyse refusée : ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  if (out === null) process.stdout.write(text);
  else writeFileSync(out, text);
}

if (isMainModule(import.meta.url)) main();
