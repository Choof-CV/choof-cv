// Tests de la règle de détection des stalls (signaux expo-video 57.0.5 uniquement).
import assert from "node:assert/strict";
import { test } from "node:test";
import { StallDetector } from "./stallDetector.ts";

function detector() {
  const log: string[] = [];
  const d = new StallDetector({
    stallStart: (i) => log.push(`start:${i}`),
    stallEnd: (i) => log.push(`end:${i}`),
  });
  return { d, log };
}

test("chargement initial (avant la première image) : pas un stall", () => {
  const { d, log } = detector();
  d.activate(0);
  d.status(0, "loading");
  d.status(0, "readyToPlay");
  d.firstFrame(0);
  assert.deepEqual(log, []);
});

test("rebuffering de l'élément actif après sa première image : début à « loading », fin à « readyToPlay »", () => {
  const { d, log } = detector();
  d.activate(0);
  d.firstFrame(0);
  d.status(0, "loading");
  d.status(0, "loading");
  d.status(0, "readyToPlay");
  assert.deepEqual(log, ["start:0", "end:0"]);
});

test("élément non actif (préchargement) ignoré ; image préchargée puis attente à l'activation = stall", () => {
  const { d, log } = detector();
  d.activate(0);
  d.firstFrame(1);
  d.status(1, "loading");
  assert.deepEqual(log, []);
  d.activate(1);
  d.status(1, "loading");
  assert.deepEqual(log, ["start:1"]);
});

test("un stall se termine au swipe, à une erreur, à la fin de la vidéo", () => {
  const swipe = detector();
  swipe.d.activate(0);
  swipe.d.firstFrame(0);
  swipe.d.status(0, "loading");
  swipe.d.activate(1);
  assert.deepEqual(swipe.log, ["start:0", "end:0"]);

  const error = detector();
  error.d.activate(0);
  error.d.firstFrame(0);
  error.d.status(0, "loading");
  error.d.status(0, "error");
  assert.deepEqual(error.log, ["start:0", "end:0"]);

  const ended = detector();
  ended.d.activate(0);
  ended.d.firstFrame(0);
  ended.d.status(0, "loading");
  ended.d.playToEnd(0);
  ended.d.status(0, "loading");
  assert.deepEqual(ended.log, ["start:0", "end:0"]);
});

test("stall encore ouvert à la fin du run : reste ouvert (jamais fermé artificiellement)", () => {
  const { d, log } = detector();
  d.activate(0);
  d.firstFrame(0);
  d.status(0, "loading");
  assert.equal(d.openStall, 0);
  assert.deepEqual(log, ["start:0"]);
});

test("lecture non demandée (pause volontaire) : pas de stall, et un stall ouvert se termine", () => {
  const { d, log } = detector();
  d.activate(0);
  d.firstFrame(0);
  d.setPlaybackRequested(0, false);
  d.status(0, "loading");
  assert.deepEqual(log, []);
  d.setPlaybackRequested(0, true);
  d.status(0, "loading");
  d.setPlaybackRequested(0, false);
  assert.deepEqual(log, ["start:0", "end:0"]);
});

test("fin de stall sur statut « idle » ; élément non actif sans effet sur un stall ouvert", () => {
  const { d, log } = detector();
  d.activate(2);
  d.firstFrame(2);
  d.status(2, "loading");
  d.status(3, "readyToPlay");
  d.setPlaybackRequested(3, false);
  assert.deepEqual(log, ["start:2"]);
  d.status(2, "idle");
  assert.deepEqual(log, ["start:2", "end:2"]);
});
