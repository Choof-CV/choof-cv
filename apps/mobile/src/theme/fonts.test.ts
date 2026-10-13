import assert from "node:assert/strict";
import { test } from "node:test";
import { fontFamilyFor, setFontsAvailable, weightOf, withFont } from "./fonts.ts";

test("weightOf : graisses nommées, numériques et absentes", () => {
  assert.equal(weightOf(undefined), 400);
  assert.equal(weightOf("normal"), 400);
  assert.equal(weightOf("bold"), 700);
  assert.equal(weightOf("500"), 500);
  assert.equal(weightOf(600), 600);
  assert.equal(weightOf("800"), 800);
  assert.equal(weightOf("900"), 900);
});

test("fontFamilyFor : Archivo pour les titres, IBM Plex Sans pour le texte", () => {
  assert.equal(fontFamilyFor("display", "900", false), "Archivo_900Black");
  assert.equal(fontFamilyFor("h1", "800", false), "Archivo_800ExtraBold");
  assert.equal(fontFamilyFor("h2", "700", false), "Archivo_700Bold");
  assert.equal(fontFamilyFor("body", "400", false), "IBMPlexSans_400Regular");
  assert.equal(fontFamilyFor("label", "600", false), "IBMPlexSans_600SemiBold");
  // IBM Plex Sans s'arrête à 700.
  assert.equal(fontFamilyFor("caption", "800", false), "IBMPlexSans_700Bold");
});

test("fontFamilyFor : IBM Plex Sans Arabic pour toutes les variantes en arabe", () => {
  assert.equal(fontFamilyFor("display", "900", true), "IBMPlexSansArabic_700Bold");
  assert.equal(fontFamilyFor("body", undefined, true), "IBMPlexSansArabic_400Regular");
});

test("withFont : retire fontWeight, respecte un fontFamily explicite, inactif sans polices", () => {
  setFontsAvailable(false);
  assert.deepEqual(withFont({ fontSize: 16, fontWeight: "600" }, "body", false), {
    fontSize: 16,
    fontWeight: "600",
  });

  setFontsAvailable(true);
  assert.deepEqual(withFont({ fontSize: 16, fontWeight: "600" }, "body", false), {
    fontSize: 16,
    fontFamily: "IBMPlexSans_600SemiBold",
  });
  assert.deepEqual(withFont({ fontFamily: "Menlo", fontWeight: "700" }, "body", false), {
    fontFamily: "Menlo",
    fontWeight: "700",
  });
});
