// Contrôleur des phases d'un run (contrat V1, docs/poc/feed-perf.md §4.6). Logique pure, testée par node:test.
//
// launch ──(1re image de l'élément initial)──▶ swipe ──(interval_ms après le N-ième swipe)──▶
// continuous_playback ──(continuous_s)──▶ ended (phase_end, puis run_end)
//
// - Seules les activations « swipe » pendant la phase swipe comptent comme swipes.
// - L'avance automatique (auto_advance) n'est autorisée qu'en phase continuous_playback ; le défilement manuel y
//   est désactivé par l'écran : un auto_advance ne peut donc pas être compté comme un swipe utilisateur.
import type { ActivationCause, PhaseName } from "./types.ts";

export type RunState = "launch" | "swipe" | "continuous_playback" | "ended";

export interface Scheduler {
  /** Exécute `fn` après `ms` millisecondes ; renvoie une fonction d'annulation. */
  after(ms: number, fn: () => void): () => void;
}

export interface RunControllerHooks {
  phaseStart(phase: PhaseName): void;
  phaseEnd(phase: PhaseName): void;
  runEnd(): void;
  /** Appelé une fois, après run_end (export des mesures). */
  ended(): void;
}

export class RunController {
  private current: RunState = "launch";
  private swipes = 0;
  private initialIndex: number | null = null;
  private cancel: (() => void) | null = null;
  private readonly scenario: { swipes: number; interval_ms: number; continuous_s: number };
  private readonly hooks: RunControllerHooks;
  private readonly scheduler: Scheduler;

  constructor(
    scenario: { swipes: number; interval_ms: number; continuous_s: number },
    hooks: RunControllerHooks,
    scheduler: Scheduler,
  ) {
    this.scenario = scenario;
    this.hooks = hooks;
    this.scheduler = scheduler;
  }

  get state(): RunState {
    return this.current;
  }

  /** Défilement manuel autorisé (interdit pendant la lecture continue et après la fin du run). */
  get allowsUserScroll(): boolean {
    return this.current === "launch" || this.current === "swipe";
  }

  /** Échantillonnage js_fps et gfxinfo : phase swipe uniquement. */
  get samplesJsFps(): boolean {
    return this.current === "swipe";
  }

  activation(index: number, cause: ActivationCause): void {
    if (cause === "initial" && this.initialIndex === null) {
      this.initialIndex = index;
      return;
    }
    if (this.current === "swipe" && cause === "swipe") {
      this.swipes += 1;
      if (this.swipes === this.scenario.swipes) {
        this.schedule(this.scenario.interval_ms, () => this.endSwipe());
      }
    }
  }

  firstFrame(index: number): void {
    if (this.current === "launch" && index === this.initialIndex) {
      this.current = "swipe";
      this.hooks.phaseStart("swipe");
    }
  }

  /** Vrai si la fin de la vidéo active doit déclencher un auto_advance. */
  shouldAutoAdvance(): boolean {
    return this.current === "continuous_playback";
  }

  dispose(): void {
    this.cancel?.();
    this.cancel = null;
  }

  private schedule(ms: number, fn: () => void): void {
    this.cancel?.();
    this.cancel = this.scheduler.after(ms, fn);
  }

  private endSwipe(): void {
    this.hooks.phaseEnd("swipe");
    this.hooks.phaseStart("continuous_playback");
    this.current = "continuous_playback";
    this.schedule(this.scenario.continuous_s * 1000, () => this.endContinuous());
  }

  private endContinuous(): void {
    this.cancel = null;
    this.hooks.phaseEnd("continuous_playback");
    this.current = "ended";
    this.hooks.runEnd();
    this.hooks.ended();
  }
}
