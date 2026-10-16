// @ts-check
import { it } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, writeFile, mkdir, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRecruiterWebServer } from "../apps/mobile/tools/recruiter-web-server.mjs";

it("serves SPA routes and relays authenticated JSON, uploads and downloads without caching", async () => {
  const parent = await realpath(tmpdir());
  const directory = await mkdtemp(path.join(parent, "choofcv-recruiter-web-"));
  const resolved = await realpath(directory);
  assert.equal(path.dirname(resolved), parent);
  assert.ok(path.basename(resolved).startsWith("choofcv-recruiter-web-"));
  const upstream = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, "Bearer session");
    const parts = [];
    for await (const part of req) parts.push(part);
    if (req.url === "/v1/recruiter/export") {
      res.writeHead(200, { "Content-Type": "text/csv" });
      res.end("private,csv");
    } else if (req.url === "/v1/recruiter/denied") {
      res.writeHead(403);
      res.end("forbidden");
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          method: req.method,
          path: req.url,
          body: Buffer.concat(parts).toString(),
        }),
      );
    }
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", () => resolve(undefined)));
  const address = upstream.address();
  assert.ok(address && typeof address !== "string");
  const app = await createRecruiterWebServer({
    directory,
    apiTarget: "http://127.0.0.1:" + address.port,
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const webAddress = app.address();
  assert.ok(webAddress && typeof webAddress !== "string");
  const base = "http://127.0.0.1:" + webAddress.port;
  try {
    await writeFile(path.join(directory, "index.html"), "<html>Recruiter</html>");
    await mkdir(path.join(directory, "assets"));
    await writeFile(path.join(directory, "assets/app.js"), 'console.log("app")');
    for (const route of ["/", "/connexion", "/recruteur/equipe", "/recruteur/offres/123"]) {
      const response = await fetch(base + route);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /Recruiter/);
      assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    }
    assert.match(
      (await fetch(base + "/assets/app.js")).headers.get("Content-Type") ?? "",
      /javascript/,
    );
    assert.equal((await fetch(base + "/missing.js")).status, 404);
    assert.equal((await fetch(base + "/api/openapi.json")).status, 404);
    assert.equal((await fetch(base + "/assets/%5c..%5csecret")).status, 400);
    assert.equal((await fetch(base + "/", { method: "POST" })).status, 405);
    const headers = { Authorization: "Bearer session", "Content-Type": "application/json" };
    const response = await fetch(base + "/api/v1/recruiter/team?limit=20", {
      method: "POST",
      headers,
      body: '{"email":"member@example.test"}',
    });
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.deepEqual(await response.json(), {
      method: "POST",
      path: "/v1/recruiter/team?limit=20",
      body: '{"email":"member@example.test"}',
    });
    const form = new FormData();
    form.append("file", new Blob(["bytes"], { type: "application/pdf" }), "cv.pdf");
    const upload = await fetch(base + "/api/v1/recruiter/upload", {
      method: "PUT",
      headers: { Authorization: "Bearer session" },
      body: form,
    });
    assert.match((await upload.json()).body, /bytes/);
    assert.equal(
      await (await fetch(base + "/api/v1/recruiter/export", { headers })).text(),
      "private,csv",
    );
    assert.equal((await fetch(base + "/api/v1/recruiter/denied", { headers })).status, 403);
    await new Promise((resolve) => upstream.close(() => resolve(undefined)));
    assert.equal((await fetch(base + "/api/v1/recruiter/team")).status, 502);
  } finally {
    app.closeAllConnections();
    upstream.closeAllConnections();
    await new Promise((resolve) => app.close(() => resolve(undefined)));
    if (upstream.listening)
      await new Promise((resolve) => upstream.close(() => resolve(undefined)));
    await rm(resolved, { recursive: true, force: true });
  }
});
it("rejects API URLs containing credentials or paths", async () => {
  await assert.rejects(
    createRecruiterWebServer({ directory: ".", apiTarget: "http://user:password@localhost" }),
  );
  await assert.rejects(
    createRecruiterWebServer({ directory: ".", apiTarget: "http://localhost/v1" }),
  );
});
