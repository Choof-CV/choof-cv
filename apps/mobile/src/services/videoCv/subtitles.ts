/**
 * Sous-titres d'un CV vidéo (CDC §6.3 « saisie manuelle ou correction ») : mêmes règles que l'API (phrases dans
 * l'ordre, sans chevauchement, 0,3 à 10 s chacune, 120 caractères et 2 lignes au plus, fin avant la fin de la
 * vidéo) ; découpage d'un texte complet en phrases réparties sur la durée de la vidéo.
 */

export const SUBTITLE_LANGUAGES = ["fr", "ar"] as const;
export type SubtitleLanguage = (typeof SUBTITLE_LANGUAGES)[number];
export const SUBTITLES_MAX_CUES = 200;
export const SUBTITLE_TEXT_MAX_LENGTH = 120;
export const SUBTITLE_CUE_MIN_MS = 300;
export const SUBTITLE_CUE_MAX_MS = 10_000;

export interface SubtitleCue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface Subtitles {
  language: SubtitleLanguage;
  cues: SubtitleCue[];
}

/** Erreur d'une phrase : clé de traduction `videoCv.subtitles.errors.<code>`. */
export type CueError = "empty" | "tooLong" | "tooManyLines" | "duration" | "overlap" | "afterEnd";

/** Phrase affichée à l'instant `positionMs` ; `null` entre deux phrases. */
export function activeCue(cues: readonly SubtitleCue[], positionMs: number): SubtitleCue | null {
  return cues.find((cue) => positionMs >= cue.startMs && positionMs < cue.endMs) ?? null;
}

/** Contrôle de toutes les phrases ; liste vide : aucune erreur (sous-titres supprimés). */
export function cueErrors(cues: readonly SubtitleCue[], durationMs: number): (CueError | null)[] {
  return cues.map((cue, index) => {
    const text = cue.text.trim();
    if (text === "") return "empty";
    if (text.length > SUBTITLE_TEXT_MAX_LENGTH) return "tooLong";
    if (text.split("\n").length > 2) return "tooManyLines";
    const length = cue.endMs - cue.startMs;
    if (
      !Number.isInteger(cue.startMs) ||
      !Number.isInteger(cue.endMs) ||
      cue.startMs < 0 ||
      length < SUBTITLE_CUE_MIN_MS ||
      length > SUBTITLE_CUE_MAX_MS
    ) {
      return "duration";
    }
    const previous = cues[index - 1];
    if (previous !== undefined && cue.startMs < previous.endMs) return "overlap";
    if (cue.endMs > durationMs) return "afterEnd";
    return null;
  });
}

/** Phrases courtes (6 mots au plus) coupées aux ponctuations fortes. */
function chunks(text: string): string[] {
  const words = text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word !== "");
  const result: string[] = [];
  let current: string[] = [];
  for (const word of words) {
    current.push(word);
    const sentenceEnd = /[.!?…؟]$/.test(word);
    if (current.length >= 6 || sentenceEnd) {
      result.push(current.join(" "));
      current = [];
    }
  }
  if (current.length > 0) result.push(current.join(" "));
  return result;
}

/**
 * Texte complet réparti sur la vidéo, proportionnellement au nombre de caractères de chaque phrase. Le candidat
 * corrige ensuite les temps. Trop de phrases : regroupées pour rester dans les limites.
 */
export function splitTranscript(text: string, durationMs: number): SubtitleCue[] {
  let parts = chunks(text).map((part) => part.slice(0, SUBTITLE_TEXT_MAX_LENGTH));
  const maxCues = Math.min(SUBTITLES_MAX_CUES, Math.floor(durationMs / SUBTITLE_CUE_MIN_MS));
  while (parts.length > maxCues && parts.length > 1) {
    const merged: string[] = [];
    for (let index = 0; index < parts.length; index += 2) {
      merged.push(
        [parts[index], parts[index + 1]]
          .filter((part) => part !== undefined)
          .join(" ")
          .slice(0, SUBTITLE_TEXT_MAX_LENGTH),
      );
    }
    parts = merged;
  }
  if (parts.length === 0 || durationMs < SUBTITLE_CUE_MIN_MS) return [];
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const cues: SubtitleCue[] = [];
  let start = 0;
  parts.forEach((part, index) => {
    const share = Math.round((durationMs * part.length) / total);
    const end =
      index === parts.length - 1
        ? durationMs
        : Math.min(durationMs, start + Math.max(SUBTITLE_CUE_MIN_MS, share));
    cues.push({ startMs: start, endMs: Math.min(end, start + SUBTITLE_CUE_MAX_MS), text: part });
    start = end;
  });
  return cues.filter((cue) => cue.endMs - cue.startMs >= SUBTITLE_CUE_MIN_MS);
}

/** Temps lisible `m:ss,d` (dixièmes). */
export function formatCueTime(ms: number): string {
  const tenths = Math.round(ms / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = Math.floor((tenths % 600) / 10);
  return `${String(minutes)}:${String(seconds).padStart(2, "0")},${String(tenths % 10)}`;
}

/** Saisie d'un temps : `m:ss,d`, `m:ss.d`, `ss,d` ou `ss` ; `null` si illisible. */
export function parseCueTime(input: string): number | null {
  const match = /^\s*(?:(\d{1,2}):)?(\d{1,3})(?:[.,](\d))?\s*$/.exec(input);
  if (match === null) return null;
  const minutes = Number(match[1] ?? "0");
  const seconds = Number(match[2]);
  if (match[1] !== undefined && seconds >= 60) return null;
  return (minutes * 60 + seconds) * 1000 + Number(match[3] ?? "0") * 100;
}

export function isSubtitles(value: unknown): value is Subtitles {
  if (typeof value !== "object" || value === null) return false;
  const { language, cues } = value as Record<string, unknown>;
  return (
    (SUBTITLE_LANGUAGES as readonly unknown[]).includes(language) &&
    Array.isArray(cues) &&
    cues.every(
      (cue: unknown) =>
        typeof cue === "object" &&
        cue !== null &&
        typeof (cue as SubtitleCue).startMs === "number" &&
        typeof (cue as SubtitleCue).endMs === "number" &&
        typeof (cue as SubtitleCue).text === "string",
    )
  );
}
