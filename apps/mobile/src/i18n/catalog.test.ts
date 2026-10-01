import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blankValues, flattenKeys, missingKeys, unknownKeys } from "./catalog.ts";
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_ENDONYMS,
  LANGUAGES,
  isLanguage,
  isRtlLanguage,
} from "./languages.ts";
import { ar } from "./resources/ar.ts";
import { fr } from "./resources/fr.ts";

describe("catalogues i18n", () => {
  it("le français est la langue par défaut et couvre toutes les clés, sans valeur vide", () => {
    assert.equal(DEFAULT_LANGUAGE, "fr");
    assert.ok(flattenKeys(fr).length > 0);
    assert.deepEqual(blankValues(fr), []);
  });

  it("le catalogue arabe ne contient aucune clé inconnue du français", () => {
    assert.deepEqual(unknownKeys(fr, ar), []);
  });

  it("le catalogue arabe est vide tant que O-015 n'est pas tranchée (repli sur le français)", () => {
    assert.deepEqual(flattenKeys(ar), []);
    assert.deepEqual(missingKeys(fr, ar), flattenKeys(fr));
  });

  it("outils : clés pointées, clés manquantes et inconnues", () => {
    const reference = { a: "x", b: { c: "y", d: "z" } };
    assert.deepEqual(flattenKeys(reference), ["a", "b.c", "b.d"]);
    assert.deepEqual(missingKeys(reference, { b: { c: "y" } }), ["a", "b.d"]);
    assert.deepEqual(unknownKeys(reference, { b: { e: "?" } }), ["b.e"]);
    assert.deepEqual(blankValues({ a: " ", b: { c: "ok", d: "" } }), ["a", "b.d"]);
  });
});

describe("langues", () => {
  it("français et arabe, arabe en RTL uniquement", () => {
    assert.deepEqual([...LANGUAGES], ["fr", "ar"]);
    assert.equal(isRtlLanguage("ar"), true);
    assert.equal(isRtlLanguage("fr"), false);
  });

  it("reconnaît uniquement les codes de langue gérés", () => {
    assert.equal(isLanguage("fr"), true);
    assert.equal(isLanguage("ar"), true);
    for (const value of ["en", "FR", "", null, undefined, 1]) {
      assert.equal(isLanguage(value), false, String(value));
    }
  });

  it("chaque langue a son nom dans sa propre écriture", () => {
    assert.deepEqual(Object.keys(LANGUAGE_ENDONYMS).sort(), [...LANGUAGES].sort());
  });
});
