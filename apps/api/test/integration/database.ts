import { randomBytes } from "node:crypto";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { expect } from "vitest";
import { POSTGRES_TEST_IMAGE } from "./postgres-image.js";

/** Base PostgreSQL 18.6 jetable (Testcontainers) : isolée, détruite à la fin de chaque fichier de test. */
export async function startPostgres(): Promise<StartedPostgreSqlContainer> {
  return new PostgreSqlContainer(POSTGRES_TEST_IMAGE)
    .withDatabase("choofcv_it")
    .withUsername("choofcv_it")
    .withPassword(randomBytes(18).toString("hex"))
    .start();
}

export function connectionConfig(container: StartedPostgreSqlContainer): pg.ClientConfig {
  return {
    host: container.getHost(),
    port: container.getPort(),
    database: container.getDatabase(),
    user: container.getUsername(),
    password: container.getPassword(),
  };
}

export async function connect(container: StartedPostgreSqlContainer): Promise<pg.Client> {
  const client = new pg.Client(connectionConfig(container));
  await client.connect();
  return client;
}

/** Vérifie qu'une requête échoue avec le code SQLSTATE attendu et, si donnée, la contrainte nommée. */
export async function expectViolation(
  query: Promise<unknown>,
  sqlState: string,
  constraint?: string,
): Promise<void> {
  const error = await query.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error, "la requête aurait dû être refusée").toBeInstanceOf(pg.DatabaseError);
  const dbError = error as pg.DatabaseError;
  expect(dbError.code, dbError.message).toBe(sqlState);
  if (constraint !== undefined) {
    expect(dbError.constraint, dbError.message).toBe(constraint);
  }
}

/** Codes SQLSTATE utilisés par les tests. */
export const SQLSTATE = {
  notNull: "23502",
  foreignKey: "23503",
  /** Suppression bloquée par ON DELETE RESTRICT (restrict_violation). */
  restrict: "23001",
  unique: "23505",
  check: "23514",
} as const;
