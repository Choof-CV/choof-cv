import type { ApiClient } from "../api/client.ts";
import {
  expectShape,
  isListOf,
  isNullableText,
  isNumber,
  isOneOf,
  isRecord,
  isText,
} from "../api/shape.ts";
import type { ApiResult } from "../api/types.ts";

// Contenus de l'administration (Lot 10, CDC §10 « FAQ, règles, aide, textes légaux, bannières ») et versions
// minimales de l'application (§10 « Paramètres : … versions minimales »). Textes fournis par Choof CV.

export const CONTENT_KINDS = [
  "FAQ",
  "RULES",
  "HELP",
  "TERMS",
  "PRIVACY",
  "DATA_PROCESSING",
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export interface ContentPage {
  kind: ContentKind;
  language: "fr" | "ar";
  title: string;
  body: string;
  version: number;
  publishedAt: string | null;
  updatedAt: string;
}

export interface Banner {
  id: string;
  title: string;
  body: string | null;
  startsAt: string;
  endsAt: string;
}

export interface AppConfig {
  minVersion: { ios: string | null; android: string | null };
}

function isPage(value: unknown): value is ContentPage {
  return (
    isRecord(value) &&
    isOneOf(CONTENT_KINDS, value["kind"]) &&
    isOneOf(["fr", "ar"] as const, value["language"]) &&
    isText(value["title"]) &&
    isText(value["body"]) &&
    isNumber(value["version"]) &&
    isNullableText(value["publishedAt"]) &&
    isText(value["updatedAt"])
  );
}

function isBanner(value: unknown): value is Banner {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    isText(value["title"]) &&
    isNullableText(value["body"]) &&
    isText(value["startsAt"]) &&
    isText(value["endsAt"])
  );
}

export function isAppConfig(value: unknown): value is AppConfig {
  return (
    isRecord(value) &&
    isRecord(value["minVersion"]) &&
    isNullableText(value["minVersion"]["ios"]) &&
    isNullableText(value["minVersion"]["android"])
  );
}

/** Comparaison de versions `x.y.z` ; version inconnue ou mal formée : jamais bloquante. */
export function isBelowMinimum(
  current: string | null | undefined,
  minimum: string | null,
): boolean {
  if (minimum === null || current == null) return false;
  const parse = (value: string) =>
    /^\d+\.\d+\.\d+$/.test(value) ? value.split(".").map(Number) : null;
  const a = parse(current);
  const b = parse(minimum);
  if (a === null || b === null) return false;
  for (let index = 0; index < 3; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) return left < right;
  }
  return false;
}

export function createContentApi(client: ApiClient) {
  return {
    /** Page publiée, lisible sans session (textes légaux avant l'inscription). */
    page: async (
      kind: ContentKind,
      language: "fr" | "ar",
    ): Promise<ApiResult<{ page: ContentPage }>> =>
      expectShape(
        await client.get(`/v1/content/pages/${kind}?language=${language}`),
        (value): value is { page: ContentPage } => isRecord(value) && isPage(value["page"]),
      ),
    banners: async (
      token: string,
      language: "fr" | "ar",
    ): Promise<ApiResult<{ items: Banner[] }>> =>
      expectShape(
        await client.get(`/v1/content/banners?language=${language}`, { token }),
        (value): value is { items: Banner[] } =>
          isRecord(value) && isListOf(value["items"], isBanner),
      ),
    appConfig: async (): Promise<ApiResult<AppConfig>> =>
      expectShape(await client.get("/v1/app/config"), isAppConfig),
  };
}
