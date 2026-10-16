// Read-only preparation report; --connect adds a PostgreSQL connection, never migrations or sends.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import { ConfigError, loadApiConfig } from "./config/app-config.js";
import { preparationChecks, type PreparationCheck } from "./operations/preflight.js";

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--connect") || args.length > 1) {
    console.error("Usage : node dist/preflight.js [--connect]");
    return 2;
  }
  const config = loadApiConfig();
  const checks = preparationChecks(config);
  if (config.videoFfmpegPath) {
    let encoders = "";
    try {
      encoders = (
        await promisify(execFile)(config.videoFfmpegPath, ["-hide_banner", "-encoders"], {
          timeout: 10_000,
          maxBuffer: 1_000_000,
        })
      ).stdout;
    } catch {
      /* Fixed message only; subprocess output can contain private paths. */
    }
    checks.push({
      id: "video-encoders",
      ok: ["libopenh264", "aac", "mjpeg"].every((codec) =>
        new RegExp("\\b" + codec + "\\b").test(encoders),
      ),
      label: "FFmpeg exécutable : OpenH264, AAC et JPEG",
    });
  }
  if (args.includes("--connect")) {
    if (config.database.ssl && config.database.sslRootCertFile) {
      const client = new pg.Client({
        ...config.database,
        connectionTimeoutMillis: 5000,
        query_timeout: 5000,
        application_name: "choofcv-preflight",
      });
      try {
        await client.connect();
        const { rows } = await client.query<{ tls: boolean; version: number; superuser: boolean }>(
          "SELECT (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls, current_setting('server_version_num')::int AS version, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser",
        );
        const result = rows[0];
        checks.push({
          id: "database-connection",
          ok: result?.tls === true && result.version >= 180000 && result.superuser === false,
          label: "Connexion réelle : PostgreSQL ≥18, TLS actif, rôle non super-utilisateur",
        });
      } catch {
        checks.push({
          id: "database-connection",
          ok: false,
          label:
            "Connexion PostgreSQL vérifiée impossible : vérifier certificat, DNS, accès et rôle",
        });
      } finally {
        await client.end();
      }
    } else {
      checks.push({
        id: "database-connection",
        ok: false,
        label:
          "Connexion non tentée : activer DATABASE_SSL_MODE=verify-full et DATABASE_SSL_CA_FILE",
      });
    }
  }
  for (const check of checks) console.log(formatCheck(check));
  console.log(
    "Ce contrôle ne valide pas la recette, les sauvegardes, les textes légaux ni la séparation des environnements.",
  );
  return checks.every((check) => check.ok) ? 0 : 1;
}
function formatCheck(check: PreparationCheck): string {
  return (check.ok ? "OK" : "À FAIRE") + " — " + check.label;
}
try {
  process.exitCode = await main();
} catch (error) {
  console.error(
    error instanceof ConfigError
      ? error.message
      : "Contrôle impossible ; vérifier la configuration et les fichiers accessibles au service.",
  );
  process.exitCode = 1;
}
