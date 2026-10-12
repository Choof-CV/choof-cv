import { describe, expect, it } from "vitest";
import {
  HISTOGRAM_BOUNDS_MS,
  histogramSlot,
  percentileFromHistogram,
  RequestMetricsBuffer,
  requestKind,
  summarizeResponseTimes,
  type OperationTotals,
} from "../src/analytics/request-metrics.js";

// Délais (CDC §12.2 « moins de deux secondes », §14 « Technique : délais, disponibilité »).

const slots = HISTOGRAM_BOUNDS_MS.length + 1;
const histogram = (counts: Record<number, number>) =>
  Array.from({ length: slots }, (_, slot) => counts[slot] ?? 0);

describe("tranches de durée", () => {
  it("borne haute incluse ; au-delà de 10 s : dernière tranche", () => {
    expect(histogramSlot(0)).toBe(0);
    expect(histogramSlot(100)).toBe(0);
    expect(histogramSlot(101)).toBe(1);
    expect(histogramSlot(2000)).toBe(7);
    expect(histogramSlot(2001)).toBe(8);
    expect(histogramSlot(60_000)).toBe(slots - 1);
  });

  it("centile : borne de la tranche qui atteint le rang ; dernière tranche : durée maximale", () => {
    expect(percentileFromHistogram(histogram({}), 0.5, 0)).toBeNull();
    // 90 requêtes ≤ 100 ms, 10 entre 1,5 et 2 s.
    const h = histogram({ 0: 90, 7: 10 });
    expect(percentileFromHistogram(h, 0.5, 1900)).toBe(100);
    expect(percentileFromHistogram(h, 0.95, 1900)).toBe(2000);
    expect(percentileFromHistogram(histogram({ [slots - 1]: 1 }), 0.95, 42_000)).toBe(42_000);
  });
});

describe("nature de la requête", () => {
  it("envoi de fichier (multipart ou morceau binaire) compté à part", () => {
    expect(requestKind("multipart/form-data; boundary=x")).toBe("upload");
    expect(requestKind("application/octet-stream")).toBe("upload");
    expect(requestKind("application/json")).toBe("standard");
    expect(requestKind(undefined)).toBe("standard");
  });
});

describe("agrégation par minute", () => {
  it("additionne requêtes, erreurs serveur, requêtes lentes et tranches", () => {
    const buffer = new RequestMetricsBuffer();
    const at = new Date("2026-10-12T10:15:42.123Z");
    const base = { at, operation: "JobsController.list", kind: "standard" as const };
    buffer.add({ ...base, durationMs: 80, serverError: false });
    buffer.add({ ...base, durationMs: 2500, serverError: true });
    buffer.add({
      ...base,
      at: new Date("2026-10-12T10:16:01Z"),
      durationMs: 10,
      serverError: false,
    });
    const rows = buffer.drain();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      bucket: "2026-10-12T10:15:00.000Z",
      operation: "JobsController.list",
      kind: "standard",
      requests: 2,
      serverErrors: 1,
      slowRequests: 1,
      totalMs: 2580,
      maxMs: 2500,
      histogram: histogram({ 0: 1, 8: 1 }),
    });
    expect(buffer.drain()).toEqual([]);
  });
});

describe("résumé du tableau de bord", () => {
  const row = (operation: string, kind: "standard" | "upload", counts: Record<number, number>) => {
    const h = histogram(counts);
    const requests = h.reduce((a, b) => a + b, 0);
    return {
      operation,
      kind,
      requests,
      serverErrors: 0,
      slowRequests: h.slice(8).reduce((a, b) => a + b, 0),
      totalMs: requests * 150,
      maxMs: 4000,
      histogram: h,
    } satisfies OperationTotals;
  };

  it("délais des requêtes courantes, envois de fichiers à part, opérations les plus lentes", () => {
    const summary = summarizeResponseTimes([
      row("JobsController.list", "standard", { 0: 95, 1: 5 }),
      row("DiscoveryController.feed", "standard", { 2: 15, 9: 5 }),
      row("RareController.once", "standard", { 10: 2 }),
      row("VideoController.create", "upload", { [slots - 1]: 4 }),
    ]);
    expect(summary).toMatchObject({
      requestsLast7Days: 122,
      medianMs: 100,
      p95Ms: 5000,
      uploadsLast7Days: 4,
      uploadP95Ms: 4000,
      serverErrorRate: 0,
    });
    expect(summary.over2sRate).toBeCloseTo(7 / 122, 4);
    // Moins de 10 requêtes : non classée.
    expect(summary.slowestOperations.map((o) => o.operation)).toEqual([
      "DiscoveryController.feed",
      "JobsController.list",
    ]);
    expect(summary.slowestOperations[0]).toMatchObject({ p95Ms: 5000, over2sRate: 0.25 });
  });

  it("aucune mesure : valeurs nulles, sans estimation", () => {
    expect(summarizeResponseTimes([])).toEqual({
      requestsLast7Days: 0,
      medianMs: null,
      p95Ms: null,
      over2sRate: null,
      serverErrorRate: null,
      uploadsLast7Days: 0,
      uploadP95Ms: null,
      slowestOperations: [],
    });
  });
});
