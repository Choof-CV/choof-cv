import assert from "node:assert/strict";
import { it } from "node:test";
import type { ApiResult } from "../api/types.ts";
import type { Page } from "../jobs/types.ts";
import { refreshRegistrationPages } from "./registrationPages.ts";
type Row = { id: string; attendance: string };
const row = (id: string, attendance = "CHECKED_IN"): Row => ({ id, attendance });
const ok = (items: Row[], nextCursor: string | null): ApiResult<Page<Row>> => ({
  ok: true,
  data: { items, nextCursor },
  status: 200,
  requestId: "test",
  durationMs: 1,
});
it("page 1 then page 2 then polling retains page 2 and updates attendance", async () => {
  const first = ok([row("a")], "page2");
  const second = ok([row("b")], "page3");
  assert(first.ok && second.ok);
  const loaded = [...first.data.items, ...second.data.items];
  const reads: (string | undefined)[] = [];
  const result = await refreshRegistrationPages(async (cursor) => {
    reads.push(cursor);
    return cursor === undefined ? ok([row("a", "DONE")], "page2") : ok([row("b")], "page3");
  }, loaded);
  assert(result.ok);
  assert.deepEqual(result.data.items, [row("a", "DONE"), row("b")]);
  assert.equal(result.data.nextCursor, "page3");
  assert.deepEqual(reads, [undefined, "page2"]);
});
it("status reorder beyond the previous window refreshes without duplicates", async () => {
  const result = await refreshRegistrationPages(
    async (cursor) =>
      cursor === undefined
        ? ok([row("b"), row("c")], "next")
        : ok([row("c"), row("a", "NO_SHOW")], null),
    [row("a"), row("b")],
  );
  assert(result.ok);
  assert.deepEqual(result.data.items, [row("b"), row("c"), row("a", "NO_SHOW")]);
});
it("failed later page does not return a partial successful snapshot", async () => {
  const result = await refreshRegistrationPages(
    async (cursor) =>
      cursor === undefined
        ? ok([row("a")], "next")
        : {
            ok: false,
            error: { kind: "network", message: "offline" },
            requestId: "test",
            durationMs: 1,
          },
    [row("a"), row("b")],
  );
  assert.equal(result.ok, false);
});

it("successive LIVE polls retain every loaded page and the next cursor", async () => {
  let loaded = [row("a"), row("b"), row("c")];
  for (const attendance of ["IN_INTERVIEW", "DONE"]) {
    const reads: (string | undefined)[] = [];
    const result = await refreshRegistrationPages(async (cursor) => {
      reads.push(cursor);
      if (cursor === undefined) return ok([row("a", attendance)], "page2");
      if (cursor === "page2") return ok([row("b")], "page3");
      return ok([row("c")], "page4");
    }, loaded);
    assert(result.ok);
    assert.deepEqual(result.data.items, [row("a", attendance), row("b"), row("c")]);
    assert.equal(result.data.nextCursor, "page4");
    assert.deepEqual(reads, [undefined, "page2", "page3"]);
    loaded = result.data.items;
  }
});

it("a repeated cursor fails instead of replacing loaded pages with an incomplete poll", async () => {
  const result = await refreshRegistrationPages(
    async () => ok([row("a")], "same"),
    [row("a"), row("b")],
  );
  assert.equal(result.ok, false);
});
