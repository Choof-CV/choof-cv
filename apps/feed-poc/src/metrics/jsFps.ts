// Échantillonneur js_fps (contrat V1). Logique pure, testée par node:test.
//
// Définition : l'écran appelle `frame(t)` à chaque rappel requestAnimationFrame du fil JavaScript (fréquence
// d'échantillonnage = celle des rappels, au plus la fréquence d'affichage), pendant la phase swipe uniquement.
// Toutes les JS_FPS_WINDOW_MS (1 s), un échantillon est émis :
//   fps = images comptées × 1000 / durée réelle de la fenêtre ; max_frame_gap_ms = plus long intervalle entre
//   deux rappels (un gel du fil JavaScript y apparaît dès le rappel suivant) ; window_ms = durée réelle.
// Une fenêtre inachevée (fin de phase) est abandonnée, jamais extrapolée. Médiane et p10 sont calculés par
// l'analyseur sur les échantillons de la phase swipe ; sans échantillon : « missing », jamais une valeur.
// Cette mesure concerne le fil JavaScript, PAS le débit d'images natif (fil UI : gfxinfo).

export const JS_FPS_WINDOW_MS = 1000;

export interface JsFpsSample {
  fps: number;
  max_frame_gap_ms: number;
  window_ms: number;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export class JsFpsWindow {
  private start: number | null = null;
  private last: number | null = null;
  private frames = 0;
  private maxGap = 0;
  private readonly emit: (sample: JsFpsSample) => void;
  private readonly windowMs: number;

  constructor(emit: (sample: JsFpsSample) => void, windowMs: number = JS_FPS_WINDOW_MS) {
    this.emit = emit;
    this.windowMs = windowMs;
  }

  frame(t: number): void {
    if (this.start === null || this.last === null) {
      this.start = t;
      this.last = t;
      return;
    }
    this.maxGap = Math.max(this.maxGap, t - this.last);
    this.frames += 1;
    this.last = t;
    const elapsed = t - this.start;
    if (elapsed >= this.windowMs) {
      this.emit({
        fps: round3((this.frames * 1000) / elapsed),
        max_frame_gap_ms: round3(this.maxGap),
        window_ms: round3(elapsed),
      });
      this.start = t;
      this.frames = 0;
      this.maxGap = 0;
    }
  }

  /** Abandonne la fenêtre en cours (fin de phase, application en arrière-plan). */
  reset(): void {
    this.start = null;
    this.last = null;
    this.frames = 0;
    this.maxGap = 0;
  }
}
