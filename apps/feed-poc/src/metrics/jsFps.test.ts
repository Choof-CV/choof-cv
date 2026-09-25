// Tests de l'échantillonneur js_fps.
import assert from "node:assert/strict";
import { test } from "node:test";
import { JsFpsWindow, type JsFpsSample } from "./jsFps.ts";

function sampler() {
  const samples: JsFpsSample[] = [];
  return { w: new JsFpsWindow((s) => samples.push(s)), samples };
}

test("60 rappels réguliers par seconde : fps ≈ 60, écart maximal ≈ 16,7 ms", () => {
  const { w, samples } = sampler();
  for (let i = 0; i <= 60; i += 1) w.frame(i * (1000 / 60));
  assert.equal(samples.length, 1);
  assert.deepEqual(samples[0], { fps: 60, max_frame_gap_ms: 16.667, window_ms: 1000 });
});

test("gel du fil JavaScript : visible dans max_frame_gap_ms au rappel suivant", () => {
  const { w, samples } = sampler();
  w.frame(0);
  w.frame(16);
  w.frame(816);
  w.frame(1016);
  assert.equal(samples.length, 1);
  assert.equal(samples[0]?.max_frame_gap_ms, 800);
  assert.equal(samples[0]?.fps, round(3000 / 1016));
});

test("fenêtre inachevée abandonnée à la fin de phase : aucune valeur extrapolée", () => {
  const { w, samples } = sampler();
  for (let i = 0; i < 30; i += 1) w.frame(i * 16);
  w.reset();
  w.frame(10_000);
  w.frame(10_500);
  assert.deepEqual(samples, []);
});

function round(x: number) {
  return Math.round(x * 1000) / 1000;
}
