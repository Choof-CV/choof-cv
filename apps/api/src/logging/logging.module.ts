import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { type DynamicModule, Module } from "@nestjs/common";
import { LoggerModule } from "nestjs-pino";
import { type DestinationStream, stdTimeFunctions } from "pino";
import type { Options } from "pino-http";
import { pathOnly } from "../common/http/path.js";
import type { WorkerConfig } from "../config/app-config.js";

export const REQUEST_ID_HEADER = "x-request-id";

// Identifiant fourni par l'appelant accepté seulement s'il est court et sûr (pas d'injection dans les logs).
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

/** Identifiant de corrélation : repris de `x-request-id` s'il est valide, sinon généré ; renvoyé au client. */
export function resolveRequestId(request: IncomingMessage, response: ServerResponse): string {
  const incoming = request.headers[REQUEST_ID_HEADER];
  const id =
    typeof incoming === "string" && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  response.setHeader(REQUEST_ID_HEADER, id);
  return id;
}

export interface LoggingOptions {
  service: string;
  config: WorkerConfig;
  /** Flux de sortie (tests) ; par défaut, la sortie standard. */
  destination?: DestinationStream;
}

/**
 * Logs JSON corrélés sans données personnelles (D-026, volet logs) : pour une requête, seuls
 * la méthode, le chemin sans chaîne de requête, le statut et l'identifiant de corrélation sont écrits
 * (ni en-têtes, ni adresse IP, ni corps).
 */
@Module({})
export class LoggingModule {
  static forRoot({ service, config, destination }: LoggingOptions): DynamicModule {
    const options: Options = {
      level: config.logLevel,
      base: { service },
      timestamp: stdTimeFunctions.isoTime,
      genReqId: resolveRequestId,
      // Chaque log d'une requête porte l'identifiant de corrélation sous `requestId`.
      quietReqLogger: true,
      customAttributeKeys: { reqId: "requestId" },
      serializers: {
        req: (request: { method?: string; url?: string }) => ({
          method: request.method,
          path: pathOnly(request.url),
        }),
        res: (response: { statusCode?: number }) => ({ statusCode: response.statusCode }),
      },
    };
    return {
      module: LoggingModule,
      imports: [LoggerModule.forRoot({ pinoHttp: destination ? [options, destination] : options })],
    };
  }
}
