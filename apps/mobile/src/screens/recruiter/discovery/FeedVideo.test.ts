import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

type Element = { props: Record<string, unknown> };

it("feed retry handles a rejected native replacement and prevents concurrent retries", async () => {
  let replacements = 0;
  let plays = 0;
  let status = "error";
  let cursor = 0;
  const slots: unknown[] = [];
  const deps: unknown[][] = [];
  const player = {
    status: "error",
    duration: 5,
    muted: false,
    play: () => {
      plays += 1;
    },
    pause: () => {},
    replaceAsync: async () => {
      replacements += 1;
      throw new Error("Network request failed");
    },
  };
  const module = { exports: {} as Record<string, (props: unknown) => Element> };
  const require = (name: string): unknown => {
    if (name === "react")
      return {
        useRef(initial: unknown) {
          const index = cursor++;
          if (!(index in slots)) slots[index] = { current: initial };
          return slots[index];
        },
        useState(initial: unknown) {
          const index = cursor++;
          if (!(index in slots)) slots[index] = initial;
          return [
            slots[index],
            (next: unknown) => {
              slots[index] = next;
            },
          ];
        },
        useEffect(effect: () => void, next: unknown[]) {
          const index = cursor++;
          const old = deps[index];
          if (!old || next.some((value, i) => !Object.is(value, old[i]))) effect();
          deps[index] = next;
        },
      };
    if (name === "expo") return { useEvent: () => ({ status }) };
    if (name === "expo-video") return { useVideoPlayer: () => player, VideoView: "VideoView" };
    if (name === "react/jsx-runtime")
      return {
        jsx: (type: unknown, props: unknown) => ({ type, props }),
        jsxs: (type: unknown, props: unknown) => ({ type, props }),
      };
    if (name === "react-native")
      return {
        AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) },
        Platform: { OS: "ios" },
        View: "View",
        StyleSheet: { create: (s: unknown) => s },
      };
    if (name === "react-i18next") return { useTranslation: () => ({ t: (key: string) => key }) };
    if (name.includes("components/index")) return new Proxy({}, { get: (_target, key) => key });
    if (name.includes("useVideoSource"))
      return {
        useVideoSource(uri: string, token: string | undefined, enabled: boolean) {
          return {
            source: !enabled
              ? null
              : token === undefined
                ? { uri }
                : { uri, headers: { Authorization: "Bearer " + token } },
            loading: false,
            failed: false,
            retry() {},
          };
        },
      };
    if (name.includes("theme/tokens")) return { colors: {}, spacing: {} };
    throw new Error(`Unexpected dependency: ${name}`);
  };
  const source = readFileSync(new URL("./FeedVideo.tsx", import.meta.url), "utf8");
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
    { module, exports: module.exports, require },
  );
  const render = () => {
    cursor = 0;
    const component = module.exports["FeedVideo"];
    assert.ok(component);
    return component({
      uri: "http://192.168.1.6:3000/private-video",
      token: "session",
      state: "play",
      paused: false,
      muted: true,
      label: "video",
    });
  };
  const nodes = (node: unknown): Element[] => {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== "object" || !("props" in node)) return [];
    const element = node as Element;
    return [element, ...nodes(element.props["children"])];
  };
  const retry = nodes(render()).find((node) => node.props["label"] === "common.retry");
  assert.ok(retry);
  const press = retry.props["onPress"] as () => void;
  press();
  press();
  await tick();
  assert.equal(replacements, 1);
  assert.ok(nodes(render()).some((node) => node.props["label"] === "common.retry"));
  press();
  await tick();
  assert.equal(replacements, 2);
  const beforeReady = plays;
  status = "readyToPlay";
  render();
  assert.equal(plays, beforeReady + 1, "a ready player resumes according to feed play state");
});

it("autoplays public videos, pauses previews and stops playback in the background", () => {
  let cursor = 0,
    plays = 0,
    pauses = 0;
  let appStateChange: (value: string) => void = () => {};
  let latestSource: unknown;
  const slots: unknown[] = [],
    deps: unknown[][] = [];
  const player = {
    status: "readyToPlay",
    duration: 10,
    muted: false,
    loop: false,
    timeUpdateEventInterval: 0,
    play() {
      plays += 1;
    },
    pause() {
      pauses += 1;
    },
  };
  const module = { exports: {} as Record<string, (props: unknown) => Element> };
  const require = (name: string): unknown => {
    if (name === "react")
      return {
        useRef(initial: unknown) {
          const i = cursor++;
          if (!(i in slots)) slots[i] = { current: initial };
          return slots[i];
        },
        useState(initial: unknown) {
          const i = cursor++;
          if (!(i in slots)) slots[i] = initial;
          return [
            slots[i],
            (next: unknown) => {
              slots[i] = next;
            },
          ];
        },
        useEffect(effect: () => void, next: unknown[]) {
          const i = cursor++,
            old = deps[i];
          if (!old || next.some((value, j) => !Object.is(value, old[j]))) effect();
          deps[i] = next;
        },
      };
    if (name === "expo") return { useEvent: () => ({ status: player.status }) };
    if (name === "expo-video")
      return {
        useVideoPlayer(source: unknown, setup: (value: typeof player) => void) {
          latestSource = source;
          setup(player);
          return player;
        },
        VideoView: "VideoView",
      };
    if (name === "react/jsx-runtime")
      return {
        jsx: (type: unknown, props: unknown) => ({ type, props }),
        jsxs: (type: unknown, props: unknown) => ({ type, props }),
      };
    if (name === "react-native")
      return {
        Platform: { OS: "ios" },
        View: "View",
        StyleSheet: { create: (s: unknown) => s },
        AppState: {
          currentState: "active",
          addEventListener(_event: string, callback: typeof appStateChange) {
            appStateChange = callback;
            return { remove() {} };
          },
        },
      };
    if (name === "react-i18next") return { useTranslation: () => ({ t: (key: string) => key }) };
    if (name.includes("components/index")) return new Proxy({}, { get: (_target, key) => key });
    if (name.includes("useVideoSource"))
      return {
        useVideoSource(uri: string, token: string | undefined, enabled: boolean) {
          return {
            source: !enabled
              ? null
              : token === undefined
                ? { uri }
                : { uri, headers: { Authorization: "Bearer " + token } },
            loading: false,
            failed: false,
            retry() {},
          };
        },
      };
    if (name.includes("theme/tokens")) return { colors: {}, spacing: {} };
    throw new Error("Unexpected dependency: " + name);
  };
  const source = readFileSync(new URL("./FeedVideo.tsx", import.meta.url), "utf8");
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
    { module, exports: module.exports, require },
  );
  const render = (state: "play" | "preload" | "idle", paused = false, token?: string) => {
    cursor = 0;
    const component = module.exports["FeedVideo"];
    assert.ok(component);
    return component({
      uri: "http://127.0.0.1:3000/v1/talents/video/video",
      state,
      paused,
      muted: true,
      label: "video",
      ...(token === undefined ? {} : { token }),
    });
  };
  render("play");
  assert.equal(plays, 1);
  assert.equal(player.loop, true);
  assert.equal(player.muted, true);
  assert.equal(
    JSON.stringify(latestSource),
    JSON.stringify({ uri: "http://127.0.0.1:3000/v1/talents/video/video" }),
  );
  render("preload");
  assert.equal(plays, 1);
  assert.equal(pauses, 1);
  render("play", true);
  assert.equal(plays, 1);
  render("play");
  assert.equal(plays, 2);
  appStateChange("background");
  render("play");
  assert.equal(plays, 2);
  assert.equal(pauses, 3);
  appStateChange("active");
  render("play");
  assert.equal(plays, 3);
  render("idle");
  assert.equal(latestSource, null);
  assert.equal(pauses, 4);
  render("play", false, "session");
  assert.ok(JSON.stringify(latestSource).includes("Bearer session"));
});
