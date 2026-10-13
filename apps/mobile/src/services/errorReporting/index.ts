import { APP_HEADERS } from "../api/appInfo.ts";
import { resolveBaseUrl } from "../api/config.ts";
import { apiSink, combineSinks, consoleSink, createErrorReporter } from "./reporter.ts";

export * from "./reporter.ts";
export { redact, redactText, REDACTED } from "./redaction.ts";

const api = resolveBaseUrl(process.env.EXPO_PUBLIC_API_URL);

/**
 * Signalement des erreurs de l'application : console de l'appareil et API de Choof CV (comptage §14). Aucun
 * fournisseur externe (O-019).
 */
export const errorReporter = createErrorReporter(
  combineSinks(
    consoleSink,
    apiSink(api.ok ? `${api.baseUrl}/v1/telemetry/errors` : null, APP_HEADERS),
  ),
);
