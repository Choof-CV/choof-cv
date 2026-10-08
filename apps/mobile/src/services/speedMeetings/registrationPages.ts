import type { ApiResult } from "../api/types.ts";
import type { Page } from "../jobs/types.ts";

/** Refresh from fresh cursors until all previously displayed registrations are found.
 * Status changes can move a registration beyond its former page. Stop as soon as
 * the loaded window is covered; never poll overlapping snapshots in the screen.
 */
export async function refreshRegistrationPages<T extends { id: string }>(
  read: (cursor?: string) => Promise<ApiResult<Page<T>>>,
  loaded: readonly T[],
): Promise<ApiResult<Page<T>>> {
  const remaining = new Set(loaded.map((item) => item.id));
  const items = new Map<string, T>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const result = await read(cursor);
    if (!result.ok) return result;
    for (const item of result.data.items) {
      items.set(item.id, item);
      remaining.delete(item.id);
    }
    const next = result.data.nextCursor;
    if (next === null || remaining.size === 0) {
      return { ...result, data: { items: [...items.values()], nextCursor: next } };
    }
    if (cursors.has(next)) {
      return {
        ok: false,
        error: { kind: "parse", status: result.status },
        requestId: result.requestId,
        durationMs: result.durationMs,
      };
    }
    cursors.add(next);
    cursor = next;
  }
}
