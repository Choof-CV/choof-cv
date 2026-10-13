import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { restoreLanguage, selectLanguage } from "./languageLifecycle.ts";
import { createLanguagePreferences } from "../services/languagePreferences.ts";
import type { Language } from "./languages.ts";

/** Model of the audited RN persistence contract, not an actual native runtime. */
function fixture(deviceRtl: boolean) {
  let stored: string | null = null;
  let allow = true;
  let force = false;
  const events: string[] = [];
  const preferences = createLanguagePreferences({
    getItem: async () => stored,
    setItem: async (_key, value) => {
      events.push("save:" + value);
      stored = value;
    },
  });
  const manager = {
    isRTL: deviceRtl,
    allowRTL(value: boolean) {
      events.push("allow:" + value);
      allow = value;
    },
    forceRTL(value: boolean) {
      events.push("force:" + value);
      force = value;
    },
  };
  const flow = {
    ...preferences,
    manager,
    changeLanguage: async (language: Language) => {
      events.push("text:" + language);
    },
  };
  return {
    flow,
    events,
    coldStart() {
      manager.isRTL = force || (allow && deviceRtl);
      return restoreLanguage(flow);
    },
  };
}

describe("language lifecycle and native restart contract", () => {
  for (const deviceRtl of [false, true]) {
    it(
      "persists FR/LTR and AR/RTL across both transitions on device RTL=" + deviceRtl,
      async () => {
        const app = fixture(deviceRtl);
        assert.deepEqual(await restoreLanguage(app.flow), {
          language: "fr",
          directionPending: deviceRtl,
        });
        assert.deepEqual(await app.coldStart(), { language: "fr", directionPending: false });
        assert.equal(app.flow.manager.isRTL, false);
        app.events.length = 0;
        assert.deepEqual(await selectLanguage("ar", app.flow), {
          language: "ar",
          directionPending: true,
        });
        assert.deepEqual(app.events, ["save:ar", "text:ar", "allow:true", "force:true"]);
        assert.equal(app.flow.manager.isRTL, false, "flags only affect the next native start");
        assert.deepEqual(await app.coldStart(), { language: "ar", directionPending: false });
        assert.equal(app.flow.manager.isRTL, true);
        assert.deepEqual(await app.coldStart(), { language: "ar", directionPending: false });
        app.events.length = 0;
        assert.deepEqual(await selectLanguage("fr", app.flow), {
          language: "fr",
          directionPending: true,
        });
        assert.deepEqual(app.events, ["save:fr", "text:fr", "allow:false", "force:false"]);
        assert.equal(app.flow.manager.isRTL, true);
        assert.deepEqual(await app.coldStart(), { language: "fr", directionPending: false });
        assert.equal(app.flow.manager.isRTL, false);
        assert.deepEqual(await app.coldStart(), { language: "fr", directionPending: false });
      },
    );
  }
  it("cancels AR before restart when FR still matches", async () => {
    const app = fixture(false);
    await restoreLanguage(app.flow);
    await selectLanguage("ar", app.flow);
    assert.deepEqual(await selectLanguage("fr", app.flow), {
      language: "fr",
      directionPending: false,
    });
    assert.deepEqual(await app.coldStart(), { language: "fr", directionPending: false });
    assert.equal(app.flow.manager.isRTL, false);
  });
  it("reports a startup mismatch without automatically reloading in a loop", async () => {
    const app = fixture(false);
    await selectLanguage("ar", app.flow);
    assert.deepEqual(await restoreLanguage(app.flow), { language: "ar", directionPending: true });
    assert.deepEqual(await app.coldStart(), { language: "ar", directionPending: false });
  });
  it("does not change text or native flags after a failed save", async () => {
    const app = fixture(false);
    const flow = {
      ...app.flow,
      saveLanguage: async () => {
        throw new Error("storage unavailable");
      },
    };
    await assert.rejects(selectLanguage("ar", flow), /storage unavailable/);
    assert.deepEqual(app.events, []);
    assert.deepEqual(await app.coldStart(), { language: "fr", directionPending: false });
  });
});
