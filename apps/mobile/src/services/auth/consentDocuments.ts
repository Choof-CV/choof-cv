import type { ApiClient } from "../api/client.ts";
import { expectShape, isRecord, isText } from "../api/shape.ts";

export const LEGAL_KINDS = ["TERMS", "PRIVACY", "DATA_PROCESSING"] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];
export interface ConsentSnapshot {
  id: string;
  kind: LegalKind;
  language: "fr" | "ar";
  version: number;
  title: string;
  body: string;
  bodySha256: string;
}
export type ConsentDocuments = Record<LegalKind, string | null>;
export function isLocalDemoBundle(items: readonly ConsentSnapshot[]): boolean {
  return items.some((item) => item.body.includes("CHOOFCV_LOCAL_DEMO_ONLY"));
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isConsentBundle(value: unknown): value is { items: ConsentSnapshot[] } {
  if (!isRecord(value) || !Array.isArray(value["items"])) return false;
  const items = value["items"];
  return (
    items.every(
      (item: unknown) =>
        isRecord(item) &&
        isText(item["id"]) &&
        uuid.test(item["id"]) &&
        LEGAL_KINDS.includes(item["kind"] as LegalKind) &&
        ["fr", "ar"].includes(item["language"] as string) &&
        Number.isInteger(item["version"]) &&
        (item["version"] as number) > 0 &&
        isText(item["title"]) &&
        isText(item["body"]) &&
        isText(item["bodySha256"]) &&
        /^[a-f0-9]{64}$/.test(item["bodySha256"]),
    ) && new Set(items.map((item: ConsentSnapshot) => item.kind)).size === items.length
  );
}
/** IDs are obtained from the same immutable bodies rendered in the consent sheet. */
export function acceptedDocuments(
  items: readonly ConsentSnapshot[],
  displayed: readonly string[],
): ConsentDocuments | null {
  const result = {} as ConsentDocuments;
  for (const kind of LEGAL_KINDS) {
    const item = items.find((page) => page.kind === kind);
    if (!item || !displayed.includes(item.id)) return null;
    result[kind] = item.id;
  }
  return result;
}
export function fetchConsentDocuments(client: ApiClient, language: "fr" | "ar") {
  return client
    .get(`/v1/auth/consent-documents?language=${language}`)
    .then((result) => expectShape(result, isConsentBundle));
}
