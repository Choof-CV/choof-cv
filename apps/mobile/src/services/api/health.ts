import type { ApiClient } from "./client.ts";
import type { ApiError, HealthResponse } from "./types.ts";

export type HealthCheck =
  | { ok: true; database: "up" | "down"; requestId: string; durationMs: number }
  | { ok: false; error: ApiError; requestId: string; durationMs: number };

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { status, checks } = value as { status?: unknown; checks?: { database?: unknown } };
  return status === "ok" && checks?.database === "up";
}

/**
 * `GET /health` : seul appel réel du socle. L'API est joignable si elle répond 200 (base disponible)
 * ou 503 `SERVICE_UNAVAILABLE` avec `checks.database = "down"` (API joignable, base indisponible).
 */
export async function checkHealth(client: ApiClient): Promise<HealthCheck> {
  const result = await client.get<unknown>("/health");
  const { requestId, durationMs } = result;
  if (result.ok) {
    return isHealthResponse(result.data)
      ? { ok: true, database: "up", requestId, durationMs }
      : { ok: false, error: { kind: "parse", status: result.status }, requestId, durationMs };
  }
  const { error } = result;
  const checks = error.kind === "http" ? error.problem?.["checks"] : undefined;
  if (
    error.kind === "http" &&
    error.status === 503 &&
    error.problem?.code === "SERVICE_UNAVAILABLE" &&
    typeof checks === "object" &&
    checks !== null &&
    (checks as { database?: unknown }).database === "down"
  ) {
    return { ok: true, database: "down", requestId, durationMs };
  }
  return { ok: false, error, requestId, durationMs };
}
