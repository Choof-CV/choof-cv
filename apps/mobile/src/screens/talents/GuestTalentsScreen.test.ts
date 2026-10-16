import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { videoState } from "../../services/discovery/discovery.ts";

type Element = { type: string; props: Record<string, unknown> };
const nodes = (node: unknown): Element[] => {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as Element;
  return [element, ...nodes(element.props["children"])];
};

it("visitor swipes play one video at a time and leaving the feed stops every video", () => {
  let cursor = 0,
    focused = true,
    loadMore = 0;
  const slots: unknown[] = [],
    deps: unknown[][] = [];
  const items = [0, 1, 2].map((i) => ({
    id: String(i),
    firstName: "Talent",
    title: "Video",
    occupation: null,
    city: null,
  }));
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
              slots[i] = typeof next === "function" ? next(slots[i]) : next;
            },
          ];
        },
        useCallback: (callback: unknown) => callback,
        useEffect(effect: () => void, next: unknown[]) {
          const i = cursor++,
            old = deps[i];
          if (!old || next.some((value, j) => !Object.is(value, old[j]))) effect();
          deps[i] = next;
        },
      };
    if (name === "@react-navigation/native")
      return { useFocusEffect: () => {}, useIsFocused: () => focused };
    if (name === "react-i18next") return { useTranslation: () => ({ t: (key: string) => key }) };
    if (name === "react-native-safe-area-context")
      return { useSafeAreaInsets: () => ({ top: 40, bottom: 24 }) };
    if (name === "react-native")
      return {
        Platform: { OS: "ios" },
        FlatList: "FlatList",
        View: "View",
        Pressable: "Pressable",
        RefreshControl: "RefreshControl",
        StyleSheet: { create: (s: unknown) => s },
        StatusBar: { setBarStyle() {} },
      };
    if (name === "react/jsx-runtime")
      return {
        jsx: (type: unknown, props: unknown) => ({ type, props }),
        jsxs: (type: unknown, props: unknown) => ({ type, props }),
      };
    if (name.includes("components/index")) return new Proxy({}, { get: (_target, key) => key });
    if (name.includes("theme/tokens")) return { colors: {}, spacing: { sm: 8 } };
    if (name.includes("LanguageProvider")) return { useLanguage: () => ({ language: "fr" }) };
    if (name.includes("services/talents"))
      return { talentsApi: { videoUrl: (id: string) => "/v1/talents/" + id + "/video" } };
    if (name.includes("discovery/discovery")) return { videoState };
    if (name.includes("recruiter/recruiter")) return { describeRecruiterError: () => {} };
    if (name.includes("referentials/index")) return {};
    if (name.includes("FeedVideo")) return { FeedVideo: "FeedVideo" };
    if (name.includes("JobParts"))
      return {
        ListFooter: "ListFooter",
        usePagedList: () => ({
          state: { status: "ready", page: { items }, refreshing: false },
          loadMore: () => {
            loadMore += 1;
          },
          refresh: () => {},
          reload: () => {},
        }),
      };
    throw new Error("Unexpected dependency: " + name);
  };
  const source = readFileSync(new URL("./GuestTalentsScreen.tsx", import.meta.url), "utf8");
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    { module, exports: module.exports, require },
  );
  const render = () => {
    cursor = 0;
    const component = module.exports["GuestTalentsScreen"];
    assert.ok(component);
    return component({ navigation: { navigate() {} } });
  };
  const first = render();
  (first.props["onLayout"] as (event: unknown) => void)({
    nativeEvent: { layout: { height: 800 } },
  });
  const list = () => {
    const node = nodes(render()).find((node) => node.type === "FlatList");
    assert.ok(node);
    return node;
  };
  let feed = list();
  assert.equal(feed.props["pagingEnabled"], true);
  assert.equal(feed.props["snapToInterval"], 800);
  assert.equal(feed.props["disableIntervalMomentum"], true);
  const reel = (index: number) => {
    const renderItem = feed.props["renderItem"] as (value: unknown) => unknown;
    const node = nodes(renderItem({ item: items[index], index })).find(
      (node) => node.type === "FeedVideo",
    );
    assert.ok(node);
    return node;
  };
  assert.deepEqual(
    [0, 1, 2].map((i) => reel(i).props["state"]),
    ["play", "preload", "idle"],
  );
  assert.equal(reel(0).props["token"], undefined);
  (feed.props["onViewableItemsChanged"] as (value: unknown) => void)({
    viewableItems: [{ isViewable: true, index: 1 }],
  });
  feed = list();
  assert.deepEqual(
    [0, 1, 2].map((i) => reel(i).props["state"]),
    ["idle", "play", "preload"],
  );
  (feed.props["onEndReached"] as () => void)();
  assert.equal(loadMore, 1);
  focused = false;
  feed = list();
  assert.deepEqual(
    [0, 1, 2].map((i) => reel(i).props["state"]),
    ["idle", "idle", "idle"],
  );
});
