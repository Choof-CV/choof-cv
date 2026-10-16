// Démonstration du fil vidéo des talents (CDC §7.2) : base de développement `choofcv_dev` UNIQUEMENT.
// Les vidéos sont de VRAIES vidéos verticales (30 à 90 s, 9:16) fournies par l'utilisateur, filmées avec l'accord
// des personnes. Un candidat de démonstration est créé par vidéo ; profil et CV vidéo passent par l'API démarrée.
//
//   node --env-file=<.env> db/recette/demo-feed.ts seed --videos <dossier> [--api <url>] [--public]  → crée et publie
//     (--public : aussi dans le fil public sans compte, si les personnes filmées l'ont accepté)
//   node --env-file=<.env> db/recette/demo-feed.ts status                                  → état
//   node --env-file=<.env> db/recette/demo-feed.ts cleanup                                 → supprime tout
//
// Dossier : les fichiers .mp4 / .mov / .m4v, et facultativement `demo.json` (prénom, titre, métier, ville,
// compétences par vidéo ; voir docs/database/demo-feed.md). Mot de passe des comptes écrit hors du dépôt
// (~/.choofcv/recette/demo-feed-comptes.txt, mode 600).
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { loadApiConfig } from "../../src/config/app-config.ts";
import { cleanupDemoFeed, demoStatus, seedDemoFeed } from "./demo-feed-seed.ts";

const USAGE =
  "Usage: node db/recette/demo-feed.ts <seed --videos <dossier> [--api <url>] [--public] | status | cleanup>";
/** Seule base autorisée : la base de développement locale. */
const DEV_DATABASE = "choofcv_dev";
const CREDENTIALS_FILE = join(homedir(), ".choofcv", "recette", "demo-feed-comptes.txt");

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  const option = (name: string) => {
    const index = rest.indexOf(`--${name}`);
    return index === -1 ? undefined : rest[index + 1];
  };
  const config = loadApiConfig();
  if (config.nodeEnv === "production" || config.database.database !== DEV_DATABASE) {
    console.error(`Refusé : démonstration autorisée uniquement dans ${DEV_DATABASE}.`);
    return 2;
  }
  const db = new pg.Client({ ...config.database, application_name: "choofcv-demo-feed" });
  await db.connect();
  try {
    switch (command) {
      case "seed": {
        const videosDir = option("videos");
        if (videosDir === undefined) {
          console.error(USAGE);
          return 2;
        }
        const password = randomBytes(18).toString("base64url");
        const report = await seedDemoFeed(db, {
          api: option("api") ?? "http://127.0.0.1:3000",
          videosDir,
          password,
          publicListing: rest.includes("--public"),
        });
        if (report.published.length > 0) {
          mkdirSync(join(homedir(), ".choofcv", "recette"), { recursive: true, mode: 0o700 });
          const previous = existsSync(CREDENTIALS_FILE)
            ? ""
            : "# Candidats de DÉMONSTRATION (choofcv_dev uniquement).\n";
          writeFileSync(
            CREDENTIALS_FILE,
            previous +
              report.published.map((item) => `${item.email} : ${password}`).join("\n") +
              "\n",
            { mode: 0o600, flag: "a" },
          );
          chmodSync(CREDENTIALS_FILE, 0o600);
        }
        console.log(
          `${String(report.published.length)} vidéo(s) publiée(s), ${String(report.failed.length)} refusée(s).`,
        );
        await printStatus(db);
        return report.failed.length === 0 ? 0 : 1;
      }
      case "status":
        await printStatus(db);
        return 0;
      case "cleanup": {
        const removed = await cleanupDemoFeed(db);
        rmSync(CREDENTIALS_FILE, { force: true });
        console.log(
          `${String(removed)} candidat(s) de démonstration supprimé(s). Fichiers libérés : en file media_storage_deletions (purgés par l'API).`,
        );
        await printStatus(db);
        return 0;
      }
      default:
        console.error(USAGE);
        return 2;
    }
  } finally {
    await db.end();
  }
}

async function printStatus(db: pg.Client): Promise<void> {
  const state = await demoStatus(db);
  console.log(`candidats de démonstration : ${String(state.accounts)}`);
  console.log(
    `CV vidéo publiés : ${String(state.publishedVideos)} ; autres : ${String(state.otherVideos)}`,
  );
  console.log(`identifiants : ${existsSync(CREDENTIALS_FILE) ? CREDENTIALS_FILE : "absent"}`);
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // Message seul : ni pile, ni configuration de connexion, ni mot de passe.
  console.error(`Démo du fil : échec — ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
