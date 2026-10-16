import { consoleSink, createErrorReporter } from "./reporter.ts";

export * from "./reporter.ts";
export { redact, redactText, REDACTED } from "./redaction.ts";

/** Signalement des erreurs de l'application (fournisseur externe : BLOQUÉ, console de l'appareil en attendant). */
export const errorReporter = createErrorReporter(consoleSink);
