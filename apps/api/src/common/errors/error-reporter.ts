import { Logger } from "@nestjs/common";
import { redact, redactText } from "./redaction.js";

/**
 * Contexte sûr d'une erreur : uniquement des champs techniques (jamais corps, en-têtes, paramètres de requête ni
 * données saisies). Toute valeur passe quand même par le masquage avant d'être transmise.
 */
export interface ErrorContext {
  /** Origine : `http`, `process`, `worker:video`, `worker:push`, … */
  source: string;
  method?: string;
  /** Chemin sans chaîne de requête. */
  path?: string;
  status?: number;
  errorCode?: string;
  requestId?: string;
  [extra: string]: unknown;
}

/** Signalement prêt à transmettre : déjà masqué. */
export interface ErrorReport {
  name: string;
  message: string;
  stack: string | undefined;
  context: Record<string, unknown>;
  occurredAt: string;
}

/**
 * Point unique de signalement des erreurs inattendues (CDC §12.3, §16), indépendant de tout fournisseur.
 * Aucun service externe n'est retenu ni configuré (BLOQUÉ : choix et compte à fournir par Choof CV) : un
 * fournisseur s'ajoutera en implémentant cette interface, sans toucher aux appelants.
 */
export interface ErrorReporter {
  report(report: ErrorReport): void;
}

/** Signalement masqué d'une exception quelconque. */
export function buildReport(
  error: unknown,
  context: ErrorContext,
  now: () => Date = () => new Date(),
): ErrorReport {
  const name = error instanceof Error ? error.name : typeof error;
  const message = error instanceof Error ? error.message : String(error);
  return {
    name: redactText(name),
    message: redactText(message),
    stack:
      error instanceof Error && error.stack !== undefined ? redactText(error.stack) : undefined,
    context: redact(context) as Record<string, unknown>,
    occurredAt: now().toISOString(),
  };
}

/** Fournisseur par défaut : une entrée de journal JSON (pino) par erreur, déjà masquée. */
export class LogErrorReporter implements ErrorReporter {
  private readonly logger = new Logger("ErrorReporter");

  report(report: ErrorReport): void {
    this.logger.error({ error: report }, `unhandled ${report.name}`);
  }
}

let current: ErrorReporter = new LogErrorReporter();

/** Remplace le fournisseur (tests, futur fournisseur réel). Renvoie le précédent. */
export function setErrorReporter(reporter: ErrorReporter): ErrorReporter {
  const previous = current;
  current = reporter;
  return previous;
}

const listeners = new Set<(report: ErrorReport) => void>();

/**
 * Destination supplémentaire des signalements (déjà masqués), en plus du fournisseur : par exemple le
 * comptage des erreurs techniques en base (§14). Renvoie la fonction qui la retire.
 */
export function onErrorReport(listener: (report: ErrorReport) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Signale une erreur inattendue ; ne lève jamais (un signalement en échec ne doit rien casser). */
export function reportError(error: unknown, context: ErrorContext): void {
  let report: ErrorReport;
  try {
    report = buildReport(error, context);
    current.report(report);
  } catch {
    // Signalement impossible : l'erreur d'origine reste traitée par l'appelant.
    return;
  }
  for (const listener of listeners) {
    try {
      listener(report);
    } catch {
      // Une destination en échec ne gêne ni les autres ni l'appelant.
    }
  }
}

/**
 * Erreurs hors requête (promesse rejetée sans traitement, exception non interceptée) : signalées, puis arrêt
 * du processus comme le ferait Node, pour que l'orchestrateur le redémarre.
 */
export function installProcessErrorReporting(service: string): void {
  const fatal = (error: unknown, kind: string) => {
    reportError(error, { source: "process", service, kind });
    process.exit(1);
  };
  process.on("unhandledRejection", (reason) => fatal(reason, "unhandledRejection"));
  process.on("uncaughtException", (error) => fatal(error, "uncaughtException"));
}
