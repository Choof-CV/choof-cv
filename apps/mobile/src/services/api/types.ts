// Types du client API. Le contrat de référence est l'OpenAPI de apps/api (D-005) ; ces types seront
// remplacés par le client généré prévu au cadrage (packages/api-client) quand il existera.

/** Erreur HTTP au format RFC 9457 renvoyée par l'API (`application/problem+json`). */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  /** Code stable, indépendant de la langue (D-021) : c'est lui que l'app traduit, jamais `title`. */
  code: string;
  instance?: string;
  requestId?: string;
  errors?: { path: string; code: string }[];
  [extension: string]: unknown;
}

export type ApiError =
  | { kind: "config"; reason: string }
  | { kind: "timeout"; timeoutMs: number }
  | { kind: "network"; message: string }
  | { kind: "http"; status: number; problem?: ProblemDetails }
  | { kind: "parse"; status: number };

/** Résultat d'un appel : jamais d'exception pour une erreur attendue (réseau, HTTP, délai). */
export type ApiResult<T> =
  | { ok: true; data: T; status: number; requestId: string; durationMs: number }
  | { ok: false; error: ApiError; requestId: string; durationMs: number };

/** Réponse 200 de `GET /health` (apps/api/src/health/health.controller.ts). */
export interface HealthResponse {
  status: "ok";
  checks: { database: "up" };
}
