import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, it } from "node:test";
import { createApiClient } from "../api/client.ts";
import { createTeamApi, isTeamOverview, isTeamShare, describeTeamError } from "./teamApi.ts";

const invitation = {
  id: "invitation",
  email: "rh@choofcv.example",
  companyName: "Test",
  status: "PENDING",
  createdAt: "2026-10-13T08:00:00Z",
  expiresAt: "2026-10-20T08:00:00Z",
  delivery: "SENT",
};
let server: Server;
let baseUrl: string;
const calls: { method: string; url: string; token: string | undefined; body: string }[] = [];
before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      calls.push({
        method: req.method ?? "",
        url: req.url ?? "",
        token: req.headers.authorization,
        body,
      });
      if (req.headers.authorization === "Bearer expired") {
        res.writeHead(401, { "content-type": "application/problem+json" });
        res.end(JSON.stringify({ code: "UNAUTHORIZED", status: 401 }));
        return;
      }
      if (req.method === "DELETE") {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify(
          req.url?.endsWith("/team")
            ? { team: null, received: [invitation] }
            : req.url?.includes("/team/shares")
              ? { items: [], nextCursor: null }
              : req.url?.endsWith("/share")
                ? { shared: true }
                : { invitation },
        ),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
});
after(() => server.close());
it("uses authenticated team routes, normalizes the recipient and encodes identifiers/cursors", async () => {
  const api = createTeamApi(createApiClient({ baseUrl }));
  assert.equal((await api.overview("session")).ok, true);
  assert.equal((await api.invite("session", " RH@CHOOFCV.EXAMPLE ", "ar")).ok, true);
  await api.accept("session", "inv/id");
  await api.decline("session", "inv/id");
  await api.resend("session", "inv/id");
  await api.revoke("session", "inv/id");
  assert.equal((await api.share("session", "video/id", " Note ")).ok, true);
  await api.shares("session", "next + page");
  await api.unshare("session", "share/id");
  assert.deepEqual(
    calls.map((c) => c.method + " " + c.url),
    [
      "GET /v1/recruiter/team",
      "POST /v1/recruiter/team/invitations",
      "POST /v1/recruiter/team/invitations/inv%2Fid/accept",
      "POST /v1/recruiter/team/invitations/inv%2Fid/decline",
      "POST /v1/recruiter/team/invitations/inv%2Fid/resend",
      "DELETE /v1/recruiter/team/invitations/inv%2Fid",
      "POST /v1/recruiter/candidates/video%2Fid/share",
      "GET /v1/recruiter/team/shares?limit=20&cursor=next%20%2B%20page",
      "DELETE /v1/recruiter/team/shares/share%2Fid",
    ],
  );
  assert.ok(calls.every((c) => c.token === "Bearer session"));
  assert.deepEqual(JSON.parse(calls[1]?.body ?? "{}"), {
    email: "rh@choofcv.example",
    language: "ar",
  });
  assert.deepEqual(JSON.parse(calls[6]?.body ?? "{}"), { note: "Note" });
  assert.ok(calls.every((c) => !c.body.includes("companyId") && !c.body.includes("userId")));
});
it("rejects malformed responses and preserves session-expiry handling", async () => {
  assert.equal(isTeamOverview({ team: null, received: [invitation] }), true);
  assert.equal(
    isTeamOverview({
      team: { companyName: "Test", role: "ADMIN", members: [], invitations: [] },
      received: [],
    }),
    false,
  );
  assert.equal(
    isTeamOverview({ team: null, received: [{ ...invitation, delivery: "UNKNOWN" }] }),
    false,
  );
  assert.equal(
    isTeamShare({
      id: "x",
      candidate: { id: "video" },
      note: null,
      sharedBy: "Test",
      sharedAt: "now",
      canRemove: true,
    }),
    false,
  );
  const result = await createTeamApi(createApiClient({ baseUrl })).overview("expired");
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(describeTeamError(result.error).sessionExpired, true);
  assert.equal(
    describeTeamError({
      kind: "http",
      status: 409,
      problem: {
        type: "x",
        title: "x",
        status: 409,
        code: "CONFLICT",
        errors: [{ path: "team", code: "closed" }],
      },
    }).key,
    "team.errors.closed",
  );
});
