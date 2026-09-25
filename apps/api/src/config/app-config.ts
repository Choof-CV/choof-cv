import { readFileSync } from "node:fs";
import { z } from "zod";

/** Jeton d'injection de la configuration validée au démarrage. */
export const APP_CONFIG = Symbol("APP_CONFIG");

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

const commonSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
});

const apiSchema = commonSchema.extend({
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  OPENAPI_ENABLED: z.enum(["true", "false"]).optional(),
  DATABASE_HOST: z.string().min(1).default("127.0.0.1"),
  DATABASE_PORT: z.coerce.number().int().min(1).max(65_535).default(5432),
  DATABASE_NAME: z.string().min(1).default("choofcv_dev"),
  DATABASE_USER: z.string().min(1).default("choofcv_dev"),
  // Le mot de passe n'est jamais passé en clair : seul le chemin d'un fichier hors dépôt est accepté.
  DATABASE_PASSWORD_FILE: z.string().min(1),
});

export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export interface WorkerConfig {
  nodeEnv: "development" | "test" | "production";
  logLevel: LogLevel;
}

export interface ApiConfig extends WorkerConfig {
  host: string;
  port: number;
  openApiEnabled: boolean;
  database: DatabaseConfig;
}

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

type Environment = Record<string, string | undefined>;

function parse<TSchema extends z.ZodType>(schema: TSchema, env: Environment): z.output<TSchema> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => String(issue.path[0] ?? "?")))];
    throw new ConfigError(
      `Invalid or missing environment variables: ${names.join(", ")} (see .env.example)`,
    );
  }
  return result.data;
}

/** Configuration du worker : aucune dépendance à la base au LOT 03. */
export function loadWorkerConfig(env: Environment = process.env): WorkerConfig {
  const values = parse(commonSchema, env);
  return { nodeEnv: values.NODE_ENV, logLevel: values.LOG_LEVEL };
}

/** Configuration de l'API ; échoue avec un message explicite si une variable manque. */
export function loadApiConfig(
  env: Environment = process.env,
  readSecret: (path: string) => string = (path) => readFileSync(path, "utf8"),
): ApiConfig {
  const values = parse(apiSchema, env);
  let password: string;
  try {
    password = readSecret(values.DATABASE_PASSWORD_FILE).trim();
  } catch {
    throw new ConfigError("DATABASE_PASSWORD_FILE is not readable (see .env.example)");
  }
  if (password === "") {
    throw new ConfigError("DATABASE_PASSWORD_FILE is empty (see .env.example)");
  }
  return {
    nodeEnv: values.NODE_ENV,
    logLevel: values.LOG_LEVEL,
    host: values.HOST,
    port: values.PORT,
    // Documentation OpenAPI : active par défaut hors production, pilotable explicitement.
    openApiEnabled:
      values.OPENAPI_ENABLED === undefined
        ? values.NODE_ENV !== "production"
        : values.OPENAPI_ENABLED === "true",
    database: {
      host: values.DATABASE_HOST,
      port: values.DATABASE_PORT,
      database: values.DATABASE_NAME,
      user: values.DATABASE_USER,
      password,
    },
  };
}
