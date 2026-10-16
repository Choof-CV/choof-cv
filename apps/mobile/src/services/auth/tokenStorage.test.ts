import { createBrowserTokenStore } from "./browserTokenStore.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function fixture(os: string, recruiterWeb = false) {
  const calls: unknown[][] = [];
  const module = {
    exports: {} as {
      secureTokenStore: {
        load(): Promise<string | null>;
        save(token: string): Promise<void>;
        remove(): Promise<void>;
      };
    },
  };
  runInNewContext(
    ts.transpileModule(readFileSync(new URL("./tokenStorage.ts", import.meta.url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      module,
      exports: module.exports,
      require(name: string) {
        if (name === "../../web/portalMode.ts") return { RECRUITER_WEB: recruiterWeb };
        if (name === "./browserTokenStore.ts") return { createBrowserTokenStore };
        if (name === "react-native") return { Platform: { OS: os } };
        if (name === "expo-secure-store")
          return {
            async getItemAsync(key: string) {
              calls.push(["get", key]);
              return "native-token";
            },
            async setItemAsync(key: string, value: string) {
              calls.push(["set", key, value]);
            },
            async deleteItemAsync(key: string) {
              calls.push(["delete", key]);
            },
          };
        throw new Error("Unexpected dependency: " + name);
      },
    },
  );
  return { store: module.exports.secureTokenStore, calls };
}

test("Safari sessions stay in memory and are removed on sign out without native storage", async () => {
  const { store, calls } = fixture("web");
  assert.equal(await store.load(), null);
  await store.save("preview-token");
  assert.equal(await store.load(), "preview-token");
  await store.remove();
  assert.equal(await store.load(), null);
  assert.equal(calls.length, 0);
});

test("iPhone and Android sessions continue to use the system keychain", async () => {
  for (const os of ["ios", "android"]) {
    const { store, calls } = fixture(os);
    assert.equal(await store.load(), "native-token");
    await store.save("native-session");
    await store.remove();
    assert.deepEqual(calls, [
      ["get", "choofcv.session.token"],
      ["set", "choofcv.session.token", "native-session"],
      ["delete", "choofcv.session.token"],
    ]);
  }
});
