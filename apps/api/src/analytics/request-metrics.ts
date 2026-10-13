import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import type pg from "pg";
import { finalize, tap } from "rxjs";
import { redactText } from "../common/errors/redaction.js";
import { DATABASE_POOL } from "../database/database.module.js";

/**
 * Délais et disponibilité (CDC §12.2, §14 « Technique ») : chaque requête est mesurée par l'API, agrégée en
 * mémoire par minute et par opération (`Controller.méthode`, jamais l'adresse ni un identifiant), puis écrite
 * dans la base toutes les 30 s avec un battement par minute. Mesure sans effet sur la requête.
 */

/** Bornes hautes des tranches de durée (ms) ; une tranche de plus compte les requêtes au-delà. */
export const HISTOGRAM_BOUNDS_MS = [100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000];
/** Cible du §12.2 : écrans courants en moins de deux secondes. */
export const TARGET_MS = 2000;
const FLUSH_INTERVAL_MS = 30_000;
/** Sondes de santé (supervision, relais local) : sans intérêt pour les délais des écrans, non comptées. */
const IGNORED_CONTROLLERS = new Set(["HealthController"]);

const STARTED = Symbol("choofcv.requestStarted");
type TimedRequest = Request & { [STARTED]?: number };

/** Note l'arrivée de la requête, avant les gardes (session, rôles) : leur durée compte dans le délai. */
export function markRequestStart(request: Request, _response: Response, next: NextFunction): void {
  (request as TimedRequest)[STARTED] = performance.now();
  next();
}

export type RequestKind = "standard" | "upload";

export interface RequestSample {
  at: Date;
  operation: string;
  kind: RequestKind;
  durationMs: number;
  serverError: boolean;
}

export interface MetricRow {
  bucket: string;
  operation: string;
  kind: RequestKind;
  requests: number;
  serverErrors: number;
  slowRequests: number;
  totalMs: number;
  maxMs: number;
  histogram: number[];
}

/** Tranche d'une durée dans `HISTOGRAM_BOUNDS_MS` (la dernière tranche compte tout ce qui dépasse). */
export function histogramSlot(durationMs: number): number {
  const slot = HISTOGRAM_BOUNDS_MS.findIndex((bound) => durationMs <= bound);
  return slot === -1 ? HISTOGRAM_BOUNDS_MS.length : slot;
}

/**
 * Centile estimé d'après les tranches : borne haute de la tranche qui atteint le rang voulu (la mesure exacte
 * n'est pas conservée). Au-delà de la dernière borne : la durée maximale observée.
 */
export function percentileFromHistogram(
  histogram: readonly number[],
  quantile: number,
  maxMs: number,
): number | null {
  const total = histogram.reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  const rank = Math.ceil(total * quantile);
  let seen = 0;
  for (const [slot, count] of histogram.entries()) {
    seen += count;
    if (seen >= rank) return HISTOGRAM_BOUNDS_MS[slot] ?? maxMs;
  }
  return maxMs;
}

/** Envoi de fichier (multipart ou morceau binaire) : hors cible de 2 s (§12.2 « hors traitement vidéo »). */
export function requestKind(contentType: string | undefined): RequestKind {
  const type = (contentType ?? "").split(";")[0]?.trim().toLowerCase();
  return type === "multipart/form-data" || type === "application/octet-stream"
    ? "upload"
    : "standard";
}

/** Agrégation en mémoire, vidée à chaque écriture. */
export class RequestMetricsBuffer {
  private readonly rows = new Map<string, MetricRow>();

  add(sample: RequestSample): void {
    const minute = new Date(Math.floor(sample.at.getTime() / 60_000) * 60_000).toISOString();
    const key = `${minute}|${sample.operation}|${sample.kind}`;
    let row = this.rows.get(key);
    if (row === undefined) {
      row = {
        bucket: minute,
        operation: sample.operation,
        kind: sample.kind,
        requests: 0,
        serverErrors: 0,
        slowRequests: 0,
        totalMs: 0,
        maxMs: 0,
        histogram: Array.from({ length: HISTOGRAM_BOUNDS_MS.length + 1 }, () => 0),
      };
      this.rows.set(key, row);
    }
    const duration = Math.max(0, Math.round(sample.durationMs));
    row.requests += 1;
    if (sample.serverError) row.serverErrors += 1;
    if (duration > TARGET_MS) row.slowRequests += 1;
    row.totalMs += duration;
    row.maxMs = Math.max(row.maxMs, duration);
    row.histogram[histogramSlot(duration)] = (row.histogram[histogramSlot(duration)] ?? 0) + 1;
  }

  /** Rend les lignes accumulées et vide le tampon. */
  drain(): MetricRow[] {
    const rows = [...this.rows.values()];
    this.rows.clear();
    return rows;
  }
}

const OPERATION_PATTERN = /^[A-Za-z.:_-]{1,128}$/;

@Injectable()
export class RequestMetricsStore implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RequestMetricsStore.name);
  private readonly buffer = new RequestMetricsBuffer();
  private timer: NodeJS.Timeout | undefined;
  private writing: Promise<void> = Promise.resolve();

  constructor(@Inject(DATABASE_POOL) private readonly pool: pg.Pool) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
    this.timer.unref();
    void this.flush();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.flush();
  }

  record(sample: RequestSample): void {
    if (OPERATION_PATTERN.test(sample.operation)) this.buffer.add(sample);
  }

  /** Écrit le battement de la minute et les mesures accumulées ; une base indisponible perd ces mesures. */
  flush(): Promise<void> {
    const rows = this.buffer.drain();
    this.writing = this.writing.then(() =>
      this.write(rows).catch((error: unknown) => {
        // Jamais via reportError : une base indisponible ne doit pas produire une boucle de signalements.
        this.logger.warn(
          `mesure des délais non enregistrée (${error instanceof Error ? redactText(error.message) : "erreur"})`,
        );
      }),
    );
    return this.writing;
  }

  private async write(rows: MetricRow[]): Promise<void> {
    await this.pool.query(
      "INSERT INTO api_heartbeats (minute) VALUES (date_trunc('minute', now())) ON CONFLICT DO NOTHING",
    );
    if (rows.length === 0) return;
    await this.pool.query(
      `INSERT INTO api_request_metrics
         (bucket, operation, kind, requests, server_errors, slow_requests, total_ms, max_ms, histogram)
       SELECT r.bucket, r.operation, r.kind, r.requests, r.server_errors, r.slow_requests, r.total_ms, r.max_ms,
              ARRAY(SELECT jsonb_array_elements_text(r.histogram)::int)
       FROM jsonb_to_recordset($1::jsonb) AS r(bucket timestamptz, operation text, kind text, requests int,
         server_errors int, slow_requests int, total_ms bigint, max_ms int, histogram jsonb)
       ON CONFLICT (bucket, operation, kind) DO UPDATE SET
         requests = api_request_metrics.requests + EXCLUDED.requests,
         server_errors = api_request_metrics.server_errors + EXCLUDED.server_errors,
         slow_requests = api_request_metrics.slow_requests + EXCLUDED.slow_requests,
         total_ms = api_request_metrics.total_ms + EXCLUDED.total_ms,
         max_ms = greatest(api_request_metrics.max_ms, EXCLUDED.max_ms),
         histogram = ARRAY(
           SELECT a + b FROM unnest(api_request_metrics.histogram, EXCLUDED.histogram) WITH ORDINALITY AS u(a, b, i)
           ORDER BY i)`,
      [
        JSON.stringify(
          rows.map((row) => ({
            bucket: row.bucket,
            operation: row.operation,
            kind: row.kind,
            requests: row.requests,
            server_errors: row.serverErrors,
            slow_requests: row.slowRequests,
            total_ms: row.totalMs,
            max_ms: row.maxMs,
            histogram: row.histogram,
          })),
        ),
      ],
    );
  }
}

/** Mesure la durée de traitement de chaque requête (jusqu'au début de la réponse pour un flux vidéo). */
@Injectable()
export class RequestTimingInterceptor implements NestInterceptor {
  constructor(@Inject(RequestMetricsStore) private readonly store: RequestMetricsStore) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== "http" || IGNORED_CONTROLLERS.has(context.getClass().name))
      return next.handle();
    const request = context.switchToHttp().getRequest<TimedRequest>();
    const started = request[STARTED] ?? performance.now();
    const at = new Date();
    const operation = `${context.getClass().name}.${context.getHandler().name}`;
    const kind = requestKind(request.headers["content-type"]);
    let serverError = false;
    return next.handle().pipe(
      tap({
        error: (error: unknown) => {
          serverError = !(error instanceof HttpException) || error.getStatus() >= 500;
        },
      }),
      finalize(() => {
        try {
          this.store.record({
            at,
            operation,
            kind,
            durationMs: performance.now() - started,
            serverError,
          });
        } catch {
          /* La mesure ne modifie jamais le résultat d'une requête. */
        }
      }),
    );
  }
}

/** Mesures d'une opération sur la période (somme des minutes). */
export interface OperationTotals {
  operation: string;
  kind: RequestKind;
  requests: number;
  serverErrors: number;
  slowRequests: number;
  totalMs: number;
  maxMs: number;
  histogram: number[];
}

export interface ResponseTimesSummary {
  requestsLast7Days: number;
  medianMs: number | null;
  p95Ms: number | null;
  over2sRate: number | null;
  serverErrorRate: number | null;
  uploadsLast7Days: number;
  uploadP95Ms: number | null;
  slowestOperations: {
    operation: string;
    requests: number;
    averageMs: number;
    p95Ms: number;
    over2sRate: number;
  }[];
}

/** Nombre minimal de requêtes pour classer une opération parmi les plus lentes (évite un cas isolé). */
const SLOWEST_MIN_REQUESTS = 10;
const rate = (part: number, total: number) =>
  total === 0 ? null : Math.round((part / total) * 10_000) / 10_000;

function merge(rows: readonly OperationTotals[]) {
  const histogram = Array.from({ length: HISTOGRAM_BOUNDS_MS.length + 1 }, () => 0);
  let requests = 0;
  let serverErrors = 0;
  let slowRequests = 0;
  let maxMs = 0;
  for (const row of rows) {
    requests += row.requests;
    serverErrors += row.serverErrors;
    slowRequests += row.slowRequests;
    maxMs = Math.max(maxMs, row.maxMs);
    row.histogram.forEach((count, slot) => (histogram[slot] = (histogram[slot] ?? 0) + count));
  }
  return { requests, serverErrors, slowRequests, maxMs, histogram };
}

/** Indicateurs du §12.2 et du §14 : délais des requêtes courantes (hors envois de fichiers), à part les envois. */
export function summarizeResponseTimes(rows: readonly OperationTotals[]): ResponseTimesSummary {
  const standard = rows.filter((row) => row.kind === "standard");
  const all = merge(standard);
  const uploads = merge(rows.filter((row) => row.kind === "upload"));
  const slowestOperations = standard
    .filter((row) => row.requests >= SLOWEST_MIN_REQUESTS)
    .map((row) => ({
      operation: row.operation,
      requests: row.requests,
      averageMs: Math.round(row.totalMs / row.requests),
      p95Ms: percentileFromHistogram(row.histogram, 0.95, row.maxMs) ?? row.maxMs,
      over2sRate: rate(row.slowRequests, row.requests) ?? 0,
    }))
    .sort((a, b) => b.p95Ms - a.p95Ms || b.averageMs - a.averageMs)
    .slice(0, 5);
  return {
    requestsLast7Days: all.requests,
    medianMs: percentileFromHistogram(all.histogram, 0.5, all.maxMs),
    p95Ms: percentileFromHistogram(all.histogram, 0.95, all.maxMs),
    over2sRate: rate(all.slowRequests, all.requests),
    serverErrorRate: rate(all.serverErrors, all.requests),
    uploadsLast7Days: uploads.requests,
    uploadP95Ms: percentileFromHistogram(uploads.histogram, 0.95, uploads.maxMs),
    slowestOperations,
  };
}
