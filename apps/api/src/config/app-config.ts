import { readFileSync } from "node:fs";
import { checkServerIdentity, type PeerCertificate } from "node:tls";
import { z } from "zod";
import type { ApnsConfig, FcmConfig, NativePushConfig } from "../notifications/native-push.js";
import type { LiveKitConfig } from "../speed-meetings/live-provider.js";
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
  /** Relais HTTP (reverse proxy) devant l'API : nombre de sauts à croire pour l'adresse du client (0 : aucun). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  VIDEO_FFMPEG_PATH: z.string().min(1).optional(),
  DATABASE_HOST: z.string().min(1).default("127.0.0.1"),
  DATABASE_PORT: z.coerce.number().int().min(1).max(65_535).default(5432),
  DATABASE_NAME: z.string().min(1).default("choofcv_dev"),
  DATABASE_USER: z.string().min(1).default("choofcv_dev"),
  // Le mot de passe n'est jamais passé en clair : seul le chemin d'un fichier hors dépôt est accepté.
  DATABASE_PASSWORD_FILE: z.string().min(1),
  DATABASE_SSL_MODE: z.enum(["disable", "verify-full"]).default("disable"),
  DATABASE_SSL_CA_FILE: z.string().min(1).optional(),
  // Stockage des fichiers privés (Lot 3.D : photo, CV PDF), compatible S3. Facultatif : sans
  // MEDIA_S3_ENDPOINT, l'API démarre et les routes de fichiers répondent 503. Clés lues depuis des fichiers.
  MEDIA_S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  MEDIA_S3_REGION: z.string().min(1).default("us-east-1"),
  MEDIA_S3_BUCKET: z.string().min(1).optional(),
  MEDIA_S3_ACCESS_KEY_FILE: z.string().min(1).optional(),
  MEDIA_S3_SECRET_KEY_FILE: z.string().min(1).optional(),
  // Envoi des codes par e-mail (SMTP, D-058 ; fournisseur : O-006). Facultatif : sans SMTP_HOST, pilote journal
  // en développement et envoi indisponible (503) en production. Mot de passe lu depuis un fichier.
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65_535).optional(),
  SMTP_TLS: z.enum(["starttls", "implicit", "none"]).default("starttls"),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD_FILE: z.string().min(1).optional(),
  SMTP_FROM: z.string().min(1).optional(),
  // Envoi des codes par SMS (Twilio, D-060 ; O-005). Facultatif : sans TWILIO_ACCOUNT_SID, pilote journal en
  // développement et inscription par téléphone indisponible (503) en production. Jeton lu depuis un fichier.
  TWILIO_ACCOUNT_SID: z
    .string()
    .regex(/^AC[0-9a-f]{32}$/)
    .optional(),
  TWILIO_AUTH_TOKEN_FILE: z.string().min(1).optional(),
  // Expéditeur : numéro Twilio au format E.164, ou service de messagerie (MG…), l'un ou l'autre.
  TWILIO_FROM: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$|^[A-Za-z0-9 ]{1,11}$/)
    .optional(),
  TWILIO_MESSAGING_SERVICE_SID: z
    .string()
    .regex(/^MG[0-9a-f]{32}$/)
    .optional(),
  // Notifications push réelles (D-015, §9.2). Facultatif : sans ces variables, pilote journal en développement
  // et aucun envoi en production. APNs (iOS) : clé .p8 d'Apple lue depuis un fichier ; FCM (Android) : fichier
  // JSON du compte de service Firebase. Comptes au nom de Choof CV (§12.3).
  APNS_KEY_ID: z
    .string()
    .regex(/^[A-Z0-9]{10}$/)
    .optional(),
  APNS_TEAM_ID: z
    .string()
    .regex(/^[A-Z0-9]{10}$/)
    .optional(),
  APNS_KEY_FILE: z.string().min(1).optional(),
  APNS_BUNDLE_ID: z
    .string()
    .regex(/^[A-Za-z0-9.-]{1,155}$/)
    .optional(),
  APNS_ENVIRONMENT: z.enum(["production", "sandbox"]).optional(),
  FCM_SERVICE_ACCOUNT_FILE: z.string().min(1).optional(),
  // Vidéo en direct (D-064, LiveKit ; CDC §9.3, §9.4). Facultatif : sans ces variables, l'entretien à distance passe
  // par le lien de visio de l'entreprise. Clé secrète lue depuis un fichier.
  LIVEKIT_URL: z
    .string()
    .regex(/^wss:\/\/[A-Za-z0-9.-]+(:\d+)?(\/.*)?$/)
    .optional(),
  LIVEKIT_API_KEY: z
    .string()
    .regex(/^[A-Za-z0-9]{3,64}$/)
    .optional(),
  LIVEKIT_API_SECRET_FILE: z.string().min(1).optional(),
});

export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  /** TLS vérifié, ou false explicite pour le développement local. */
  ssl?:
    | false
    | {
        rejectUnauthorized: true;
        ca: string;
        minVersion: "TLSv1.2";
        checkServerIdentity?: (hostname: string, cert: PeerCertificate) => Error | undefined;
      };
  /** Même autorité de confiance pour les outils pg_dump/pg_restore. */
  sslRootCertFile?: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  /** `starttls` : chiffrement obligatoire après connexion (587) ; `implicit` : TLS dès la connexion (465). */
  tls: "starttls" | "implicit" | "none";
  auth?: { user: string; pass: string };
  /** Expéditeur, par ex. `Choof CV <no-reply@exemple.ma>`. */
  from: string;
}

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  /** Numéro Twilio (E.164) ou identifiant d'expéditeur alphanumérique ; sinon `messagingServiceSid`. */
  from?: string;
  messagingServiceSid?: string;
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
  /** Envoi des e-mails ; absent : pilote journal (développement) ou envoi indisponible (production). */
  smtp?: SmtpConfig;
  /** Envoi des SMS ; absent : pilote journal (développement) ou envoi indisponible (production). */
  twilio?: TwilioConfig;
  /** Notifications push réelles (APNs, FCM) ; absent : pilote journal (développement), aucun envoi (production). */
  push?: NativePushConfig;
  /** Vidéo en direct (LiveKit) ; absent : lien de visio de l'entreprise. */
  live?: LiveKitConfig;
  /** False on HTTP replicas when a dedicated worker owns background processing. */
  backgroundJobsEnabled?: boolean;
  /**
   * Sauts de relais HTTP crus pour l'adresse du client (`X-Forwarded-For`) ; 0 : adresse de la connexion. Sert aux
   * limites par adresse (fil public, erreurs de l'application) ; à régler derrière un reverse proxy.
   */
  trustProxyHops?: number;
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
  const databaseTls = loadDatabaseTls(values, readSecret);
  const media = loadMediaConfig(values, readSecret);
  const smtp = loadSmtpConfig(values, readSecret);
  const twilio = loadTwilioConfig(values, readSecret);
  const push = loadPushConfig(values, readSecret);
  const live = loadLiveConfig(values, readSecret);
  return {
    nodeEnv: values.NODE_ENV,
    logLevel: values.LOG_LEVEL,
    host: values.HOST,
    ...(values.VIDEO_FFMPEG_PATH === undefined
      ? {}
      : { videoFfmpegPath: values.VIDEO_FFMPEG_PATH }),
    port: values.PORT,
    ...(values.TRUST_PROXY_HOPS === 0 ? {} : { trustProxyHops: values.TRUST_PROXY_HOPS }),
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
      ...databaseTls,
    },
    ...(media === undefined ? {} : { media }),
    ...(smtp === undefined ? {} : { smtp }),
    ...(twilio === undefined ? {} : { twilio }),
    ...(push === undefined ? {} : { push }),
    ...(live === undefined ? {} : { live }),
  };
}

/** LiveKit : les trois variables ensemble. */
function loadLiveConfig(
  values: z.output<typeof apiSchema>,
  readSecret: (path: string) => string,
): LiveKitConfig | undefined {
  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: apiKey, LIVEKIT_API_SECRET_FILE: secretFile } = values;
  if (url === undefined && apiKey === undefined && secretFile === undefined) return undefined;
  if (url === undefined || apiKey === undefined || secretFile === undefined) {
    throw new ConfigError(
      "LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET_FILE go together (see .env.example)",
    );
  }
  const apiSecret = readSecretFile(readSecret, "LIVEKIT_API_SECRET_FILE", secretFile);
  if (apiSecret.length < 32) {
    throw new ConfigError("LIVEKIT_API_SECRET_FILE is too short (see .env.example)");
  }
  return { url, apiKey, apiSecret };
}

/** APNs et FCM : chacun tout ou rien ; l'un sans l'autre est possible (une seule plateforme). */
function loadPushConfig(
  values: z.output<typeof apiSchema>,
  readSecret: (path: string) => string,
): NativePushConfig | undefined {
  const apnsValues = [
    values.APNS_KEY_ID,
    values.APNS_TEAM_ID,
    values.APNS_KEY_FILE,
    values.APNS_BUNDLE_ID,
    values.APNS_ENVIRONMENT,
  ];
  let apns: ApnsConfig | undefined;
  if (apnsValues.some((value) => value !== undefined)) {
    if (
      values.APNS_KEY_ID === undefined ||
      values.APNS_TEAM_ID === undefined ||
      values.APNS_KEY_FILE === undefined ||
      values.APNS_BUNDLE_ID === undefined ||
      values.APNS_ENVIRONMENT === undefined
    ) {
      throw new ConfigError(
        "APNS_KEY_ID, APNS_TEAM_ID, APNS_KEY_FILE, APNS_BUNDLE_ID and APNS_ENVIRONMENT go together (see .env.example)",
      );
    }
    const privateKey = readSecretFile(readSecret, "APNS_KEY_FILE", values.APNS_KEY_FILE);
    if (!privateKey.includes("PRIVATE KEY")) {
      throw new ConfigError("APNS_KEY_FILE is not a .p8 private key (see .env.example)");
    }
    apns = {
      keyId: values.APNS_KEY_ID,
      teamId: values.APNS_TEAM_ID,
      privateKey,
      bundleId: values.APNS_BUNDLE_ID,
      environment: values.APNS_ENVIRONMENT,
    };
  }
  let fcm: FcmConfig | undefined;
  if (values.FCM_SERVICE_ACCOUNT_FILE !== undefined) {
    const raw = readSecretFile(
      readSecret,
      "FCM_SERVICE_ACCOUNT_FILE",
      values.FCM_SERVICE_ACCOUNT_FILE,
    );
    let account: Record<string, unknown>;
    try {
      account = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new ConfigError("FCM_SERVICE_ACCOUNT_FILE is not valid JSON (see .env.example)");
    }
    const { project_id: projectId, client_email: clientEmail, private_key: privateKey } = account;
    const tokenUri = account["token_uri"] ?? "https://oauth2.googleapis.com/token";
    if (
      typeof projectId !== "string" ||
      typeof clientEmail !== "string" ||
      typeof privateKey !== "string" ||
      typeof tokenUri !== "string" ||
      !tokenUri.startsWith("https://")
    ) {
      throw new ConfigError(
        "FCM_SERVICE_ACCOUNT_FILE must contain project_id, client_email and private_key (see .env.example)",
      );
    }
    fcm = { projectId, clientEmail, privateKey, tokenUri };
  }
  if (apns === undefined && fcm === undefined) return undefined;
  return { ...(apns === undefined ? {} : { apns }), ...(fcm === undefined ? {} : { fcm }) };
}

/** Secret lu depuis un fichier hors dépôt : jamais passé en clair dans l'environnement. */
function readSecretFile(readSecret: (path: string) => string, name: string, path: string): string {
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
}

/** Twilio : tout ou rien ; un expéditeur (numéro ou service de messagerie) exactement. */
function loadTwilioConfig(
  values: z.output<typeof apiSchema>,
  readSecret: (path: string) => string,
): TwilioConfig | undefined {
  const accountSid = values.TWILIO_ACCOUNT_SID;
  if (accountSid === undefined) {
    return undefined;
  }
  if (values.TWILIO_AUTH_TOKEN_FILE === undefined) {
    throw new ConfigError(
      "TWILIO_AUTH_TOKEN_FILE is required with TWILIO_ACCOUNT_SID (see .env.example)",
    );
  }
  if ((values.TWILIO_FROM === undefined) === (values.TWILIO_MESSAGING_SERVICE_SID === undefined)) {
    throw new ConfigError(
      "exactly one of TWILIO_FROM or TWILIO_MESSAGING_SERVICE_SID is required (see .env.example)",
    );
  }
  return {
    accountSid,
    authToken: readSecretFile(readSecret, "TWILIO_AUTH_TOKEN_FILE", values.TWILIO_AUTH_TOKEN_FILE),
    ...(values.TWILIO_FROM === undefined ? {} : { from: values.TWILIO_FROM }),
    ...(values.TWILIO_MESSAGING_SERVICE_SID === undefined
      ? {}
      : { messagingServiceSid: values.TWILIO_MESSAGING_SERVICE_SID }),
  };
}

/** SMTP : tout ou rien ; en production, jamais sans chiffrement. */
function loadSmtpConfig(
  values: z.output<typeof apiSchema>,
  readSecret: (path: string) => string,
): SmtpConfig | undefined {
  const host = values.SMTP_HOST;
  if (host === undefined) {
    return undefined;
  }
  if (values.SMTP_FROM === undefined) {
    throw new ConfigError("SMTP_FROM is required with SMTP_HOST (see .env.example)");
  }
  if ((values.SMTP_USER === undefined) !== (values.SMTP_PASSWORD_FILE === undefined)) {
    throw new ConfigError("SMTP_USER and SMTP_PASSWORD_FILE go together (see .env.example)");
  }
  if (values.NODE_ENV === "production" && values.SMTP_TLS === "none") {
    throw new ConfigError("SMTP_TLS=none is refused in production (see .env.example)");
  }
  return {
    host,
    port: values.SMTP_PORT ?? (values.SMTP_TLS === "implicit" ? 465 : 587),
    tls: values.SMTP_TLS,
    from: values.SMTP_FROM,
    ...(values.SMTP_USER === undefined || values.SMTP_PASSWORD_FILE === undefined
      ? {}
      : {
          auth: {
            user: values.SMTP_USER,
            pass: readSecretFile(readSecret, "SMTP_PASSWORD_FILE", values.SMTP_PASSWORD_FILE),
          },
        }),
  };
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
  const secret = (name: string, path: string) => readSecretFile(readSecret, name, path);
  return {
    endpoint,
    region: values.MEDIA_S3_REGION,
    bucket,
    accessKeyId: secret("MEDIA_S3_ACCESS_KEY_FILE", MEDIA_S3_ACCESS_KEY_FILE),
    secretAccessKey: secret("MEDIA_S3_SECRET_KEY_FILE", MEDIA_S3_SECRET_KEY_FILE),
  };
}

/** Aucun mode TLS sans vérification ni repli en clair. */
function loadDatabaseTls(
  values: z.output<typeof apiSchema>,
  readSecret: (path: string) => string,
): Pick<DatabaseConfig, "ssl" | "sslRootCertFile"> {
  const file = values.DATABASE_SSL_CA_FILE;
  if (values.DATABASE_SSL_MODE === "disable") {
    if (file !== undefined)
      throw new ConfigError(
        "DATABASE_SSL_CA_FILE requires DATABASE_SSL_MODE=verify-full (see .env.example)",
      );
    return { ssl: false };
  }
  if (file === undefined)
    throw new ConfigError(
      "DATABASE_SSL_CA_FILE is required with DATABASE_SSL_MODE=verify-full (see .env.example)",
    );
  const ca = readSecretFile(readSecret, "DATABASE_SSL_CA_FILE", file);
  return {
    ssl: {
      rejectUnauthorized: true,
      ca,
      minVersion: "TLSv1.2",
      checkServerIdentity: (_hostname, cert) => checkServerIdentity(values.DATABASE_HOST, cert),
    },
    sslRootCertFile: file,
  };
}
