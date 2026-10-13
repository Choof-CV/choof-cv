import { errorReporter } from "../errorReporting/index.ts";
import { APP_HEADERS } from "./appInfo.ts";
import { createApiClient } from "./client.ts";

export { checkHealth, type HealthCheck } from "./health.ts";
export type { ApiError, ApiResult, ProblemDetails } from "./types.ts";

/**
 * Client de l'application. `EXPO_PUBLIC_API_URL` est remplacée à la compilation par Expo
 * (fichier `apps/mobile/.env` ou variable d'environnement au lancement de `expo start`).
 */
export const apiClient = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_URL,
  requireRemoteHost: true,
  headers: APP_HEADERS,
  onFailure: (failure) => errorReporter.captureApiFailure(failure),
});
