// Export des mesures d'un run (contrat V1). Logique pure, testée par node:test ; les entrées/sorties sont
// injectées (journal, HTTP).
//
// Les événements restent en mémoire pendant la mesure (aucune écriture réseau ni journal en cours de run, pour ne
// pas perturber ce qui est mesuré). Après run_end :
// 1. export LOCAL, toujours : chaque ligne JSONL est écrite dans le journal de l'application
//    (« FEEDPOC|<run_id>|<n>/<total>|<json> », collecté par logcat sur Android, puis reconstitué par
//    `tools/parse-adb.mjs logcat-jsonl`) ;
// 2. envoi OPTIONNEL vers POST /metrics du serveur HLS de test du POC (tools/hls-server.mjs, jamais l'API
//    NestJS). Un échec d'envoi n'affecte ni le feed ni l'export local.
// Pendant le run, seuls quelques marqueurs de phase « FEEDPOC_MARK|<run_id>|… » sont écrits (synchronisation
// du scénario adb).
import type { FeedEvent, RunHeader } from "./types.ts";

export const LOG_TAG = "FEEDPOC";
export const MARK_TAG = "FEEDPOC_MARK";
/** Taille maximale d'un lot envoyé à POST /metrics (le serveur refuse au-delà de 1 Mio). */
export const MAX_BATCH_BYTES = 512 * 1024;

export function logcatLines(runId: string, records: readonly unknown[]): string[] {
  return records.map(
    (r, i) => `${LOG_TAG}|${runId}|${i + 1}/${records.length}|${JSON.stringify(r)}`,
  );
}

export function markLine(runId: string, what: string, detail: string): string {
  return `${MARK_TAG}|${runId}|${what}|${detail}`;
}

/** Lots successifs, dans l'ordre ; l'en-tête reste le premier enregistrement du premier lot. */
export function metricsBatches(
  records: readonly unknown[],
  maxBytes: number = MAX_BATCH_BYTES,
): unknown[][] {
  const batches: unknown[][] = [];
  let current: unknown[] = [];
  let size = 2;
  for (const r of records) {
    const bytes = JSON.stringify(r).length + 1;
    if (current.length > 0 && size + bytes > maxBytes) {
      batches.push(current);
      current = [];
      size = 2;
    }
    current.push(r);
    size += bytes;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export interface ExportTransport {
  log(line: string): void;
  /** Renvoie le statut HTTP. */
  post(url: string, body: string): Promise<number>;
}

export interface ExportResult {
  logged: number;
  posted: boolean;
  detail: string;
}

export async function exportRun(options: {
  serverOrigin: string;
  header: RunHeader;
  events: readonly FeedEvent[];
  transport: ExportTransport;
}): Promise<ExportResult> {
  const { serverOrigin, header, events, transport } = options;
  const records = [header, ...events];
  const lines = logcatLines(header.run_id, records);
  for (const line of lines) transport.log(line);
  const url = `${serverOrigin}/metrics?run_id=${encodeURIComponent(header.run_id)}`;
  try {
    for (const batch of metricsBatches(records)) {
      const status = await transport.post(url, JSON.stringify(batch));
      if (status !== 200) {
        return { logged: lines.length, posted: false, detail: `POST /metrics : HTTP ${status}` };
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      logged: lines.length,
      posted: false,
      detail: `POST /metrics indisponible : ${message}`,
    };
  }
  return { logged: lines.length, posted: true, detail: "POST /metrics : OK" };
}
