// Commande de migration (D-007) : exécution explicite et séparée, jamais au démarrage de l'API.
//   node db/cli.ts up     → applique toutes les migrations en attente
//   node db/cli.ts down   → annule la dernière migration appliquée (une seule à la fois)
// Connexion : mêmes variables que l'API (DATABASE_HOST, _PORT, _NAME, _USER, DATABASE_PASSWORD_FILE).
import { loadApiConfig } from "../src/config/app-config.ts";
import { migrate } from "./migrator.ts";

const USAGE = "Usage: node db/cli.ts <up|down>";

async function main(args: string[]): Promise<number> {
  const [command, ...extra] = args;
  if ((command !== "up" && command !== "down") || extra.length > 0) {
    console.error(USAGE);
    return 2;
  }
  const { database } = loadApiConfig();
  const executed = await migrate({
    direction: command,
    count: command === "up" ? Number.POSITIVE_INFINITY : 1,
    database: { ...database, application_name: "choofcv-migrate" },
    log: (message) => console.log(message),
  });
  console.log(
    executed.length === 0
      ? `Aucune migration à exécuter (${command}).`
      : `${command === "up" ? "Appliquées" : "Annulées"} : ${executed.join(", ")}`,
  );
  return 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // Message seul : ni pile, ni configuration de connexion (aucun secret dans la sortie).
  console.error(`Migration échouée : ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
