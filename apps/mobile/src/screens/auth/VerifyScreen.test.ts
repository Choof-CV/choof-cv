import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describeAuthError } from "../../services/auth/authErrors.ts";
import type { ApiResult } from "../../services/api/types.ts";
import { createSingleFlight } from "../../services/singleFlight.ts";

type Element = { type: string; props: Record<string, unknown> };
const nodes = (node: unknown): Element[] => {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as Element;
  return [element, ...nodes(element.props["children"])];
};

function fixture(result: ApiResult<unknown>) {
  let cursor = 0;
  const slots: unknown[] = [];
  const replacements: { name: unknown; identifier: unknown; verified: unknown }[] = [];
  const grants: unknown[] = [];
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
          if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
          return [
            slots[i],
            (value: unknown) => {
              slots[i] = value;
            },
          ];
        },
        useEffect() {},
      };
    if (name === "react-i18next") return { useTranslation: () => ({ t: (key: string) => key }) };
    if (name === "react-native")
      return {
        View: "View",
        TextInput: "TextInput",
        Pressable: "Pressable",
        ActivityIndicator: "ActivityIndicator",
        StyleSheet: { create: (s: unknown) => s },
      };
    if (name === "react/jsx-runtime")
      return {
        jsx: (type: unknown, props: unknown) => ({ type, props }),
        jsxs: (type: unknown, props: unknown) => ({ type, props }),
      };
    if (name.includes("components/index")) return new Proxy({}, { get: (_target, key) => key });
    if (name.includes("theme/tokens")) return { colors: {}, radius: {}, spacing: {} };
    if (name.includes("services/singleFlight")) return { createSingleFlight };
    if (name.includes("services/auth/index"))
      return {
        authApi: { verify: async () => result },
        describeAuthError,
      };
    if (name.includes("SessionProvider"))
      return {
        useSession: () => ({
          signIn: async (grant: unknown) => {
            grants.push(grant);
          },
        }),
      };
    if (name.includes("FormError")) return { FormError: "FormError" };
    throw new Error("Unexpected dependency: " + name);
  };
  const source = readFileSync(new URL("./VerifyScreen.tsx", import.meta.url), "utf8");
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    { module, exports: module.exports, require, __DEV__: false },
  );
  const render = () => {
    cursor = 0;
    const component = module.exports["VerifyScreen"];
    assert.ok(component);
    return component({
      route: { params: { identifier: "amina@example.test" } },
      navigation: {
        replace(name: unknown, params: Record<string, unknown>) {
          replacements.push({
            name,
            identifier: params["identifier"],
            verified: params["verified"],
          });
        },
      },
    });
  };
  return { render, replacements, grants };
}

const failed = (code: string, reason?: string): ApiResult<unknown> => ({
  ok: false,
  error: {
    kind: "http",
    status: 401,
    problem: {
      type: "about:blank",
      title: "Unauthorized",
      status: 401,
      code,
      reason,
    },
  },
  requestId: "test",
  durationMs: 1,
});

test("completed verification opens a prefilled login without retrying the code", async () => {
  const { render, replacements, grants } = fixture(failed("ACCOUNT_VERIFIED_LOGIN_REQUIRED"));
  const input = nodes(render()).find((node) => node.type === "TextInput");
  assert.ok(input);
  (input.props["onChangeText"] as (text: string) => void)("123456");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(replacements, [
    { name: "Login", identifier: "amina@example.test", verified: true },
  ]);
  assert.equal(grants.length, 0);
});

test("rejected verification keeps code entry and offers login without a false success message", async () => {
  const { render, replacements, grants } = fixture(
    failed("UNAUTHORIZED", "INVALID_OR_EXPIRED_CODE"),
  );
  const input = nodes(render()).find((node) => node.type === "TextInput");
  assert.ok(input);
  (input.props["onChangeText"] as (text: string) => void)("000000");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(replacements.length, 0);
  assert.equal(grants.length, 0);
  const tree = nodes(render());
  const error = tree.find((node) => node.type === "FormError");
  assert.equal((error?.props["error"] as { key: string }).key, "auth.errors.codeInvalidOrExpired");
  const login = tree.find(
    (node) => node.type === "TextLink" && node.props["label"] === "welcome.signIn",
  );
  assert.ok(login);
  (login.props["onPress"] as () => void)();
  assert.deepEqual(replacements, [
    { name: "Login", identifier: "amina@example.test", verified: undefined },
  ]);
});

test("successful automatic login still signs in with the granted session", async () => {
  const grant = {
    session: { token: "token", expiresAt: "2026-10-09T12:00:00Z" },
    user: { id: "candidate" },
  };
  const { render, replacements, grants } = fixture({
    ok: true,
    data: grant,
    status: 200,
    requestId: "test",
    durationMs: 1,
  });
  const input = nodes(render()).find((node) => node.type === "TextInput");
  assert.ok(input);
  (input.props["onChangeText"] as (text: string) => void)("123456");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(grants, [grant]);
  assert.equal(replacements.length, 0);
});
