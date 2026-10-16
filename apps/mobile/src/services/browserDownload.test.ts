import { it } from "node:test";
import assert from "node:assert/strict";
import { fetchPrivateBlob, safeDownloadName } from "./browserDownload.ts";
it("downloads bytes with bearer authentication, without caching or credential URLs", async () => {
  const blob = await fetchPrivateBlob(
    "https://api.example/v1/recruiter/export",
    "private-token",
    async (url, options) => {
      assert.equal(String(url), "https://api.example/v1/recruiter/export");
      assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer private-token");
      assert.equal(options?.cache, "no-store");
      assert.equal(options?.redirect, "error");
      assert.ok(options?.signal);
      return new Response("csv-content", { headers: { "content-type": "text/csv" } });
    },
  );
  assert.equal(await blob.text(), "csv-content");
});
it("refuses failed downloads and sanitizes untrusted filenames", async () => {
  await assert.rejects(
    fetchPrivateBlob(
      "https://api.example/private",
      "session",
      async () => new Response("no", { status: 401 }),
    ),
    /401/,
  );
  assert.equal(safeDownloadName("../evil\\name.csv"), "__evil_name.csv");
  assert.equal(safeDownloadName(""), "document");
  assert.equal(safeDownloadName("candidatures.csv"), "candidatures.csv");
});
