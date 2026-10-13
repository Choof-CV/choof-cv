import assert from "node:assert/strict";
import { it } from "node:test";
import { loadSupportedPush } from "./safePushLoader.ts";

it("Expo Go never initializes the native notifications module", async () => {
  let imports = 0;
  assert.equal(
    await loadSupportedPush(false, async () => {
      imports++;
      throw new Error("unsupported native module");
    }),
    null,
  );
  assert.equal(imports, 0);
});
it("development builds load the module and preserve initialization failures", async () => {
  const module = { notifications: true };
  assert.equal(await loadSupportedPush(true, async () => module), module);
  await assert.rejects(
    loadSupportedPush(true, async () => {
      throw new Error("native failure");
    }),
    /native failure/,
  );
});
