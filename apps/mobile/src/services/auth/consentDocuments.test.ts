import assert from "node:assert/strict";
import { it } from "node:test";
import {
  acceptedDocuments,
  isConsentBundle,
  isLocalDemoBundle,
  LEGAL_KINDS,
  type ConsentSnapshot,
} from "./consentDocuments.ts";
const snapshots: ConsentSnapshot[] = LEGAL_KINDS.map((kind, index) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  kind,
  language: "fr",
  version: 1,
  title: "Test only",
  body: "Synthetic document",
  bodySha256: "a".repeat(64),
}));
it("demo warning detects marked documents and leaves ordinary documents alone", () => {
  assert.equal(isLocalDemoBundle([]), false);
  assert.equal(isLocalDemoBundle(snapshots), false);
  assert.equal(
    isLocalDemoBundle(snapshots.map((item) => ({ ...item, body: "CHOOFCV_LOCAL_DEMO_ONLY" }))),
    true,
  );
});
it("consent submission uses displayed snapshot IDs, never newer published IDs", () => {
  const displayed = snapshots.map((item) => item.id);
  const acceptance = acceptedDocuments(snapshots, displayed);
  const first = snapshots[0];
  assert.ok(first);
  assert.equal(acceptance?.TERMS, first.id);
  const later = snapshots.map((item) => ({ ...item, id: item.id.replace(/0$/, "f"), version: 2 }));
  assert.equal(acceptedDocuments(later, displayed), null);
  assert.equal(acceptedDocuments(snapshots, []), null);
  assert.equal(acceptedDocuments(snapshots.slice(0, 2), displayed), null);
});
it("consent response validation rejects duplicates, invalid IDs, hashes and body types", () => {
  assert.equal(isConsentBundle({ items: snapshots }), true);
  for (const items of [
    [snapshots[0], snapshots[0]],
    [{ ...snapshots[0], id: "invalid" }],
    [{ ...snapshots[0], bodySha256: "bad" }],
    [{ ...snapshots[0], body: 1 }],
  ])
    assert.equal(isConsentBundle({ items }), false);
});
