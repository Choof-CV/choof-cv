import type { ApiResult } from "./types.ts";

// Contrôle de forme des réponses 2xx : une réponse inattendue (version d'API différente, relais, page
// d'erreur) devient une erreur `parse` affichée comme « erreur inattendue », jamais des données douteuses.

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
export const isText = (value: unknown): value is string => typeof value === "string";
export const isNullableText = (value: unknown): value is string | null =>
  value === null || isText(value);
export const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
export const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  (values as readonly unknown[]).includes(value);
export const isListOf = <T>(value: unknown, guard: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) && value.every(guard);

/** Réponse réussie mais de forme inattendue → erreur `parse`. */
export function expectShape<T>(
  result: ApiResult<unknown>,
  guard: (value: unknown) => value is T,
): ApiResult<T> {
  if (!result.ok || guard(result.data)) return result as ApiResult<T>;
  return {
    ok: false,
    error: { kind: "parse", status: result.status },
    requestId: result.requestId,
    durationMs: result.durationMs,
  };
}

/** Page d'une liste paginée par curseur : éléments valides et curseur suivant (`null` en fin de liste). */
export function isPageOf<T>(
  value: unknown,
  guard: (item: unknown) => item is T,
): value is { items: T[]; nextCursor: string | null } {
  return (
    isRecord(value) &&
    isListOf(value["items"], guard) &&
    (value["nextCursor"] === null || (isText(value["nextCursor"]) && value["nextCursor"] !== ""))
  );
}
