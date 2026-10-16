// @ts-check
import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Static recruiter build + same-origin API relay; all authorization remains in the existing API.
 * @param {{directory: string, apiTarget: string}} options
 */
export async function createRecruiterWebServer({ directory, apiTarget }) {
  const target = new URL(apiTarget);
  if (
    !["http:", "https:"].includes(target.protocol) ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    target.pathname !== "/"
  )
    throw new Error("API target must be an HTTP(S) origin without credentials");
  const directoryPath = await realpath(directory);
  /** @type {Record<string, string>} */
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json",
    ".css": "text/css",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
  };
  return createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("Cache-Control", "private, no-store");
    const rawPath = req.url?.split("?")[0] ?? "/";
    if (rawPath === "/api" || rawPath.startsWith("/api/")) {
      const upstreamPath = req.url?.slice(4) || "/";
      if (!/^\/(?:health(?:\?|$)|v1\/)/.test(upstreamPath)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const transport = target.protocol === "https:" ? httpsRequest : httpRequest;
      const headers = { ...req.headers, host: target.host };
      delete headers["proxy-authorization"];
      const upstream = transport(
        target,
        { method: req.method, path: upstreamPath, headers },
        (response) => {
          res.writeHead(response.statusCode ?? 502, {
            ...response.headers,
            "cache-control": "private, no-store",
            "x-content-type-options": "nosniff",
          });
          response.pipe(res);
          response.on("error", () => res.destroy());
        },
      );
      upstream.setTimeout(120_000, () => upstream.destroy());
      upstream.on("error", () => {
        if (!res.headersSent) res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ code: "api_unavailable", status: 502 }));
      });
      req.on("aborted", () => upstream.destroy());
      req.on("error", () => upstream.destroy());
      res.on("close", () => upstream.destroy());
      req.pipe(upstream);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end();
      return;
    }
    try {
      const decoded = decodeURIComponent(rawPath);
      if (decoded.includes("\0") || decoded.includes("\\") || decoded.split("/").includes("..")) {
        res.writeHead(400);
        res.end();
        return;
      }
      let filename = path.resolve(directoryPath, "." + decoded);
      if (filename !== directoryPath && !filename.startsWith(directoryPath + path.sep)) {
        res.writeHead(403);
        res.end();
        return;
      }
      const entry = await stat(filename).catch(() => null);
      if (!entry?.isFile()) {
        if (path.extname(decoded)) {
          res.writeHead(404);
          res.end();
          return;
        }
        filename = path.join(directoryPath, "index.html");
      }
      const resolved = await realpath(filename);
      if (!resolved.startsWith(directoryPath + path.sep)) {
        res.writeHead(403);
        res.end();
        return;
      }
      const body = await readFile(resolved);
      res.writeHead(200, {
        "Content-Type": mime[path.extname(resolved)] ?? "application/octet-stream",
        "Content-Length": body.length,
      });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.CHOOFCV_RECRUITER_WEB_PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid recruiter web port");
  const server = await createRecruiterWebServer({
    directory: fileURLToPath(new URL("../.local/recruiter-web/", import.meta.url)),
    apiTarget: process.env.CHOOFCV_RECRUITER_API_TARGET ?? "http://127.0.0.1:3000",
  });
  server.on("error", (error) => {
    console.error("Recruiter web server: " + error.message);
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () =>
    console.log("Espace recruteur : http://127.0.0.1:" + port),
  );
}
