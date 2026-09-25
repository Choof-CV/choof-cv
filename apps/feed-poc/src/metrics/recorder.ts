// Enregistrement des mesures (contrat V1, src/metrics/types.ts). Aucun envoi pendant le run : les événements
// restent en mémoire, puis sont exportés après run_end (src/metrics/exporter.ts).
//
// Début d'un run : l'en-tête (RunHeader, src/metrics/runConfig.ts) puis session_start ; pas d'événement
// « run_start » séparé. Fin : run_end, émis en dernier (src/metrics/runController.ts).
import type { ActivationCause, FeedEvent, PhaseName, StatusEvent } from "./types.ts";

export interface FeedRecorder {
  sessionStart(): void;
  phaseStart(phase: PhaseName): void;
  phaseEnd(phase: PhaseName): void;
  itemActive(index: number, cause: ActivationCause): void;
  firstFrame(index: number, videoHeight?: number): void;
  status(index: number, status: StatusEvent["status"]): void;
  playing(index: number, playing: boolean): void;
  stallStart(index: number): void;
  stallEnd(index: number): void;
  jsFps(fps: number, maxFrameGapMs: number, windowMs: number): void;
  error(message: string, fatal: boolean, index?: number): void;
  runEnd(): void;
}

/** Enregistreur par défaut (mode libre, sans run) : n'émet rien. */
export const noopRecorder: FeedRecorder = {
  sessionStart: () => undefined,
  phaseStart: () => undefined,
  phaseEnd: () => undefined,
  itemActive: () => undefined,
  firstFrame: () => undefined,
  status: () => undefined,
  playing: () => undefined,
  stallStart: () => undefined,
  stallEnd: () => undefined,
  jsFps: () => undefined,
  error: () => undefined,
  runEnd: () => undefined,
};

/**
 * Enregistreur en mémoire : événements conformes au contrat V1 (horloge monotone `now`, horloge murale `wall`
 * pour les phases et run_end). Après run_end, plus aucun événement n'est accepté.
 */
export function createMemoryRecorder(
  now: () => number,
  wall: () => number,
): FeedRecorder & { readonly events: readonly FeedEvent[] } {
  const events: FeedEvent[] = [];
  let closed = false;
  const push = (event: FeedEvent) => {
    if (!closed) events.push(event);
  };
  return {
    events,
    sessionStart: () => push({ type: "session_start", t_ms: now() }),
    phaseStart: (phase) => push({ type: "phase_start", phase, t_ms: now(), wall_ms: wall() }),
    phaseEnd: (phase) => push({ type: "phase_end", phase, t_ms: now(), wall_ms: wall() }),
    itemActive: (index, cause) => push({ type: "item_active", index, cause, t_ms: now() }),
    firstFrame: (index, videoHeight) =>
      push(
        videoHeight === undefined
          ? { type: "first_frame", index, t_ms: now() }
          : { type: "first_frame", index, video_height: videoHeight, t_ms: now() },
      ),
    status: (index, status) => push({ type: "status", index, status, t_ms: now() }),
    playing: (index, playing) => push({ type: "playing", index, playing, t_ms: now() }),
    stallStart: (index) => push({ type: "stall_start", index, t_ms: now() }),
    stallEnd: (index) => push({ type: "stall_end", index, t_ms: now() }),
    jsFps: (fps, maxFrameGapMs, windowMs) =>
      push({
        type: "js_fps",
        fps,
        max_frame_gap_ms: maxFrameGapMs,
        window_ms: windowMs,
        t_ms: now(),
      }),
    error: (message, fatal, index) =>
      push(
        index === undefined
          ? { type: "error", message, fatal, t_ms: now() }
          : { type: "error", index, message, fatal, t_ms: now() },
      ),
    runEnd: () => {
      push({ type: "run_end", t_ms: now(), wall_ms: wall() });
      closed = true;
    },
  };
}
