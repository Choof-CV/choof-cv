import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flattenKeys } from "../../i18n/catalog.ts";
import { ar } from "../../i18n/resources/ar.ts";
import { fr } from "../../i18n/resources/fr.ts";
import {
  activeCue,
  cueErrors,
  formatCueTime,
  isSubtitles,
  parseCueTime,
  SUBTITLE_CUE_MAX_MS,
  SUBTITLE_CUE_MIN_MS,
  type SubtitleCue,
  splitTranscript,
} from "./subtitles.ts";

const CUES: SubtitleCue[] = [
  { startMs: 0, endMs: 3000, text: "Bonjour, je suis développeuse." },
  { startMs: 3500, endMs: 6000, text: "Cinq ans d'expérience." },
];

describe("sous-titres : phrase affichée", () => {
  it("phrase en cours, rien entre deux phrases ni après la fin", () => {
    assert.equal(activeCue(CUES, 0)?.text, "Bonjour, je suis développeuse.");
    assert.equal(activeCue(CUES, 2999)?.text, "Bonjour, je suis développeuse.");
    assert.equal(activeCue(CUES, 3200), null);
    assert.equal(activeCue(CUES, 4000)?.text, "Cinq ans d'expérience.");
    assert.equal(activeCue(CUES, 6000), null);
  });
});

describe("sous-titres : mêmes règles que l'API", () => {
  it("phrases valides : aucune erreur", () => {
    assert.deepEqual(cueErrors(CUES, 45_000), [null, null]);
  });

  it("vide, trop longue, trois lignes, durée, chevauchement, après la fin", () => {
    const cue = (change: Partial<SubtitleCue>): SubtitleCue => ({
      startMs: 0,
      endMs: 2000,
      text: "Bonjour",
      ...change,
    });
    assert.deepEqual(
      [
        cue({ text: "  " }),
        cue({ text: "x".repeat(121) }),
        cue({ text: "un\ndeux\ntrois" }),
        cue({ endMs: 100 }),
        cue({ endMs: 20_000 }),
      ].map((item) => cueErrors([item], 45_000)[0]),
      ["empty", "tooLong", "tooManyLines", "duration", "duration"],
    );
    assert.deepEqual(
      cueErrors([CUES[0] as SubtitleCue, cue({ startMs: 2500, endMs: 4000 })], 45_000),
      [null, "overlap"],
    );
    assert.deepEqual(cueErrors([cue({ startMs: 4000, endMs: 6000 })], 5000), ["afterEnd"]);
  });
});

describe("sous-titres : texte complet réparti sur la vidéo", () => {
  it("phrases courtes, dans l'ordre, sans chevauchement, couvrant la vidéo, valides", () => {
    const text =
      "Bonjour, je m'appelle Salma. Je suis développeuse web depuis cinq ans à Casablanca. " +
      "Je cherche un poste en télétravail, disponible immédiatement !";
    const cues = splitTranscript(text, 30_000);
    assert.ok(cues.length >= 4);
    assert.equal(cues[0]?.startMs, 0);
    assert.equal(cues.at(-1)?.endMs, 30_000);
    assert.equal(cues.map((cue) => cue.text).join(" "), text.replace(/\s+/g, " ").trim());
    for (const cue of cues) {
      assert.ok(cue.text.split(" ").length <= 6, cue.text);
      assert.ok(cue.endMs - cue.startMs >= SUBTITLE_CUE_MIN_MS);
      assert.ok(cue.endMs - cue.startMs <= SUBTITLE_CUE_MAX_MS);
    }
    assert.deepEqual(
      cueErrors(cues, 30_000),
      cues.map(() => null),
    );
  });

  it("arabe : ponctuation arabe reconnue ; texte vide : aucune phrase", () => {
    const cues = splitTranscript("مرحبا، أنا مهندسة؟ أبحث عن عمل في الرباط.", 8000);
    assert.equal(cues[0]?.text, "مرحبا، أنا مهندسة؟");
    assert.deepEqual(splitTranscript("   ", 8000), []);
  });

  it("vidéo très courte pour beaucoup de texte : phrases regroupées, toujours valides", () => {
    const cues = splitTranscript("mot ".repeat(400), 3000);
    assert.ok(cues.length <= 10);
    assert.deepEqual(
      cueErrors(cues, 3000).filter((error) => error !== null && error !== "tooLong"),
      [],
    );
  });
});

describe("sous-titres : saisie des temps", () => {
  it("lecture et affichage m:ss,d ; saisies illisibles refusées", () => {
    assert.equal(formatCueTime(0), "0:00,0");
    assert.equal(formatCueTime(64_500), "1:04,5");
    assert.equal(parseCueTime("1:04,5"), 64_500);
    assert.equal(parseCueTime("1:04.5"), 64_500);
    assert.equal(parseCueTime("12"), 12_000);
    assert.equal(parseCueTime("4,5"), 4500);
    for (const input of ["", "abc", "1:75", "1:04,55", "-3"])
      assert.equal(parseCueTime(input), null);
    for (const ms of [0, 900, 12_300, 89_900]) assert.equal(parseCueTime(formatCueTime(ms)), ms);
  });

  it("réponse de l'API contrôlée", () => {
    assert.equal(isSubtitles({ language: "fr", cues: CUES }), true);
    assert.equal(isSubtitles({ language: "en", cues: [] }), false);
    assert.equal(isSubtitles({ language: "ar", cues: [{ startMs: "0" }] }), false);
  });
});

describe("sous-titres : textes de l'éditeur", () => {
  it("toutes les clés existent en français et en arabe", () => {
    const frKeys = flattenKeys(fr).filter((key) => key.startsWith("videoCv.subtitles."));
    const arKeys = new Set(flattenKeys(ar));
    assert.ok(frKeys.length >= 20);
    for (const key of frKeys) assert.ok(arKeys.has(key), key);
  });
});
