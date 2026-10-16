import { createServer, request as httpRequest } from "node:http";
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { resolve, sep, extname, dirname } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const placeholderOrigin = "https://choofcv-preview.invalid";
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const hopHeaders = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "proxy-authorization",
  "proxy-authenticate",
]);

async function validateAccountSession(upstream, authorization) {
  if (typeof authorization !== "string" || !/^Bearer\s+\S+$/i.test(authorization)) {
    return { status: 401, code: "UNAUTHORIZED" };
  }
  try {
    const response = await fetch(new URL("/v1/auth/me", upstream), {
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (response.status === 401 || response.status === 403) {
      return { status: response.status, code: "UNAUTHORIZED" };
    }
    if (!response.ok) return { status: 503, code: "SERVICE_UNAVAILABLE" };
    const account = await response.json();
    if (typeof account.id !== "string") {
      return { status: 503, code: "SERVICE_UNAVAILABLE" };
    }
    if (!["candidate", "recruiter"].includes(account.role)) {
      return { status: 403, code: "FORBIDDEN" };
    }
    return null;
  } catch {
    return { status: 503, code: "SERVICE_UNAVAILABLE" };
  }
}

export function createPreviewServer(config) {
  if (!/^[a-f0-9]{48}$/.test(config.token)) throw new Error("Invalid preview token");
  const prefix = "/p/" + config.token;
  const root = resolve(config.dist);
  const upstream = new URL(config.upstream ?? "http://127.0.0.1:3000");
  const expiresAt = Date.parse(config.expiresAt);
  const videoSessions = new Map();
  if (!Number.isFinite(expiresAt)) throw new Error("Invalid expiry");
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const reject = (status) => {
      res.writeHead(status);
      res.end();
    };
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== prefix && !url.pathname.startsWith(prefix + "/")) return reject(404);
      if (Date.now() >= expiresAt) return reject(410);
      if (url.pathname === prefix) {
        res.writeHead(302, { Location: prefix + "/" });
        res.end();
        return;
      }
      const relative = decodeURIComponent(url.pathname.slice(prefix.length));
      if (relative.includes("\\") || relative.includes("\0")) return reject(404);
      if (relative.startsWith("/api/")) {
        const apiPath = relative.slice(4);
        const target = new URL(apiPath + url.search, upstream);
        const normalizedPath = decodeURIComponent(target.pathname);
        const anonymousRead =
          /^\/v1\/(?:talents(?:\/[a-f0-9-]{36}\/video)?|auth\/(?:legal|consent-documents)|app\/config|content\/pages\/(?:FAQ|RULES|HELP|TERMS|PRIVACY|DATA_PROCESSING))$/.test(
            normalizedPath,
          );
        if (config.readOnly && (!["GET", "HEAD"].includes(req.method) || !anonymousRead)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              type: "about:blank",
              title: "Visitor preview",
              status: 403,
              code: "PREVIEW_READ_ONLY",
            }),
          );
          return;
        }
        // Share application routes only; administrative and infrastructure endpoints stay local.
        if (
          !/^\/v1\/(?:talents|auth|candidate|recruiter|referentials|content|app|account|notifications|devices|profiles|speed-meetings)(?:\/|$)/.test(
            normalizedPath,
          )
        )
          return reject(404);
        if (/^\/v1\/auth\/(?:admin|bootstrap)(?:\/|$)/.test(normalizedPath)) return reject(404);
        const origin = req.headers.origin;
        const publicOrigin = config.publicOrigin ?? "http://127.0.0.1:" + config.port;
        if (origin && origin !== publicOrigin) return reject(403);
        if (!["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH"].includes(req.method))
          return reject(405);
        const headers = {};
        for (const [key, value] of Object.entries(req.headers)) {
          if (
            !hopHeaders.has(key) &&
            !["host", "origin", "referer", "cookie"].includes(key) &&
            !key.startsWith("x-forwarded-")
          )
            headers[key] = value;
        }
        headers.host = upstream.host;
        if (target.origin !== upstream.origin) return reject(404);
        const privateVideo =
          /^\/v1\/(?:recruiter\/(?:candidates|applications)|candidate\/video-cvs)\/[a-f0-9-]{36}\/video$/.test(
            normalizedPath,
          );
        for (const [key, session] of videoSessions) {
          if (session.expiresAt <= Date.now()) videoSessions.delete(key);
        }
        let authorization = req.headers.authorization;
        if (
          config.requireSession &&
          privateVideo &&
          ["GET", "HEAD"].includes(req.method) &&
          authorization === undefined
        ) {
          const cookie = /(?:^|;\s*)choofcv_preview_video=([a-f0-9]{48})(?:;|$)/.exec(
            req.headers.cookie ?? "",
          )?.[1];
          const session = cookie === undefined ? undefined : videoSessions.get(cookie);
          if (session?.path === normalizedPath) authorization = session.authorization;
        }
        if (authorization !== undefined) headers.authorization = authorization;
        delete headers["x-choofcv-video-session"];
        const prepareVideo =
          config.requireSession &&
          privateVideo &&
          req.method === "HEAD" &&
          req.headers["x-choofcv-video-session"] === "1";
        if (config.requireSession) {
          const publicRead = ["GET", "HEAD"].includes(req.method) && anonymousRead;
          const publicAuth =
            req.method === "POST" &&
            /^\/v1\/auth\/(?:login|signup|verify|resend|forgot-password|reset-password)$/.test(
              normalizedPath,
            );
          if (!publicRead && !publicAuth) {
            const failure = await validateAccountSession(upstream, authorization);
            if (failure) {
              res.writeHead(failure.status, { "Content-Type": "application/problem+json" });
              res.end(
                JSON.stringify({
                  type: "about:blank",
                  title: "Account access",
                  ...failure,
                }),
              );
              return;
            }
          }
        }
        const proxy = httpRequest(target, { method: req.method, headers }, (response) => {
          const outgoing = {};
          for (const [key, value] of Object.entries(response.headers)) {
            if (
              !hopHeaders.has(key) &&
              !["cache-control", "access-control-allow-origin", "set-cookie"].includes(key)
            )
              outgoing[key] = value;
          }
          if (
            prepareVideo &&
            authorization !== undefined &&
            [200, 206].includes(response.statusCode) &&
            response.headers["content-type"]?.startsWith("video/")
          ) {
            if (videoSessions.size >= 256) videoSessions.delete(videoSessions.keys().next().value);
            const cookie = randomBytes(24).toString("hex");
            videoSessions.set(cookie, {
              path: normalizedPath,
              authorization,
              expiresAt: Date.now() + 300000,
            });
            outgoing["set-cookie"] =
              "choofcv_preview_video=" +
              cookie +
              "; Path=" +
              prefix +
              "/api" +
              normalizedPath +
              "; Max-Age=300; HttpOnly; Secure; SameSite=Strict";
            outgoing["x-choofcv-video-session"] = "ready";
          }
          res.writeHead(response.statusCode ?? 502, outgoing);
          response.pipe(res);
        });
        proxy.setTimeout(120000, () => proxy.destroy(new Error("Upstream timeout")));
        proxy.on("error", () => {
          if (!res.headersSent) res.writeHead(502);
          res.end();
        });
        req.on("aborted", () => proxy.destroy());
        res.on("close", () => {
          if (!res.writableFinished) proxy.destroy();
        });
        req.pipe(proxy);
        return;
      }
      if (!["GET", "HEAD"].includes(req.method)) return reject(405);
      let file = resolve(root, "." + relative);
      if (file !== root && !file.startsWith(root + sep)) return reject(404);
      if (relative === "/") file = resolve(root, "index.html");
      const type = contentTypes[extname(file)];
      if (!type) return reject(404);
      const info = await stat(file);
      if (!info.isFile()) return reject(404);
      res.setHeader("Content-Type", type);
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      if (extname(file) === ".js" || extname(file) === ".html") {
        const origin = config.publicOrigin ?? "http://127.0.0.1:" + config.port;
        const body = (await readFile(file, "utf8")).replaceAll(placeholderOrigin, origin);
        res.end(body);
      } else createReadStream(file).pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
  return server;
}

async function main() {
  const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const args = process.argv.slice(2);
  const stateIndex = args.indexOf("--state");
  const statePath = resolve(
    workspace,
    stateIndex >= 0 ? args[stateIndex + 1] : ".local/preview-hiba.json",
  );
  const config = JSON.parse(await readFile(statePath, "utf8"));
  config.dist = resolve(workspace, config.dist);
  config.pid = process.pid;
  // Public previews are visitor-only unless account access is explicitly enabled.
  config.readOnly = args.includes("--public") && !args.includes("--allow-accounts");
  config.requireSession = args.includes("--public") && args.includes("--allow-accounts");
  const server = createPreviewServer(config);
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(config.port, "127.0.0.1", resolveListen);
  });
  let stopTunnel = async () => {};
  const shutdown = async () => {
    await stopTunnel();
    server.close();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  if (args.includes("--public")) {
    const appRequire = createRequire(resolve(workspace, "apps/mobile/package.json"));
    const expoRequire = createRequire(appRequire.resolve("expo/package.json"));
    const cliRequire = createRequire(expoRequire.resolve("@expo/cli"));
    const tunnelModule = await import(pathToFileURL(cliRequire.resolve("@expo/ws-tunnel")).href);
    const tunnel = tunnelModule.default ?? tunnelModule;
    stopTunnel = tunnel.stopAsync;
    try {
      const publicUrl = await tunnel.startAsync({
        session: config.token.slice(0, 24),
        targetUrl: "http://127.0.0.1:" + config.port,
        onStatusChange: (status) => console.log("Preview connection: " + status),
      });
      config.publicOrigin = publicUrl.origin;
    } catch (error) {
      await shutdown();
      throw error;
    }
  }
  config.url =
    (config.publicOrigin ?? "http://127.0.0.1:" + config.port) + "/p/" + config.token + "/";
  await writeFile(statePath, JSON.stringify(config, null, 2) + "\n");
  console.log("Preview ready; expires at " + config.expiresAt);
  setTimeout(
    () => {
      void shutdown();
    },
    Math.max(0, Date.parse(config.expiresAt) - Date.now()),
  ).unref();
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
