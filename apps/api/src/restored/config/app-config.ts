import { readFileSync } from "node:fs";
import { z } from "zod";
import type { S3StorageConfig } from "../media/s3-media-storage.js";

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
  BACKGROUND_JOBS_ENABLED: z.enum(["true", "false"]).optional(),
  OPENAPI_ENABLED: z.enum(["true", "false"]).optional(),
  VIDEO_FFMPEG_PATH: z.string().min(1).optional(),
  LIVEKIT_URL: z.url().optional(),
  LIVEKIT_API_KEY_FILE: z.string().min(1).optional(),
  // Compatibility with the existing local environment; the secret still comes from a file.
  LIVEKIT_API_KEY: z.string().min(1).optional(),
  LIVEKIT_API_SECRET_FILE: z.string().min(1).optional(),
  PUSH_FCM_SERVICE_ACCOUNT_FILE: z.string().min(1).optional(),
  PUSH_APNS_KEY_FILE: z.string().min(1).optional(),
  PUSH_APNS_KEY_ID: z
    .string()
    .regex(/^[A-Z0-9]{10}$/)
    .optional(),
  PUSH_APNS_TEAM_ID: z
    .string()
    .regex(/^[A-Z0-9]{10}$/)
    .optional(),
  PUSH_APNS_TOPIC: z
    .string()
    .regex(/^[A-Za-z0-9.-]+$/)
    .optional(),
  PUSH_APNS_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),
  DATABASE_HOST: z.string().min(1).default("127.0.0.1"),
  DATABASE_PORT: z.coerce.number().int().min(1).max(65_535).default(5432),
  DATABASE_NAME: z.string().min(1).default("choofcv_dev"),
  DATABASE_USER: z.string().min(1).default("choofcv_dev"),
  // Le mot de passe n'est jamais passé en clair : seul le chemin d'un fichier hors dépôt est accepté.
  DATABASE_PASSWORD_FILE: z.string().min(1),
  // Stockage des fichiers privés (Lot 3.D : photo, CV PDF), compatible S3. Facultatif : sans
  // MEDIA_S3_ENDPOINT, l'API démarre et les routes de fichiers répondent 503. Clés lues depuis des fichiers.
  MEDIA_S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  MEDIA_S3_REGION: z.string().min(1).default("us-east-1"),
  MEDIA_S3_BUCKET: z.string().min(1).optional(),
  MEDIA_S3_ACCESS_KEY_FILE: z.string().min(1).optional(),
  MEDIA_S3_SECRET_KEY_FILE: z.string().min(1).optional(),
});

export interface DatabaseConfig {
  options?: string;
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
  /** Stockage des fichiers privés ; absent : fonctionnalités de fichiers indisponibles (503). */
  media?: S3StorageConfig;
  videoFfmpegPath?: string;
  /** False on HTTP replicas when a dedicated worker owns background processing. */
  backgroundJobsEnabled?: boolean;
  livekit?: { url: string; apiKey: string; apiSecret: string };
  nativePush?: {
    fcm?: { projectId: string; clientEmail: string; privateKey: string };
    apns?: { privateKey: string; keyId: string; teamId: string; topic: string; sandbox: boolean };
  };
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
  const media = loadMediaConfig(values, readSecret);
  const livekit = loadLiveConfig(values, readSecret);
  const nativePush = loadPushConfig(values, readSecret);
  return {
    nodeEnv: values.NODE_ENV,
    logLevel: values.LOG_LEVEL,
    host: values.HOST,
    ...(values.VIDEO_FFMPEG_PATH === undefined
      ? {}
      : { videoFfmpegPath: values.VIDEO_FFMPEG_PATH }),
    port: values.PORT,
    ...(values.BACKGROUND_JOBS_ENABLED === undefined
      ? {}
      : { backgroundJobsEnabled: values.BACKGROUND_JOBS_ENABLED === "true" }),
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
    ...(media === undefined ? {} : { media }),
    ...(livekit === undefined ? {} : { livekit }),
    ...(nativePush === undefined ? {} : { nativePush }),
  };
}

function loadLiveConfig(values: z.output<typeof apiSchema>, readSecret: (path: string) => string) {
  if (
    !values.LIVEKIT_URL &&
    !values.LIVEKIT_API_KEY_FILE &&
    !values.LIVEKIT_API_KEY &&
    !values.LIVEKIT_API_SECRET_FILE
  )
    return;
  if (
    !values.LIVEKIT_URL ||
    (!values.LIVEKIT_API_KEY_FILE && !values.LIVEKIT_API_KEY) ||
    !values.LIVEKIT_API_SECRET_FILE
  )
    throw new ConfigError("LIVEKIT_URL and both LiveKit credential files are required");
  const url = new URL(values.LIVEKIT_URL);
  if (
    url.username ||
    url.password ||
    !["wss:", "ws:"].includes(url.protocol) ||
    (values.NODE_ENV === "production" && url.protocol !== "wss:")
  )
    throw new ConfigError("LIVEKIT_URL must use WSS in production and contain no credentials");
  try {
    const apiKey = values.LIVEKIT_API_KEY_FILE
      ? readSecret(values.LIVEKIT_API_KEY_FILE).trim()
      : (values.LIVEKIT_API_KEY ?? "").trim();
    const apiSecret = readSecret(values.LIVEKIT_API_SECRET_FILE).trim();
    if (!apiKey || apiSecret.length < 32) throw new Error("Invalid credentials");
    return { url: url.toString(), apiKey, apiSecret };
  } catch {
    throw new ConfigError("LiveKit credential files are unreadable or invalid");
  }
}

function loadPushConfig(
  values: z.output<typeof apiSchema>,
  readSecret: (path: string) => string,
): ApiConfig["nativePush"] {
  const result: NonNullable<ApiConfig["nativePush"]> = {};
  if (values.PUSH_FCM_SERVICE_ACCOUNT_FILE) {
    try {
      const raw = z
        .object({
          project_id: z.string().regex(/^[a-z0-9-]+$/),
          client_email: z.email(),
          private_key: z.string().min(1),
        })
        .parse(JSON.parse(readSecret(values.PUSH_FCM_SERVICE_ACCOUNT_FILE)));
      result.fcm = {
        projectId: raw.project_id,
        clientEmail: raw.client_email,
        privateKey: raw.private_key,
      };
    } catch {
      throw new ConfigError("PUSH_FCM_SERVICE_ACCOUNT_FILE is unreadable or invalid");
    }
  }
  if (
    values.PUSH_APNS_KEY_FILE ||
    values.PUSH_APNS_KEY_ID ||
    values.PUSH_APNS_TEAM_ID ||
    values.PUSH_APNS_TOPIC
  ) {
    if (
      !values.PUSH_APNS_KEY_FILE ||
      !values.PUSH_APNS_KEY_ID ||
      !values.PUSH_APNS_TEAM_ID ||
      !values.PUSH_APNS_TOPIC
    )
      throw new ConfigError("All PUSH_APNS_* credentials and the application topic are required");
    try {
      result.apns = {
        privateKey: readSecret(values.PUSH_APNS_KEY_FILE).trim(),
        keyId: values.PUSH_APNS_KEY_ID,
        teamId: values.PUSH_APNS_TEAM_ID,
        topic: values.PUSH_APNS_TOPIC,
        sandbox: values.PUSH_APNS_ENVIRONMENT === "sandbox",
      };
    } catch {
      throw new ConfigError("PUSH_APNS_KEY_FILE is unreadable");
    }
  }
  return result.fcm || result.apns ? result : undefined;
}

/** Stockage S3 : tout ou rien ; les clés d'accès ne sont jamais passées en clair (fichiers hors dépôt). */
function loadMediaConfig(
  values: z.output<typeof apiSchema>,
  readSecret: (path: string) => string,
): S3StorageConfig | undefined {
  const endpoint = values.MEDIA_S3_ENDPOINT;
  if (endpoint === undefined) {
    return undefined;
  }
  const { MEDIA_S3_BUCKET: bucket, MEDIA_S3_ACCESS_KEY_FILE, MEDIA_S3_SECRET_KEY_FILE } = values;
  if (
    bucket === undefined ||
    MEDIA_S3_ACCESS_KEY_FILE === undefined ||
    MEDIA_S3_SECRET_KEY_FILE === undefined
  ) {
    throw new ConfigError(
      "MEDIA_S3_BUCKET, MEDIA_S3_ACCESS_KEY_FILE and MEDIA_S3_SECRET_KEY_FILE are required with MEDIA_S3_ENDPOINT (see .env.example)",
    );
  }
  const secret = (name: string, path: string) => {
    let value: string;
    try {
      value = readSecret(path).trim();
    } catch {
      throw new ConfigError(`${name} is not readable (see .env.example)`);
    }
    if (value === "") {
      throw new ConfigError(`${name} is empty (see .env.example)`);
    }
    return value;
  };
  return {
    endpoint,
    region: values.MEDIA_S3_REGION,
    bucket,
    accessKeyId: secret("MEDIA_S3_ACCESS_KEY_FILE", MEDIA_S3_ACCESS_KEY_FILE),
    secretAccessKey: secret("MEDIA_S3_SECRET_KEY_FILE", MEDIA_S3_SECRET_KEY_FILE),
  };
}
