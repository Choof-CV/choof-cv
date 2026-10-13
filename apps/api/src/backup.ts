// Sauvegarde et restauration de la base ET des fichiers privés (CDC §11, §12.1, §15 « Sauvegarde »).
//   node dist/backup.js create --dir <dossier> [--keep <n>]   → nouvelle sauvegarde cohérente (code 1 si incomplète)
//   node dist/backup.js verify <sauvegarde>                    → contrôle des empreintes SHA-256
//   node dist/backup.js restore <sauvegarde> --database <nom>  [--skip-media]
//                                                              → NOUVELLE base (refusée si elle existe), fichiers manquants
// Connexion et stockage : mêmes variables que l'API (DATABASE_*, MEDIA_S3_*). Outils PostgreSQL : PATH, ou
// BACKUP_PG_WRAPPER (ex. scripts/pg-client-docker.sh). Aucune valeur secrète n'est écrite dans la sortie.
import { loadApiConfig } from "./config/app-config.js";
import { S3MediaStorage } from "./media/s3-media-storage.js";
import { createBackup, restoreBackup, verifyBackup } from "./operations/backup.js";

const USAGE = [
  "Usage :",
  "  node dist/backup.js create --dir <dossier> [--keep <n>]",
  "  node dist/backup.js verify <sauvegarde>",
  "  node dist/backup.js restore <sauvegarde> --database <nouvelle_base> [--skip-media]",
].join("\n");

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--"))
    throw new Error(`valeur manquante pour ${name}`);
  args.splice(index, 2);
  return value;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...args] = argv;
  const wrapper = process.env["BACKUP_PG_WRAPPER"];
  const tools = wrapper === undefined || wrapper === "" ? {} : { wrapper };
  if (command === "verify" && args.length === 1 && args[0] !== undefined) {
    const problems = await verifyBackup(args[0]);
    for (const problem of problems) console.error(`- ${problem}`);
    console.log(problems.length === 0 ? "Sauvegarde intègre." : "Sauvegarde NON intègre.");
    return problems.length === 0 ? 0 : 1;
  }
  const config = loadApiConfig();
  const storage = config.media === undefined ? null : new S3MediaStorage(config.media);
  if (command === "create") {
    const directory = option(args, "--dir");
    const keepText = option(args, "--keep");
    if (directory === undefined || args.length > 0) {
      console.error(USAGE);
      return 2;
    }
    const keep = keepText === undefined ? undefined : Number(keepText);
    const result = await createBackup({
      database: config.database,
      storage,
      directory,
      tools,
      ...(keep === undefined ? {} : { keep }),
    });
    const { manifest } = result;
    console.log(
      `Sauvegarde ${manifest.complete ? "complète" : "INCOMPLÈTE"} : ${result.path}\n` +
        `  base ${manifest.database.name} : ${String(manifest.database.bytes)} octets, ` +
        `${String(manifest.database.migrations.length)} migrations\n` +
        `  fichiers : ${String(manifest.media.count)} (${String(manifest.media.bytes)} octets), ` +
        `absents : ${String(manifest.media.missing.length)}` +
        (result.removed.length > 0
          ? `\n  anciennes sauvegardes supprimées : ${result.removed.join(", ")}`
          : ""),
    );
    return manifest.complete ? 0 : 1;
  }
  if (command === "restore" && args[0] !== undefined) {
    const path = args.shift() as string;
    const skipMedia = args.includes("--skip-media");
    const rest = args.filter((arg) => arg !== "--skip-media");
    const targetDatabase = option(rest, "--database");
    if (targetDatabase === undefined || rest.length > 0) {
      console.error(USAGE);
      return 2;
    }
    const result = await restoreBackup({
      path,
      database: config.database,
      targetDatabase,
      storage: skipMedia ? null : storage,
      tools,
    });
    console.log(
      `Restauration terminée dans la base ${result.database} : ${String(result.tables)} tables vérifiées\n` +
        `  fichiers réécrits : ${String(result.mediaWritten)}, déjà présents : ${String(result.mediaAlreadyPresent)}`,
    );
    return 0;
  }
  console.error(USAGE);
  return 2;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // Message seul : ni pile, ni configuration (aucun secret dans la sortie).
  console.error(`Échec : ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
