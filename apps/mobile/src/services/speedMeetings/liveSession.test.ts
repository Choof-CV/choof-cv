import assert from "node:assert/strict";
import { test } from "node:test";
import { isLiveSession, loadSupportedLive } from "./liveSession.ts";

test("live sessions require an explicit token and credential-free WebSocket endpoint", () => {
  const room = { id: "interview", token: "scoped-jwt", serverUrl: "wss://video.choofcv.example" };
  assert.equal(isLiveSession({ room }), true);
  for (const serverUrl of [
    "https://video.example",
    "javascript:alert(1)",
    "wss://secret@video.example",
    "invalid",
  ])
    assert.equal(isLiveSession({ room: { ...room, serverUrl } }), false);
  assert.equal(isLiveSession({ room: { ...room, token: "" } }), false);
  assert.equal(isLiveSession({ room: null }), false);
});
test("Expo Go never initializes the native interview SDK", async () => {
  let loaded = 0;
  const loader = async () => {
    loaded++;
    return "native";
  };
  assert.equal(await loadSupportedLive(false, loader), null);
  assert.equal(loaded, 0);
  assert.equal(await loadSupportedLive(true, loader), "native");
});
