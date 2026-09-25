// Tests du contrôleur de phases (minuterie simulée).
import assert from "node:assert/strict";
import { test } from "node:test";
import { RunController, type Scheduler } from "./runController.ts";

function fakeScheduler() {
  const timers: { at: number; fn: () => void; cancelled: boolean }[] = [];
  let now = 0;
  const scheduler: Scheduler = {
    after(ms, fn) {
      const timer = { at: now + ms, fn, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const t of [...timers]) {
      if (!t.cancelled && t.at <= now) {
        t.cancelled = true;
        t.fn();
      }
    }
  };
  return { scheduler, advance };
}

function controller(swipes = 3) {
  const log: string[] = [];
  const { scheduler, advance } = fakeScheduler();
  const c = new RunController(
    { swipes, interval_ms: 3000, continuous_s: 60 },
    {
      phaseStart: (p) => log.push(`start:${p}`),
      phaseEnd: (p) => log.push(`end:${p}`),
      runEnd: () => log.push("run_end"),
      ended: () => log.push("ended"),
    },
    scheduler,
  );
  return { c, log, advance };
}

test("déroulé complet : swipe à la 1re image, lecture continue après le dernier swipe, run_end en dernier", () => {
  const { c, log, advance } = controller(3);
  c.activation(0, "initial");
  assert.equal(c.state, "launch");
  c.firstFrame(0);
  assert.equal(c.state, "swipe");
  assert.equal(c.samplesJsFps, true);
  for (let i = 1; i <= 3; i += 1) c.activation(i, "swipe");
  advance(2999);
  assert.equal(c.state, "swipe");
  advance(1);
  assert.equal(c.state, "continuous_playback");
  assert.equal(c.allowsUserScroll, false);
  assert.equal(c.samplesJsFps, false);
  assert.equal(c.shouldAutoAdvance(), true);
  advance(60_000);
  assert.equal(c.state, "ended");
  assert.deepEqual(log, [
    "start:swipe",
    "end:swipe",
    "start:continuous_playback",
    "end:continuous_playback",
    "run_end",
    "ended",
  ]);
});

test("un auto_advance n'est jamais compté comme swipe ; aucune avance automatique en phase swipe", () => {
  const { c, advance } = controller(2);
  c.activation(0, "initial");
  c.firstFrame(0);
  assert.equal(c.shouldAutoAdvance(), false);
  c.activation(1, "auto_advance");
  c.activation(2, "auto_advance");
  advance(10_000);
  assert.equal(c.state, "swipe");
  c.activation(3, "swipe");
  c.activation(4, "swipe");
  advance(3000);
  assert.equal(c.state, "continuous_playback");
});

test("la phase swipe ne démarre qu'avec la 1re image de l'élément initial", () => {
  const { c } = controller();
  c.activation(0, "initial");
  c.firstFrame(1);
  assert.equal(c.state, "launch");
  c.activation(1, "swipe");
  assert.equal(c.state, "launch");
  c.firstFrame(0);
  assert.equal(c.state, "swipe");
});

test("dispose annule la minuterie en cours", () => {
  const { c, log, advance } = controller(1);
  c.activation(0, "initial");
  c.firstFrame(0);
  c.activation(1, "swipe");
  c.dispose();
  advance(100_000);
  assert.deepEqual(log, ["start:swipe"]);
});
