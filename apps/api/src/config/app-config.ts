import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { z } from "zod";
import {
  loadApiConfig as loadRestoredConfig,
  type ApiConfig as RestoredConfig,
} from "../restored/config/app-config.js";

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
  DATABASE_SCHEMA: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,62}$/)
    .default("choofcv_v1"),
  // Le mot de passe n'est jamais passé en clair : seul le chemin d'un fichier hors dépôt est accepté.
  DATABASE_PASSWORD_FILE: z.string().min(1),
  AUTH_ENABLED: z.enum(["true", "false"]).default("false"),
  AUTH_HMAC_KEY_FILE: z.string().min(1).optional(),
  AUTH_DELIVERY: z.enum(["mailpit", "outbox"]).default("mailpit"),
  AUTH_MAILPIT_URL: z.string().url().default("http://127.0.0.1:8025"),
  AUTH_OUTBOX_DIRECTORY: z.string().min(1).default(".local/verification"),
  RESTORED_BUSINESS_ENABLED: z.enum(["true", "false"]).default("false"),
  RESTORED_BUSINESS_SCHEMA: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,62}$/)
    .default("public"),
});

export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  options?: string;
  schema?: string;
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
  restoredBusiness?: RestoredConfig;
  identity?: {
    key: string;
    delivery: "mailpit" | "outbox";
    mailpitUrl: string;
    outboxDirectory: string;
  };
}

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

type Environment = Record<string, string | undefined>;

/** Reads an existing WSL secret without writing a Windows copy or exposing it in diagnostics. */
export function readSecretFile(path: string): string {
  if (process.platform === "win32" && path.startsWith("/")) {
    return execFileSync(
      "wsl.exe",
      ["-d", process.env.CHOOFCV_WSL_DISTRO ?? "Ubuntu-24.04", "--", "cat", path],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 },
    );
  }
  return readFileSync(path, "utf8");
}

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
  readSecret: (path: string) => string = readSecretFile,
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
  let identity: ApiConfig["identity"];
  if (values.AUTH_ENABLED === "true") {
    if (values.NODE_ENV === "production")
      throw new ConfigError(
        "Local verification delivery is forbidden in production; configure an approved production provider first",
      );
    if (!values.AUTH_HMAC_KEY_FILE)
      throw new ConfigError("AUTH_HMAC_KEY_FILE is required when AUTH_ENABLED=true");
    let key: string;
    try {
      key = readSecret(values.AUTH_HMAC_KEY_FILE).trim();
    } catch {
      throw new ConfigError("AUTH_HMAC_KEY_FILE is not readable");
    }
    if (key.length < 32)
      throw new ConfigError("AUTH_HMAC_KEY_FILE must contain at least 32 characters");
    const url = new URL(values.AUTH_MAILPIT_URL);
    if (
      url.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username ||
      url.password
    )
      throw new ConfigError("AUTH_MAILPIT_URL must be local");
    identity = {
      key,
      delivery: values.AUTH_DELIVERY,
      mailpitUrl: values.AUTH_MAILPIT_URL,
      outboxDirectory: values.AUTH_OUTBOX_DIRECTORY,
    };
  }
  return {
    ...(identity ? { identity } : {}),
    ...(values.RESTORED_BUSINESS_ENABLED === "true"
      ? {
          restoredBusiness: {
            ...loadRestoredConfig(env, (path) =>
              path === values.DATABASE_PASSWORD_FILE ? password : readSecret(path),
            ),
            backgroundJobsEnabled: values.NODE_ENV !== "test",
            database: {
              host: values.DATABASE_HOST,
              port: values.DATABASE_PORT,
              database: values.DATABASE_NAME,
              user: values.DATABASE_USER,
              password,
              options: `-c search_path=${values.RESTORED_BUSINESS_SCHEMA}`,
            },
          },
        }
      : {}),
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
      schema: values.DATABASE_SCHEMA,
    },
  };
}
