import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createAdminApi, itemSchema, listSchema, queryPath } from "../src/api.ts";
import {
  adminUserSchema,
  companiesQuerySchema,
  referentialImportRowSchema,
  settingsSchema,
} from "../src/contracts.ts";
import {
  describeImportError,
  parseCsv,
  rowsFromCsv,
  templateCsv,
} from "../src/referentialImport.ts";
import { allowedActions, canAccess, RESOURCES } from "../src/resources.ts";
import { Details, Fields } from "../src/ui.tsx";
import { settingPayload } from "../src/Settings.tsx";
import { referentialPayload } from "../src/Referentials.tsx";
import { routeFromHash } from "../src/App.tsx";
import { localDate } from "../src/Content.tsx";
import { CampaignMedia } from "../src/ResourceScreen.tsx";

// Synthetic test-only responses. No application fallback/seed or production data.
const id = "11111111-1111-4111-8111-111111111111";
const user = {
  id,
  role: "ADMIN",
  email: "staff@example.test",
  phone: null,
  createdAt: "2026-10-05T10:00:00Z",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("staff authentication and private transport", () => {
  it("verifies staff with auth/me and keeps bearer token in headers only", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        json({ session: { token: "test-only-token", expiresAt: "2026-10-06T10:00:00Z" }, user }),
      )
      .mockResolvedValueOnce(json({ user }));
    const api = createAdminApi("http://localhost:4173", { fetch: fetcher });
    expect((await api.login("staff@example.test", "test-password")).user.role).toBe("ADMIN");
    expect(fetcher.mock.calls[1]?.[0]).toBe("http://localhost:4173/v1/auth/me");
    expect(fetcher.mock.calls[1]?.[1]?.headers).toMatchObject({
      Authorization: "Bearer test-only-token",
    });
    expect(String(fetcher.mock.calls[1]?.[0])).not.toContain("test-only-token");
  });
  it("rejects candidate accounts and revokes their login session", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        json({
          session: { token: "test-only-token", expiresAt: "2026-10-06T10:00:00Z" },
          user: { ...user, role: "CANDIDATE" },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(
      createAdminApi("http://localhost", { fetch: fetcher }).login(
        "candidate@example.test",
        "test-password",
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(fetcher.mock.calls[1]?.[0]).toBe("http://localhost/v1/auth/logout");
  });
  it("clears expired sessions but does not treat role denial as expiry", async () => {
    const unauthorized = vi.fn();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ code: "UNAUTHORIZED", status: 401 }, 401))
      .mockResolvedValueOnce(json({ code: "FORBIDDEN", status: 403 }, 403));
    const api = createAdminApi("http://localhost", { fetch: fetcher, unauthorized });
    await expect(api.get("/v1/admin/settings", settingsSchema, "test-token")).rejects.toMatchObject(
      { status: 401 },
    );
    await expect(api.get("/v1/admin/settings", settingsSchema, "test-token")).rejects.toMatchObject(
      { status: 403 },
    );
    expect(unauthorized).toHaveBeenCalledTimes(1);
  });
  it("fails closed on malformed successful responses", async () => {
    const api = createAdminApi("http://localhost", {
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(json({ user: { id, role: "ADMIN", password: "do-not-render" } })),
    });
    await expect(
      api.get("/v1/admin/users/id", itemSchema("user", adminUserSchema), "test-token"),
    ).rejects.toThrow("contrat");
  });
  it("fetches private media with bearer header, cancellation and no cache", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("media", { headers: { "Content-Type": "video/mp4" } }));
    const signal = new AbortController().signal;
    await createAdminApi("http://localhost", { fetch: fetcher }).media(
      `/v1/admin/video-cvs/${id}/video`,
      "test-token",
      signal,
    );
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      headers: { Authorization: "Bearer test-token" },
      cache: "no-store",
      signal,
    });
    expect(String(fetcher.mock.calls[0]?.[0])).not.toContain("test-token");
  });
});
describe("authorization, contracts and state constraints", () => {
  it("restricts moderator routes including direct navigation", () => {
    for (const page of [
      "users",
      "companies",
      "settings",
      "content",
      "referentials",
      "data-requests",
    ])
      expect(canAccess("MODERATOR", page)).toBe(false);
    for (const page of ["dashboard", "video-cvs", "reports", "jobs", "skill-proposals", "staff"])
      expect(canAccess("MODERATOR", page)).toBe(true);
    expect(canAccess("ADMIN", "not-a-route")).toBe(false);
    expect(canAccess("MODERATOR", "speed-meeting-moderation")).toBe(true);
  });
  it("does not offer self/admin suspension or terminal-state moderation", () => {
    expect(allowedActions("users", { id, role: "RECRUITER", status: "ACTIVE" }, id)).toEqual([]);
    expect(allowedActions("users", { id, role: "ADMIN", status: "ACTIVE" }, "other")).toEqual([]);
    expect(allowedActions("video-cvs", { status: "REFUSED" }, id)).toEqual([]);
    // Fil public sans compte (D-067) : retrait motivé tant qu'il n'est pas retiré, sinon levée du retrait.
    expect(
      allowedActions(
        "video-cvs",
        { status: "PUBLISHED", publicListing: { blockedReason: null } },
        id,
      ),
    ).toEqual(["approve", "refuse", "public-listing/remove"]);
    expect(
      allowedActions(
        "video-cvs",
        { status: "REFUSED", publicListing: { blockedReason: "Motif" } },
        id,
      ),
    ).toEqual(["public-listing/restore"]);
    expect(allowedActions("reports", { status: "RESOLVED" }, id)).toEqual([]);
    expect(allowedActions("data-requests", { kind: "EXPORT", status: "COMPLETED" }, id)).toEqual(
      [],
    );
    expect(
      allowedActions("users", { id, role: "CANDIDATE", status: "SUSPENDED" }, "other"),
    ).toEqual(["reactivate"]);
    expect(allowedActions("users", { id, role: "ADMIN", status: "SUSPENDED" }, "other")).toEqual([
      "reactivate",
    ]);
  });
  it("company filter choices match the existing API enumeration", () => {
    const choices =
      RESOURCES.find((r) => r.id === "companies")?.filters.find(
        (f) => f.name === "verificationStatus",
      )?.options ?? [];
    for (const value of choices.filter(Boolean))
      expect(companiesQuerySchema.safeParse({ verificationStatus: value }).success).toBe(true);
  });
  it("encodes cursors/search safely and rejects malformed page shapes", () => {
    expect(queryPath("/v1/admin/users", { q: "a&role=ADMIN", cursor: "a/b+=", empty: "" })).toBe(
      "/v1/admin/users?q=a%26role%3DADMIN&cursor=a%2Fb%2B%3D",
    );
    expect(() => listSchema(adminUserSchema).parse({ items: [], nextCursor: 42 })).toThrow();
    expect(listSchema(adminUserSchema).parse({ items: [], nextCursor: "opaque" }).nextCursor).toBe(
      "opaque",
    );
  });
  it("preserves null settings and rejects inverted video bounds", () => {
    const values = {
      "videoCv.minDurationSeconds": "30",
      "videoCv.maxDurationSeconds": "90",
      "messaging.maxMessagesPerMinute": "20",
      "messaging.maxUnansweredMessages": "5",
      "messaging.maxNewConversationsPerDay": "20",
      "messaging.maxReportsPerDay": "20",
      "recruiter.unverifiedMaxOpenOffers": "",
      "recruiter.dailyInvitationLimit": "20",
      "app.minVersionIos": "",
      "app.minVersionAndroid": "1.2.3",
    };
    expect(settingPayload(values).recruiter.unverifiedMaxOpenOffers).toBeNull();
    expect(settingPayload(values).app).toEqual({ minVersionIos: null, minVersionAndroid: "1.2.3" });
    expect(() => settingPayload({ ...values, "videoCv.maxDurationSeconds": "10" })).toThrow();
  });
  it("reference updates never mutate stable codes and require supplied Arabic", () => {
    const values = {
      code: "ATTEMPT_TO_CHANGE",
      labelFr: "Approved test label",
      labelAr: "supplied test label",
      isActive: false,
      sortOrder: "2",
    };
    expect(referentialPayload("sectors", values, false)).not.toHaveProperty("code");
    expect(() => referentialPayload("sectors", { ...values, labelAr: "" }, true)).toThrow();
  });
  it("parses linked company routes and local banner times correctly", () => {
    expect(routeFromHash(`#/jobs?companyId=${id}`)).toEqual({
      page: "jobs",
      companyId: id,
      targetId: "",
    });
    expect(routeFromHash("").page).toBe("dashboard");
    const instant = "2026-10-05T12:34:00Z";
    expect(new Date(localDate(instant)).toISOString()).toBe(instant.replace("00Z", "00.000Z"));
  });
});
describe("referential import file (Excel CSV)", () => {
  it("the downloadable template reads back as valid import rows (BOM, « ; », French decimals, synonyms)", () => {
    const cities = rowsFromCsv("cities", templateCsv("cities"));
    expect(cities.problems).toEqual([]);
    expect(cities.rows).toEqual([
      {
        code: "CASABLANCA",
        labelFr: "Casablanca",
        labelAr: "الدار البيضاء",
        sortOrder: 1,
        isActive: true,
        regionCode: "R_CASA_SETTAT",
        latitude: 33.5731,
        longitude: -7.5898,
      },
    ]);
    const occupations = rowsFromCsv("occupations", templateCsv("occupations"));
    expect(occupations.rows[1]).toMatchObject({
      parentCode: "F_COMMERCE",
      synonymsFr: ["Commercial", "Délégué commercial"],
    });
    expect(occupations.rows[0]).not.toHaveProperty("parentCode");
    for (const row of [...cities.rows, ...occupations.rows])
      expect(referentialImportRowSchema.safeParse(row).success).toBe(true);
  });
  it("reads comma files, quoted fields and accented headers; reports unknown columns and bad values", () => {
    const csv =
      'Code,Libellé FR,libelle_ar,actif,ordre\nF1,"Commerce, vente",تجارة,peut-être,1.5\n\n';
    const parsed = rowsFromCsv("sectors", csv);
    expect(parsed.rows).toEqual([{ code: "F1", labelFr: "Commerce, vente", labelAr: "تجارة" }]);
    expect(parsed.problems).toEqual([
      { line: 2, message: "« actif » : oui ou non attendu." },
      { line: 2, message: "« ordre » : nombre attendu." },
    ]);
    expect(rowsFromCsv("sectors", "code;libelle_fr;libelle_ar;latitude\n").problems).toEqual([
      { line: 1, message: "Colonne inconnue pour ce référentiel : « latitude »." },
      { line: 2, message: "Aucune ligne de données." },
    ]);
    expect(parseCsv('a;"b ""c""\nd";e\r\nf;g;h')).toEqual([
      ["a", 'b "c"\nd', "e"],
      ["f", "g", "h"],
    ]);
    expect(describeImportError({ row: 3, path: "parentCode", code: "unknown" })).toBe(
      "Ligne 5 · code_famille : code inconnu",
    );
  });
});
describe("accessible and safe rendering", () => {
  it("campaign moderation states plainly when an announcement has no media", () => {
    const html = renderToStaticMarkup(
      <CampaignMedia campaign={{ id, media: { image: null, video: null } }} />,
    );
    expect(html).toContain("Annonce sans image ni vidéo.");
  });
  it("labels form fields and preserves false/zero values", () => {
    const html = renderToStaticMarkup(
      <Fields
        fields={[
          { name: "limit", label: "Limite", type: "number", required: true },
          { name: "active", label: "Actif", type: "checkbox" },
        ]}
        initial={{ limit: 0, active: false }}
      />,
    );
    expect(html).toContain("<label");
    expect(html).toContain('value="0"');
    expect(html).not.toContain("checked");
  });
  it("escapes reported HTML and masks secrets without modifying evidence", () => {
    const evidence = {
      body: "<script>alert(1)</script> token=private-value",
      sessionToken: "private-token",
      visioUrl: "https://example.test/room?token=private-room-token",
      category: "SPAM",
    };
    const html = renderToStaticMarkup(<Details value={evidence} evidence />);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("private-value");
    expect(html).not.toContain("private-token");
    expect(html).not.toContain("private-room-token");
    expect(html).toContain("&lt;script&gt;");
    expect(evidence.sessionToken).toBe("private-token");
  });
});
