import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import type { ClientConfig } from "pg";

/**
 * Migrations SQL versionnées (D-007, O-002 : node-pg-migrate). Outil séparé de l'API : jamais importé
 * par `src/`, donc jamais exécuté au démarrage de l'API ni présent dans son image d'exécution.
 */

/** Fichiers `<AAAAMMJJHHMMSSmmm>_<nom>.sql`, chacun avec une section « Up Migration » et « Down Migration ». */
export const MIGRATIONS_DIR = fileURLToPath(new URL("./migrations", import.meta.url));

/** Table de suivi des migrations appliquées (créée et gérée par node-pg-migrate). */
export const MIGRATIONS_TABLE = "schema_migrations";

export type MigrationDirection = "up" | "down";

export interface MigrateOptions {
  direction: MigrationDirection;
  /** Nombre de migrations à appliquer ou à annuler ; `Infinity` pour toutes. */
  count: number;
  database: ClientConfig;
  /** Journal des étapes (aucune requête ni aucun secret n'y est écrit). */
  log?: (message: string) => void;
}

/** Applique ou annule des migrations ; renvoie les noms des migrations exécutées, dans l'ordre. */
export async function migrate(options: MigrateOptions): Promise<string[]> {
  const log = options.log ?? (() => undefined);
  const executed = await runner({
    databaseUrl: options.database,
    dir: MIGRATIONS_DIR,
    migrationsTable: MIGRATIONS_TABLE,
    direction: options.direction,
    count: options.count,
    // Refus d'une migration non appliquée placée avant une migration déjà appliquée.
    checkOrder: true,
    // Toutes les migrations d'une exécution dans une seule transaction : tout ou rien.
    singleTransaction: true,
    // Verrou consultatif PostgreSQL : une seconde exécution simultanée échoue immédiatement.
    advisoryLockMode: "fail",
    logger: { info: log, warn: log, error: log },
  });
  return executed.map((migration) => migration.name);
}
