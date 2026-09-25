// Session de mesure d'un run : assemble enregistreur, contrôleur de phases, détecteur de stalls, échantillonneur
// js_fps et export. Logique pure (horloges, minuteries, journal et HTTP injectés), testée par node:test ;
// l'écran React Native ne fait que lui transmettre les signaux d'expo-video et de la liste.
import { exportRun, markLine, type ExportResult, type ExportTransport } from "./exporter.ts";
import { JsFpsWindow } from "./jsFps.ts";
import { createMemoryRecorder } from "./recorder.ts";
import { RunController, type Scheduler } from "./runController.ts";
import { StallDetector, type PlayerStatus } from "./stallDetector.ts";
import type { ActivationCause, FeedEvent, RunHeader } from "./types.ts";

export interface SessionDeps {
  now(): number;
  wall(): number;
  scheduler: Scheduler;
  transport: ExportTransport;
  serverOrigin: string;
  /** Défilement manuel verrouillé (lecture continue, fin de run). */
  onScrollLock(locked: boolean): void;
  /** Appelé après l'export (réussi ou non). */
  onExported(result: ExportResult): void;
}

export class RunSession {
  readonly header: RunHeader;
  private readonly deps: SessionDeps;
  private readonly recorder: ReturnType<typeof createMemoryRecorder>;
  private readonly controller: RunController;
  private readonly stalls: StallDetector;
  private readonly js: JsFpsWindow;

  constructor(header: RunHeader, deps: SessionDeps) {
    this.header = header;
    this.deps = deps;
    const recorder = createMemoryRecorder(deps.now, deps.wall);
    this.recorder = recorder;
    this.stalls = new StallDetector({
      stallStart: (i) => recorder.stallStart(i),
      stallEnd: (i) => recorder.stallEnd(i),
    });
    this.js = new JsFpsWindow((s) => recorder.jsFps(s.fps, s.max_frame_gap_ms, s.window_ms));
    const mark = (what: string, detail: string) =>
      deps.transport.log(markLine(header.run_id, what, detail));
    this.controller = new RunController(
      header.scenario,
      {
        phaseStart: (phase) => {
          recorder.phaseStart(phase);
          mark("phase_start", phase);
          if (phase === "continuous_playback") deps.onScrollLock(true);
        },
        phaseEnd: (phase) => {
          recorder.phaseEnd(phase);
          mark("phase_end", phase);
          if (phase === "swipe") this.js.reset();
        },
        runEnd: () => {
          recorder.runEnd();
          mark("run_end", "");
        },
        ended: () => {
          void exportRun({
            serverOrigin: deps.serverOrigin,
            header,
            events: recorder.events,
            transport: deps.transport,
          }).then((result) => {
            mark("export", `${result.logged} lignes ; ${result.detail}`);
            deps.onExported(result);
          });
        },
      },
      deps.scheduler,
    );
  }

  get events(): readonly FeedEvent[] {
    return this.recorder.events;
  }

  get state() {
    return this.controller.state;
  }

  start(): void {
    this.recorder.sessionStart();
    this.deps.transport.log(markLine(this.header.run_id, "session_start", ""));
  }

  activation(index: number, cause: ActivationCause): void {
    this.recorder.itemActive(index, cause);
    this.stalls.activate(index);
    this.controller.activation(index, cause);
  }

  firstFrame(index: number, videoHeight?: number): void {
    this.recorder.firstFrame(index, videoHeight);
    this.stalls.firstFrame(index);
    this.controller.firstFrame(index);
  }

  status(index: number, status: PlayerStatus, error?: string): void {
    this.recorder.status(index, status);
    if (error !== undefined) this.recorder.error(error, false, index);
    this.stalls.status(index, status);
  }

  playing(index: number, playing: boolean): void {
    this.recorder.playing(index, playing);
  }

  /** Fin de vidéo : renvoie vrai si l'écran doit passer à l'élément suivant (auto_advance). */
  playToEnd(index: number): boolean {
    this.stalls.playToEnd(index);
    return this.controller.shouldAutoAdvance();
  }

  error(message: string, index?: number): void {
    this.recorder.error(message, false, index);
  }

  /** Rappel requestAnimationFrame : échantillonné en phase swipe seulement. */
  frame(t: number): void {
    if (this.controller.samplesJsFps) this.js.frame(t);
    else this.js.reset();
  }

  dispose(): void {
    this.controller.dispose();
  }
}
