import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { it } from "node:test";
import ts from "typescript";

type Element = { type: unknown; props: Record<string, unknown> };

// Execute the real TSX with a deterministic hooks scheduler and stub native views.
// This verifies effect dependencies and rendered error states, not native iPhone behavior.
function editor(fail = false, city = false) {
  const slots: unknown[] = [];
  const dependencies: unknown[][] = [];
  const cleanups: (() => void)[] = [];
  let cursor = 0;
  let dirty = true;
  let effects: (() => void)[] = [];
  let calls = 0;
  let tree: Element;
  const changed = (index: number, deps: unknown[]) => {
    const old = dependencies[index];
    dependencies[index] = deps;
    return !old || deps.some((value, i) => !Object.is(value, old[i]));
  };
  const react = {
    useState(initial: unknown) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [
        slots[index],
        (value: unknown) => {
          if (!Object.is(slots[index], value)) {
            slots[index] = value;
            dirty = true;
          }
        },
      ];
    },
    useCallback(fn: unknown, deps: unknown[]) {
      const index = cursor++;
      if (changed(index, deps)) slots[index] = fn;
      return slots[index];
    },
    useEffect(fn: () => (() => void) | undefined, deps: unknown[]) {
      const index = cursor++;
      if (changed(index, deps))
        effects.push(() => {
          cleanups[index]?.();
          cleanups[index] = fn() ?? (() => {});
        });
    },
  };
  const search = async () => {
    calls += 1;
    return fail
      ? { ok: false, error: { kind: "network" } }
      : {
          ok: true,
          data: { items: [{ id: "occupation-1", labelFr: "Metier" }] },
        };
  };
  const module = { exports: {} as Record<string, (props: unknown) => Element> };
  const require = (name: string): unknown => {
    if (name === "react") return react;
    if (name === "react/jsx-runtime")
      return {
        jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
        jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
      };
    if (name === "react-i18next") return { useTranslation: () => ({ t: (key: string) => key }) };
    if (name === "react-native") return { View: "View", StyleSheet: { create: (s: unknown) => s } };
    if (name.includes("components/index")) return new Proxy({}, { get: (_target, key) => key });
    if (name.includes("referentials/index"))
      return {
        referentialsApi: { occupations: search, skills: search, cities: search },
        referentialLabel: () => "Metier",
      };
    if (name.includes("theme/tokens")) return { colors: {}, radius: {}, spacing: {} };
    if (name.includes("SectionParts")) return { Tag: "Tag" };
    if (name.includes("videoCv/index")) return { VIDEO_GUIDE_STEPS: [] };
    if (name === "expo" || name === "expo-video") return {};
    if (name.includes("SubtitleOverlay"))
      return { SubtitleOverlay: "SubtitleOverlay", usePlaybackPosition: () => 0 };
    throw new Error(`Unexpected dependency: ${name}`);
  };
  const source = readFileSync(
    new URL(city ? "../ProfileFields.tsx" : "./VideoCvParts.tsx", import.meta.url),
    "utf8",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  runInNewContext(output, {
    module,
    exports: module.exports,
    require,
    setTimeout,
    clearTimeout,
    Set,
  });
  const render = () => {
    let remaining = 20;
    while (dirty) {
      assert.ok(remaining-- > 0, "render loop");
      dirty = false;
      cursor = 0;
      const component = module.exports[city ? "CityPicker" : "VideoMetadataEditor"];
      assert.ok(component);
      tree = component({
        token: "session",
        language: "fr",
        videoCv: { title: null, occupation: null, skills: [] },
        busy: false,
        onSave: () => {},
        value: null,
        onChange: () => {},
      });
      const pending = effects;
      effects = [];
      pending.forEach((effect) => effect());
    }
    return tree;
  };
  const nodes = (node: unknown): Element[] => {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== "object" || !("props" in node)) return [];
    const element = node as Element;
    return [element, ...nodes(element.props["children"])];
  };
  return {
    query(value = "de") {
      const input = nodes(render()).find(
        (node) =>
          node.props["label"] ===
          (city ? "profile.fields.citySearch" : "videoCv.fields.occupationSearch"),
      );
      assert.ok(input);
      (input.props["onChangeText"] as (q: string) => void)(value);
      render();
    },
    render,
    nodes,
    calls: () => calls,
    dispose: () => cleanups.forEach((cleanup) => cleanup()),
  };
}

it("video metadata search settles once and keeps results across state renders", async () => {
  const view = editor();
  try {
    view.query();
    await delay(350);
    view.render();
    await delay(350);
    const nodes = view.nodes(view.render());
    assert.equal(view.calls(), 1);
    assert.ok(nodes.some((node) => node.props["label"] === "Metier"));
    assert.ok(!nodes.some((node) => node.props["label"] === "sections.skills.searching"));
  } finally {
    view.dispose();
  }
});

it("failed metadata search shows an error instead of empty results or a permanent spinner", async () => {
  const view = editor(true);
  try {
    view.query();
    await delay(350);
    const nodes = view.nodes(view.render());
    assert.ok(nodes.some((node) => node.props["children"] === "videoCv.errors.searchFailed"));
    assert.ok(!nodes.some((node) => node.props["label"] === "sections.skills.searching"));
    assert.ok(!nodes.some((node) => node.props["children"] === "videoCv.fields.noResults"));
  } finally {
    view.dispose();
  }
});

it("clearing a city query while debounce is pending stops loading and cancels the request", async () => {
  const view = editor(false, true);
  try {
    view.query();
    assert.ok(
      view.nodes(view.render()).some((node) => node.props["label"] === "profile.citySearching"),
    );
    view.query("");
    await delay(350);
    assert.equal(view.calls(), 0);
    assert.ok(
      !view.nodes(view.render()).some((node) => node.props["label"] === "profile.citySearching"),
    );
  } finally {
    view.dispose();
  }
});

it("city lookup failure is an error, not an empty city result", async () => {
  const view = editor(true, true);
  try {
    view.query();
    await delay(350);
    const nodes = view.nodes(view.render());
    assert.ok(nodes.some((node) => node.props["children"] === "searchPreferences.searchFailed"));
    assert.ok(!nodes.some((node) => node.props["children"] === "profile.cityNoResults"));
  } finally {
    view.dispose();
  }
});
