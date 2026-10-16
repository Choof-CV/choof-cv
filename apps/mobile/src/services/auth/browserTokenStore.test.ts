import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createBrowserTokenStore } from "./browserTokenStore.ts";
describe("recruiter web session", () => {
  it("restores in the same tab and removes persisted credentials on logout", async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    };
    const first = createBrowserTokenStore(() => storage);
    await first.save("private-session");
    const reload = createBrowserTokenStore(() => storage);
    assert.equal(await reload.load(), "private-session");
    await reload.remove();
    assert.equal(await createBrowserTokenStore(() => storage).load(), null);
    const differentTab = createBrowserTokenStore(() => ({
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    }));
    assert.equal(await differentTab.load(), null);
  });
  it("retains a usable in-memory session if browser storage is blocked", async () => {
    const store = createBrowserTokenStore(() => {
      throw new Error("blocked");
    });
    assert.equal(await store.load(), null);
    await store.save("session");
    assert.equal(await store.load(), "session");
    await store.remove();
    assert.equal(await store.load(), null);
  });
});
