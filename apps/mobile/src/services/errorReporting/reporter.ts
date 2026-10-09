import type { ApiError } from "../api/types.ts";
import { redact, redactText } from "./redaction.ts";

/** Signalement prêt à transmettre : déjà masqué (mêmes champs que l'API). */
export interface ErrorReport {
  name: string;
  message: string;
  stack: string | undefined;
  context: Record<string, unknown>;
  occurredAt: string;
}

/**
 * Destination des signalements. Aucun service externe n'est retenu ni configuré (BLOQUÉ : choix et compte à
 * fournir par Choof CV) : par défaut, la console de l'appareil ; un fournisseur s'ajoutera ici.
 */
export type ErrorSink = (report: ErrorReport) => void;

/** Échec d'un appel à l'API, tel que le client le constate (sans corps, en-têtes ni jeton). */
export interface ApiFailure {
  method: string;
  path: string;
  error: ApiError;
  requestId: string;
  durationMs: number;
}

/** Échecs signalés : panne (réseau, délai, réponse illisible, configuration) ou erreur 5xx ; jamais un 4xx attendu. */
export function isReportableFailure(error: ApiError): boolean {
  return error.kind !== "http" || error.status >= 500;
}

export interface ErrorReporter {
  /** Erreur inattendue de l'application (rendu, gestionnaire, promesse). */
  captureException(error: unknown, context?: Record<string, unknown>): void;
  /** Appel à l'API en échec ; ignoré pour les erreurs attendues (4xx). */
  captureApiFailure(failure: ApiFailure): void;
}

export function createErrorReporter(
  sink: ErrorSink,
  now: () => Date = () => new Date(),
): ErrorReporter {
  const send = (report: Omit<ErrorReport, "occurredAt">) => {
    try {
      sink({ ...report, occurredAt: now().toISOString() });
    } catch {
      // Signalement impossible : ne jamais faire échouer l'application pour autant.
    }
  };
  return {
    captureException(error, context = {}) {
      send({
        name: redactText(error instanceof Error ? error.name : typeof error),
        message: redactText(error instanceof Error ? error.message : String(error)),
        stack:
          error instanceof Error && error.stack !== undefined ? redactText(error.stack) : undefined,
        context: redact({ source: "app", ...context }) as Record<string, unknown>,
      });
    },
    captureApiFailure({ method, path, error, requestId, durationMs }) {
      if (!isReportableFailure(error)) return;
      const cut = path.search(/[?#]/);
      send({
        name: "ApiFailure",
        message: redactText(
          error.kind === "network"
            ? error.message
            : error.kind === "http"
              ? `HTTP ${String(error.status)}`
              : error.kind,
        ),
        stack: undefined,
        context: redact({
          source: "api",
          method,
          path: cut === -1 ? path : path.slice(0, cut),
          kind: error.kind,
          status: error.kind === "http" || error.kind === "parse" ? error.status : undefined,
          errorCode: error.kind === "http" ? error.problem?.code : undefined,
          requestId,
          durationMs,
        }) as Record<string, unknown>,
      });
    },
  };
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
interface ErrorUtilsLike {
  getGlobalHandler(): GlobalHandler | undefined;
  setGlobalHandler(handler: GlobalHandler): void;
}

/**
 * Erreurs JavaScript non interceptées (React Native `ErrorUtils`) : signalées, puis transmises au gestionnaire
 * d'origine (écran d'erreur en développement, arrêt en production), dont le comportement est inchangé.
 */
export function installGlobalErrorHandler(
  reporter: ErrorReporter,
  errorUtils: ErrorUtilsLike | undefined = (globalThis as { ErrorUtils?: ErrorUtilsLike })
    .ErrorUtils,
): boolean {
  if (errorUtils === undefined) return false;
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    reporter.captureException(error, { kind: "global", fatal: isFatal === true });
    previous?.(error, isFatal);
  });
  return true;
}

/** Destination par défaut : une ligne JSON masquée dans la console de l'appareil. */
export const consoleSink: ErrorSink = (report) => {
  console.error(`[choofcv:error] ${JSON.stringify(report)}`);
};

/**
 * Destination de l'API (`POST /v1/telemetry/errors`, CDC §14 « Technique : erreurs, crashs ») : signalement déjà
 * masqué, contexte réduit aux valeurs simples, pile tronquée. Échec d'envoi ignoré, jamais re-signalé.
 */
export function apiSink(
  endpoint: string | null,
  headers: Record<string, string>,
  send: typeof fetch = fetch,
): ErrorSink {
  return (report) => {
    if (endpoint === null) return;
    const context: Record<string, string | number | boolean | null> = {};
    for (const [key, value] of Object.entries(report.context).slice(0, 19)) {
      if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
        context[key.slice(0, 64)] =
          typeof value === "string" ? value.slice(0, 500) : (value as number | boolean | null);
      }
    }
    if (report.stack !== undefined) context["stack"] = report.stack.slice(0, 500);
    void send(endpoint, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        name: report.name.slice(0, 200) || "Error",
        message: report.message.slice(0, 2000),
        context,
      }),
    }).catch(() => undefined);
  };
}

/** Plusieurs destinations : chacune protégée des échecs des autres. */
export function combineSinks(...sinks: ErrorSink[]): ErrorSink {
  return (report) => {
    for (const sink of sinks) {
      try {
        sink(report);
      } catch {
        // Une destination en échec ne gêne pas les autres.
      }
    }
  };
}
