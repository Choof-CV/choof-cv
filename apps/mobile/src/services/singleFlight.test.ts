import assert from "node:assert/strict";
import { it } from "node:test";
import { createSingleFlight } from "./singleFlight.ts";

it("two taps while the same submission is pending send only one request", async () => {
  const gate = createSingleFlight();
  let requests = 0;
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const submit = () =>
    gate.run(async () => {
      requests += 1;
      await pending;
      return "persisted";
    });
  const first = submit();
  assert.equal(await submit(), undefined);
  assert.equal(requests, 1);
  finish();
  assert.equal(await first, "persisted");
  assert.equal(await submit(), "persisted");
  assert.equal(requests, 2);
});

it("a rejected request releases the action for a retry", async () => {
  const gate = createSingleFlight();
  await assert.rejects(
    gate.run(async () => {
      throw new Error("offline");
    }),
    /offline/,
  );
  assert.equal(await gate.run(async () => "retry persisted"), "retry persisted");
});
