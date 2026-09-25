// @ts-check
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Vrai si le module d'URL `moduleUrl` est le script lancé (et non importé par les tests).
 * Casse ignorée sous Windows (lettre de lecteur).
 * @param {string} moduleUrl - import.meta.url du module appelant
 */
export function isMainModule(moduleUrl) {
  const entry = process.argv[1];
  if (!entry) return false;
  const a = resolve(entry);
  const b = fileURLToPath(moduleUrl);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
