import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  blankValues,
  flattenKeys,
  missingKeys,
  unknownKeys,
  translationIssues,
  placeholders,
  type Translation,
} from "./catalog.ts";
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_ENDONYMS,
  LANGUAGES,
  isLanguage,
  isRtlLanguage,
} from "./languages.ts";
import { ar } from "./resources/ar.ts";
import { fr, type Catalog } from "./resources/fr.ts";

describe("catalogues i18n", () => {
  it("le français est la langue par défaut et couvre toutes les clés, sans valeur vide", () => {
    assert.equal(DEFAULT_LANGUAGE, "fr");
    assert.ok(flattenKeys(fr).length > 0);
    assert.deepEqual(blankValues(fr), []);
  });

  it("le catalogue arabe ne contient aucune clé inconnue du français", () => {
    assert.deepEqual(unknownKeys(fr, ar), []);
  });

  it("le catalogue arabe couvre toutes les clés MVP avec des traductions et variables valides", () => {
    // Cette affectation vérifie aussi la complétude à la compilation TypeScript.
    const complete: Translation<Catalog> = ar;
    assert.ok(flattenKeys(complete).length > 0);
    assert.deepEqual(missingKeys(fr, complete), []);
    assert.deepEqual(
      translationIssues(fr, complete, [
        "common.appName", // Marque.
        "sections.experiences.period", // Gabarits sans texte à traduire.
        "jobs.applications.historyEntry",
        "recruiter.application.historyEntry",
        "messaging.composer.counter",
      ]),
      [],
    );
  });

  it("détecte catalogue vide, clé manquante, valeur vide et copie française", () => {
    const reference = { title: "Bonjour", detail: "Pour {{name}}" };
    assert.deepEqual(translationIssues(reference, {}), ["title:missing", "detail:missing"]);
    assert.ok(
      translationIssues(reference, { title: "Bonjour", detail: "" }).includes("title:identical"),
    );
    assert.ok(
      translationIssues(reference, { title: "مرحبا", detail: "" }).includes("detail:blank"),
    );
    assert.ok(
      translationIssues(reference, { title: "Hello", detail: "لـ {{name}}" }).includes(
        "title:not_arabic",
      ),
    );
  });

  it("détecte les placeholders manquants, supplémentaires, renommés et répétés", () => {
    const reference = { text: "Bonjour {{name}}, {{count}} résultat(s)." };
    for (const text of [
      "مرحبا {{name}}",
      "مرحبا {{name}} {{count}} {{extra}}",
      "مرحبا {{nom}} {{count}}",
      "مرحبا {{name}} {{count}} {{count}}",
    ])
      assert.ok(translationIssues(reference, { text }).includes("text:placeholders"));
    assert.deepEqual(translationIssues(reference, { text: "{{count}} نتيجة لـ {{name}}" }), []);
    assert.deepEqual(placeholders("{{name}} {{ count }} {{name}}"), ["count", "name", "name"]);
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
