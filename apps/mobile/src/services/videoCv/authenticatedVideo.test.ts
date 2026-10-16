import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { createServer } from "node:http";
import { test } from "node:test";
import { loadAuthenticatedVideo } from "./authenticatedVideo.ts";

test("browser video fetches the private file with Bearer auth and releases its local URL", async (t) => {
  const bytes = Buffer.from("test-video-bytes");
  let authorization: string | undefined;
  const server = createServer((req, res) => {
    authorization = req.headers.authorization;
    if (authorization !== "Bearer test-session") {
      res.writeHead(401);
      res.end();
      return;
    }
    res.writeHead(200, { "Content-Type": "video/mp4" });
    res.end(bytes);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const uri = "http://127.0.0.1:" + address.port + "/private-video";
  const controller = new AbortController();
  const resource = await loadAuthenticatedVideo(uri, "test-session", controller.signal);
  assert.equal(authorization, "Bearer test-session");
  const objectUri = resource.uri;
  assert.ok(objectUri?.startsWith("blob:"));
  assert.ok(objectUri);
  assert.ok(!objectUri.includes("test-session"));
  const blob = resolveObjectURL(objectUri);
  assert.ok(blob);
  assert.equal(blob.type, "video/mp4");
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes);
  resource.release();
  resource.release();
  assert.equal(resource.uri, null);
  assert.equal(resolveObjectURL(objectUri), undefined);
  await assert.rejects(loadAuthenticatedVideo(uri, "wrong-session", controller.signal));
});

test("browser video rejects error bodies and never saves tokens in URLs or cookies", async (t) => {
  const cases = [
    new Response('{"code":"UNAUTHORIZED"}', { status: 401 }),
    new Response('{"code":"FORBIDDEN"}', {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
    new Response("", { status: 200, headers: { "Content-Type": "video/mp4" } }),
  ];
  const requested = "https://preview.example.test/api/video";
  const controller = new AbortController();
  let receivedOptions: RequestInit | undefined;
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async (uri: string, options: RequestInit) => {
      assert.equal(uri, requested);
      receivedOptions = options;
      const response = cases.shift();
      assert.ok(response);
      return response;
    },
  );
  for (let i = 0; i < 3; i++) {
    await assert.rejects(loadAuthenticatedVideo(requested, "test-session", controller.signal));
  }
  assert.equal(fetchMock.mock.callCount(), 3);
  assert.equal(receivedOptions?.cache, "no-store");
  assert.equal(receivedOptions?.credentials, "omit");
  assert.equal(receivedOptions?.redirect, "error");
});

test("a cancelled video body cannot allocate a browser URL after logout", async (t) => {
  const controller = new AbortController();
  let finish: ((value: Blob) => void) | undefined;
  const blob = new Blob(["video"], { type: "video/mp4" });
  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    blob: () =>
      new Promise<Blob>((done) => {
        finish = done;
      }),
  }));
  const create = t.mock.method(URL, "createObjectURL");
  const pending = loadAuthenticatedVideo(
    "https://preview.example.test/video",
    "test-session",
    controller.signal,
  );
  await new Promise<void>((done) => setImmediate(done));
  controller.abort();
  assert.ok(finish);
  finish(blob);
  await assert.rejects(pending, /cancelled/);
  assert.equal(create.mock.callCount(), 0);
});

test("preview video prepares a file-scoped browser session and keeps streaming instead of downloading the body", async (t) => {
  const uri =
    "https://preview.example.test/p/" +
    "a".repeat(48) +
    "/api/v1/recruiter/candidates/11111111-1111-4111-8111-111111111111/video";
  const request = t.mock.method(
    globalThis,
    "fetch",
    async (address: string, options: RequestInit) => {
      assert.equal(address, uri);
      assert.equal(options.method, "HEAD");
      assert.equal(options.credentials, "same-origin");
      const headers = options.headers as Record<string, string>;
      assert.equal(headers["Authorization"], "Bearer test-session");
      assert.equal(headers["Range"], "bytes=0-0");
      assert.equal(headers["X-ChooFCV-Video-Session"], "1");
      return new Response(null, { status: 206, headers: { "X-ChooFCV-Video-Session": "ready" } });
    },
  );
  const create = t.mock.method(URL, "createObjectURL");
  const resource = await loadAuthenticatedVideo(uri, "test-session", new AbortController().signal);
  assert.equal(resource.uri, uri);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(create.mock.callCount(), 0);
  resource.release();
  assert.equal(resource.uri, null);
});
