import assert from "node:assert/strict";
import { it } from "node:test";
import { LIVE_REFRESH_MS, liveCountLabel } from "./liveSpeedMeetings.ts";

it("compteur « en direct » : 1 à 9, puis 9+ ; jamais négatif ; rafraîchi chaque minute", () => {
  assert.equal(liveCountLabel(1), "1");
  assert.equal(liveCountLabel(5), "5");
  assert.equal(liveCountLabel(9), "9");
  assert.equal(liveCountLabel(10), "9+");
  assert.equal(liveCountLabel(-2), "0");
  assert.equal(LIVE_REFRESH_MS, 60_000);
});
