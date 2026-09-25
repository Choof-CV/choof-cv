// @ts-check
// Point d'entrée de `pnpm dev:up` / `pnpm dev:down` (LOT 02) : exécute scripts/dev-services.sh.
// Docker Engine tourne dans Ubuntu sous WSL2 (D-038, D-039) : sous Windows, la commande est relayée par
// wsl.exe vers la distribution CHOOFCV_WSL_DISTRO (Ubuntu-24.04 par défaut) ; sous Linux, bash est appelé directement.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_WSL_DISTRO = "Ubuntu-24.04";
export const ACTIONS = ["up", "down", "status"];

/**
 * Construit la commande à exécuter pour une action.
 * @param {string} action - up, down ou status
 * @param {NodeJS.Platform} platform
 * @param {string} repoRoot - racine du dépôt (chemin natif de la plateforme)
 * @param {string} [distro] - distribution WSL (Windows uniquement)
 * @returns {{ command: string, args: string[] }}
 */
export function buildCommand(action, platform, repoRoot, distro = DEFAULT_WSL_DISTRO) {
  if (!ACTIONS.includes(action)) {
    throw new Error(`Action inconnue : ${action} (attendu : ${ACTIONS.join(", ")})`);
  }
  if (platform === "win32") {
    return {
      command: "wsl.exe",
      args: ["-d", distro, "--cd", repoRoot, "--", "bash", "scripts/dev-services.sh", action],
    };
  }
  return { command: "bash", args: [join(repoRoot, "scripts", "dev-services.sh"), action] };
}

function main() {
  const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
  const action = process.argv[2] ?? "";
  let command;
  try {
    command = buildCommand(action, process.platform, repoRoot, process.env["CHOOFCV_WSL_DISTRO"]);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  const result = spawnSync(command.command, command.args, { stdio: "inherit" });
  if (result.error) {
    console.error(`Impossible de lancer ${command.command} : ${result.error.message}`);
    process.exit(1);
  }
  if (process.platform === "win32" && action === "up" && result.status === 0) {
    console.log(
      "\nRappel : WSL arrête Ubuntu (et donc les services) environ 10 s après la fermeture de la dernière " +
        "session ; garder un terminal Ubuntu ouvert pendant le développement (docs/LOCAL-RUNBOOK.md).",
    );
  }
  process.exit(result.status ?? 1);
}

/**
 * Vrai si ce module est le script lancé (et non importé par les tests). Casse ignorée sous Windows.
 * @param {string} a
 * @param {string} b
 */
function samePath(a, b) {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  main();
}
