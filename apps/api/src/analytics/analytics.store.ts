import { createHmac } from "node:crypto";
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type pg from "pg";
import { type ErrorReport, onErrorReport } from "../common/errors/error-reporter.js";
import { redact, redactText } from "../common/errors/redaction.js";
import { DATABASE_POOL } from "../database/database.module.js";

/** Application qui appelle l'API (en-têtes envoyés par l'application mobile) ; absente pour les autres clients. */
export interface ClientInfo {
  platform: "ios" | "android" | null;
  version: string | null;
}

export const CLIENT_PLATFORM_HEADER = "x-choofcv-platform";
export const CLIENT_VERSION_HEADER = "x-choofcv-app-version";
const VERSION_PATTERN = /^[0-9A-Za-z.+-]{1,32}$/;

/** En-têtes de l'application, contrôlés : toute valeur inattendue est ignorée (jamais écrite telle quelle). */
export function clientInfo(headers: Record<string, string | string[] | undefined>): ClientInfo {
  const one = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;
  const platform = one(headers[CLIENT_PLATFORM_HEADER]);
  const version = one(headers[CLIENT_VERSION_HEADER]);
  return {
    platform: platform === "ios" || platform === "android" ? platform : null,
    version: version !== undefined && VERSION_PATTERN.test(version) ? version : null,
  };
}

export interface ProductEvent {
  action: string;
  version: number;
  outcome: "success" | "failure";
  operation: string;
  userId: string | undefined;
  client: ClientInfo;
}

/**
 * Événements analytiques et erreurs techniques (CDC §12.1, §13, §14), dans la base de l'API. L'auteur d'un
 * événement est un pseudonyme : HMAC-SHA256 de l'identifiant du compte avec une clé propre à la base, jamais
 * l'identifiant lui-même. Écritures sans attente ni effet sur le résultat de la requête.
 */
@Injectable()
export class AnalyticsStore implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(AnalyticsStore.name);
  private key: Promise<string> | undefined;
  private stopListening: (() => void) | undefined;
  private readonly pending = new Set<Promise<void>>();

  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  onModuleInit(): void {
    this.stopListening = onErrorReport((report) => {
      this.track(this.storeError("api", report, { platform: null, version: null }));
    });
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopListening?.();
    await Promise.allSettled(this.pending);
  }

  /** Pseudonyme stable d'un compte (64 caractères hexadécimaux). */
  async pseudonym(userId: string): Promise<string> {
    this.key ??= this.pool
      .query<{ pseudonym_key: string }>("SELECT pseudonym_key FROM analytics_settings WHERE id")
      .then(({ rows }) => {
        const key = rows[0]?.pseudonym_key;
        if (key === undefined) throw new Error("clé de pseudonymisation absente");
        return key;
      });
    try {
      return createHmac("sha256", await this.key)
        .update(userId)
        .digest("hex");
    } catch (error) {
      this.key = undefined;
      throw error;
    }
  }

  /** Enregistre un événement sans attendre ; une base indisponible n'empêche jamais la requête. */
  record(event: ProductEvent): void {
    this.track(this.insertEvent(event));
  }

  /** Erreur signalée par l'application mobile (déjà masquée sur l'appareil, masquée à nouveau ici). */
  recordClientError(
    report: { name: string; message: string; context: Record<string, unknown> },
    client: ClientInfo,
  ): void {
    this.track(this.storeError("mobile", report, client));
  }

  /** Attend les écritures en cours (tests). */
  async flush(): Promise<void> {
    await Promise.allSettled(this.pending);
  }

  private async insertEvent(event: ProductEvent): Promise<void> {
    const actor = event.userId === undefined ? null : await this.pseudonym(event.userId);
    await this.pool.query(
      `INSERT INTO analytics_events (action, version, actor_hash, outcome, operation, app_platform, app_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        event.action,
        event.version,
        actor,
        event.outcome,
        event.operation,
        event.client.platform,
        event.client.version,
      ],
    );
  }

  private async storeError(
    source: "api" | "mobile",
    report: Pick<ErrorReport, "name" | "message" | "context">,
    client: ClientInfo,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO technical_errors (source, name, message, context, app_platform, app_version)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        source,
        redactText(report.name).slice(0, 200) || "Error",
        redactText(report.message),
        JSON.stringify(redact(report.context) ?? {}),
        client.platform,
        client.version,
      ],
    );
  }

  private track(work: Promise<void>): void {
    const run = work
      .catch((error: unknown) => {
        // Jamais via reportError : une base indisponible ne doit pas produire une boucle de signalements.
        this.logger.warn(
          `mesure non enregistrée (${error instanceof Error ? redactText(error.message) : "erreur"})`,
        );
      })
      .finally(() => this.pending.delete(run));
    this.pending.add(run);
  }
}
