import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_LANGUAGE, isRtlLanguage } from "../i18n/languages.ts";
import { createLanguagePreferences, LANGUAGE_KEY } from "./languagePreferences.ts";

it("persiste AR puis FR et retrouve la langue au lancement suivant", async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => Promise.resolve(data.get(key) ?? null),
    setItem: (key: string, value: string) => {
      data.set(key, value);
      return Promise.resolve();
    },
  };
  for (const language of ["ar", "fr"] as const) {
    await createLanguagePreferences(storage).saveLanguage(language);
    assert.equal(data.get(LANGUAGE_KEY), language);
    const initial = (await createLanguagePreferences(storage).loadLanguage()) ?? DEFAULT_LANGUAGE;
    assert.equal(initial, language);
    assert.equal(isRtlLanguage(initial), language === "ar");
  }
});

it("absence, valeur invalide ou stockage illisible : défaut FR/LTR", async () => {
  for (const value of [null, "", "en", "AR", "fr-MA", "garbage"]) {
    const preferences = createLanguagePreferences({
      getItem: () => Promise.resolve(value),
      setItem: () => Promise.resolve(),
    });
    const language = (await preferences.loadLanguage()) ?? DEFAULT_LANGUAGE;
    assert.equal(language, "fr");
    assert.equal(isRtlLanguage(language), false);
  }
  const preferences = createLanguagePreferences({
    getItem: () => Promise.reject(Error("read")),
    setItem: () => Promise.resolve(),
  });
  assert.equal(await preferences.loadLanguage(), null);
});

it("un échec d'enregistrement est propagé, sans prétendre avoir persisté la langue", async () => {
  const preferences = createLanguagePreferences({
    getItem: () => Promise.resolve("fr"),
    setItem: () => Promise.reject(Error("write")),
  });
  await assert.rejects(preferences.saveLanguage("ar"), /write/);
  assert.equal(await preferences.loadLanguage(), "fr");
});
