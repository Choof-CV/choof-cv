import assert from "node:assert/strict";
import { it } from "node:test";
import { createInstance } from "i18next";
import i18n from "./index.ts";
import { flattenValues, placeholders } from "./catalog.ts";
import { fr } from "./resources/fr.ts";
import { ar } from "./resources/ar.ts";

it("i18next charge FR/LTR et AR/RTL ; chaque clé AR se résout sans fallback français", () => {
  assert.equal(i18n.dir("fr"), "ltr");
  assert.equal(i18n.dir("ar"), "rtl");
  const translate = i18n.t as unknown as (
    key: string,
    options: Record<string, unknown>,
  ) => { res: string; usedLng: string };
  const values = flattenValues(ar);
  for (const [key, value] of Object.entries(values)) {
    const variables = Object.fromEntries(placeholders(value).map((name) => [name, "TEST_" + name]));
    for (const count of [0, 1, 2, 3, 11, 100]) {
      const result = translate(key, { ...variables, count, lng: "ar", returnDetails: true });
      assert.equal(result.usedLng, "ar", key + " / " + count);
      assert.ok(result.res.length > 0, key);
      assert.ok(!result.res.includes("{{"), key);
    }
    const french = translate(key, { ...variables, count: 3, lng: "fr", returnDetails: true });
    assert.equal(french.usedLng, "fr", key);
  }
  assert.deepEqual(flattenValues(i18n.getResourceBundle("fr", "translation")), flattenValues(fr));
});

it("le repli technique reste FR pour une clé absente dans une ressource partielle autorisée", async () => {
  // Fixture isolée : les ressources partielles sont acceptées par i18next, pas par le catalogue MVP.
  const instance = createInstance();
  await instance.init({
    resources: { fr: { translation: { fixture: "Texte de repli" } }, ar: { translation: {} } },
    lng: "ar",
    fallbackLng: i18n.options.fallbackLng,
    initAsync: false,
  });
  const translate = instance.t as unknown as (
    key: string,
    options: Record<string, unknown>,
  ) => { res: string; usedLng: string };
  assert.deepEqual(translate("fixture", { returnDetails: true }).res, "Texte de repli");
  assert.equal(translate("fixture", { returnDetails: true }).usedLng, "fr");
  assert.equal(translate("missing", { returnDetails: true }).res, "missing");
});
