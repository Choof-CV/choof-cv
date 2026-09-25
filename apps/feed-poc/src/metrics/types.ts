// Contrat de mesure V1 du POC « feed vidéo vertical » (LOT 05, branche poc/feed-perf uniquement).
// Aucun import React Native : ces types servent à l'application de mesure (future) comme aux outils Node
// (tools/lib/analysis.mjs et tools/parse-adb.mjs les référencent en JSDoc). Données synthétiques uniquement,
// aucune donnée personnelle.
//
// Fichiers d'un run (dossier apps/feed-poc/runs/) :
// - <run_id>.jsonl         application → POST /metrics : ligne 1 RunHeader, puis FeedEvent (horloge monotone) ;
// - <run_id>.server.jsonl  serveur HLS : ligne 1 ServerLogHeader, puis ServerRequestRecord (octets servis) ;
// - <run_id>.adb.json      tools/parse-adb.mjs : AdbRunData (gfxinfo, mémoire, processus ; Android uniquement) ;
// - <run_id>/              sorties adb brutes (tools/scenario-android.sh).

export const SCHEMA_ID = "choofcv.poc.feed-perf/1";
export const ADB_SCHEMA_ID = "choofcv.poc.feed-perf.adb/1";
export const SERVER_SCHEMA_ID = "choofcv.poc.feed-perf.server/1";

export type NetworkProfileName = "wifi" | "mobile-avg";

/** Phases du scénario. Hors phase : lancement (avant « swipe ») et fin de run. */
export const PHASES = ["swipe", "continuous_playback"] as const;
export type PhaseName = (typeof PHASES)[number];

/** Cause d'activation d'un élément du feed. */
export const ACTIVATION_CAUSES = ["initial", "swipe", "auto_advance"] as const;
export type ActivationCause = (typeof ACTIVATION_CAUSES)[number];

/**
 * Capacités de mesure d'un run. « enabled » : la mesure est réellement collectée pour ce run ;
 * « missing » : elle ne l'est pas (les critères correspondants valent alors « not-instrumented », jamais PASS).
 * - first_frame      événements first_frame (application)
 * - playback_state   événements status et playing de CHAQUE lecteur du pool (application)
 * - stall            détection des stalls, événements stall_start / stall_end (application)
 * - js_fps           échantillons js_fps (application)
 * - process_liveness PID, tampon crash, journal ANR / lowmemorykiller (scenario-android.sh)
 * - memory           instantanés dumpsys meminfo (scenario-android.sh)
 * - gfxinfo          dumpsys gfxinfo de la phase swipe (scenario-android.sh)
 * - server_bytes     octets servis par hls-server.mjs pour ce run (URL préfixées /r/<run_id>/)
 */
export const CAPABILITIES = [
  "first_frame",
  "playback_state",
  "stall",
  "js_fps",
  "process_liveness",
  "memory",
  "gfxinfo",
  "server_bytes",
] as const;
export type CapabilityName = (typeof CAPABILITIES)[number];
export type CapabilityState = "enabled" | "missing";

export interface RunHeader {
  schema: typeof SCHEMA_ID;
  /** Identifiant unique du run : [A-Za-z0-9][A-Za-z0-9._-]{0,127}, hors noms réservés Windows, sans donnée personnelle. */
  run_id: string;
  /** SHA Git exact du code mesuré (les runs sont regroupés par SHA, jamais mélangés). */
  git_sha: string;
  /** Versions exactes installées (jamais « latest »). */
  expo_sdk: string;
  react_native: string;
  expo_video: string;
  device: {
    platform: "android" | "ios";
    /** Modèle commercial (ex. « Samsung Galaxy A12 ») ; jamais de numéro de série ni d'identifiant. */
    model: string;
    os_version: string;
    ram_gb: number;
    refresh_hz: number;
  };
  build: {
    type: "release" | "expo-go-production" | "debug";
    /** Mode développement JavaScript actif (les mesures de référence exigent false). */
    js_dev: boolean;
  };
  network_profile: {
    name: NetworkProfileName;
    /** Cible configurée dans tools/hls-server.mjs (null : aucune limitation artificielle). */
    down_kbps: number | null;
    rtt_ms: number | null;
    /** Valeurs réellement mesurées avant le run (null : non mesurées). */
    measured_down_kbps: number | null;
    measured_rtt_ms: number | null;
  };
  scenario: {
    /** Nombre de swipes de la phase « swipe ». */
    swipes: number;
    interval_ms: number;
    /** Durée de la phase « continuous_playback », en secondes. */
    continuous_s: number;
    /** Run de chauffe : exclu de l'analyse. */
    warmup: boolean;
  };
  /** Déclaration de ce qui est réellement mesuré pendant ce run (toutes les capacités, sans exception). */
  instrumentation: Record<CapabilityName, CapabilityState>;
}

interface EventBase {
  /** Horloge monotone en millisecondes depuis un instant arbitraire (performance.now()). */
  t_ms: number;
}

/** Montage de l'écran du feed : origine du temps de premier lancement. */
export interface SessionStartEvent extends EventBase {
  type: "session_start";
}

/**
 * Début de phase. « swipe » : émis par l'application quand la première vidéo est affichée ;
 * « continuous_playback » : émis après la fin de la phase swipe. Chaque phase une seule fois, dans cet ordre.
 */
export interface PhaseStartEvent extends EventBase {
  type: "phase_start";
  phase: PhaseName;
  /** Horloge murale (Date.now()) : repère indicatif, les horloges du téléphone et du PC peuvent différer. */
  wall_ms: number;
}

/**
 * Fin de phase. « swipe » : interval_ms après l'activation du dernier swipe prévu ;
 * « continuous_playback » : continuous_s secondes après son début.
 */
export interface PhaseEndEvent extends EventBase {
  type: "phase_end";
  phase: PhaseName;
  wall_ms: number;
}

/** Élément devenu actif (≥ 80 % visible) : origine du time-to-first-frame. */
export interface ItemActiveEvent extends EventBase {
  type: "item_active";
  index: number;
  /** initial : premier élément ; swipe : geste de l'utilisateur ; auto_advance : fin de vidéo (lecture continue). */
  cause: ActivationCause;
}

/** Première image rendue pour l'élément (VideoView ; nom exact de l'événement expo-video à confirmer). */
export interface FirstFrameEvent extends EventBase {
  type: "first_frame";
  index: number;
  /** Hauteur de la rendition affichée, si le lecteur l'expose (à confirmer). */
  video_height?: number;
}

/** Changement de statut d'un lecteur (valeurs expo-video). */
export interface StatusEvent extends EventBase {
  type: "status";
  index: number;
  status: "idle" | "loading" | "readyToPlay" | "error";
}

/** Changement de lecture effective (lecture / pause) d'un lecteur du pool. */
export interface PlayingEvent extends EventBase {
  type: "playing";
  index: number;
  playing: boolean;
}

/**
 * Début de blocage (règle de détection : docs/poc/feed-perf.md §4.9, src/metrics/stallDetector.ts) : élément
 * actif, après sa première image, lecture demandée et vidéo non terminée, statut passé à « loading ».
 */
export interface StallStartEvent extends EventBase {
  type: "stall_start";
  index: number;
}

export interface StallEndEvent extends EventBase {
  type: "stall_end";
  index: number;
}

/** Erreur du lecteur ou de l'application ; message technique uniquement (aucune donnée personnelle). */
export interface ErrorEvent extends EventBase {
  type: "error";
  index?: number;
  message: string;
  fatal: boolean;
}

/**
 * Échantillon du fil JavaScript (compteur requestAnimationFrame) sur une fenêtre d'environ 1 s, émis
 * UNIQUEMENT pendant la phase « swipe ». Mesure le fil JavaScript, pas le débit d'images natif (voir gfxinfo).
 */
export interface JsFpsEvent extends EventBase {
  type: "js_fps";
  fps: number;
  /** Plus long intervalle entre deux frames JS dans la fenêtre (détection des gels). */
  max_frame_gap_ms: number;
  window_ms: number;
}

/**
 * Fin du run : émis une seule fois, en DERNIER, par l'application, juste après phase_end
 * « continuous_playback ». Aucun événement ne le suit. Son absence signale un run tronqué (crash, export
 * incomplet) : le run est alors INCOMPLETE. Un stall encore ouvert à run_end reste ouvert (INCOMPLETE).
 */
export interface RunEndEvent extends EventBase {
  type: "run_end";
  wall_ms: number;
}

export type FeedEvent =
  | SessionStartEvent
  | PhaseStartEvent
  | PhaseEndEvent
  | ItemActiveEvent
  | FirstFrameEvent
  | StatusEvent
  | PlayingEvent
  | StallStartEvent
  | StallEndEvent
  | ErrorEvent
  | JsFpsEvent
  | RunEndEvent;

export type FeedEventType = FeedEvent["type"];

export const EVENT_TYPES = [
  "session_start",
  "phase_start",
  "phase_end",
  "item_active",
  "first_frame",
  "status",
  "playing",
  "stall_start",
  "stall_end",
  "error",
  "js_fps",
  "run_end",
] as const satisfies readonly FeedEventType[];

// ---------------------------------------------------------------------------------------------------------
// Octets servis par le serveur HLS (runs/<run_id>.server.jsonl)

/** Première ligne du fichier, écrite par le serveur à la première requête du run. */
export interface ServerLogHeader {
  schema: typeof SERVER_SCHEMA_ID;
  run_id: string;
  profile: { name: NetworkProfileName; down_kbps: number | null; rtt_ms: number | null };
}

/** Une requête HLS préfixée /r/<run_id>/ (horloge murale du PC qui exécute le serveur). */
export interface ServerRequestRecord {
  t_start_wall_ms: number;
  t_end_wall_ms: number;
  method: "GET" | "HEAD";
  /** Chemin HLS sans le préfixe /r/<run_id>/. */
  path: string;
  /** Rendition déduite du chemin (ex. « 360p »), null pour une playlist maître. */
  rendition: string | null;
  status: number;
  /** Octets de corps HLS réellement envoyés (playlists et segments). */
  body_bytes: number;
  /** Octets d'en-têtes HTTP (approximation : écrits sur la socket moins le corps). */
  header_bytes: number;
  /** false : réponse interrompue (ex. segment abandonné après un swipe). */
  completed: boolean;
  profile: NetworkProfileName;
}

// ---------------------------------------------------------------------------------------------------------
// Données Android (runs/<run_id>.adb.json), collectées hors application

/** Statistiques issues de `dumpsys gfxinfo <package>`, phase « swipe » uniquement (format à confirmer). */
export interface GfxInfo {
  total_frames: number | null;
  janky_frames: number | null;
  janky_percent: number | null;
  janky_frames_legacy: number | null;
  janky_percent_legacy: number | null;
  frame_time_p50_ms: number | null;
  frame_time_p90_ms: number | null;
  frame_time_p95_ms: number | null;
  frame_time_p99_ms: number | null;
}

/** Point de collecte du scénario : « swipe-NNN » (après NNN swipes) ou « continuous-end ». */
export type AdbPoint = string;

export interface MemSnapshot {
  point: AdbPoint;
  phase: PhaseName;
  /** Nombre de swipes au moment de l'instantané ; null en fin de lecture continue. */
  swipe: number | null;
  total_pss_kb: number | null;
}

export interface PidSample {
  point: AdbPoint;
  /** PID du processus principal ; null : processus absent au moment du point. */
  pid: number | null;
}

/** Vivacité du processus. Chaque valeur null : donnée non collectée (jamais 0 par défaut). */
export interface ProcessData {
  pid_samples: PidSample[];
  /** Tampon « crash » de logcat : crashs Java et natifs du package. */
  crashes: { java: number; native: number } | null;
  /** Lignes « ANR in <package> » du journal filtré. */
  anrs: number | null;
  /** Lignes « lowmemorykiller: Kill '<package>' » du journal filtré (format à confirmer). */
  lmk_kills: number | null;
  /** Lignes « Process <package> (pid N) has died » du journal filtré. */
  died_log: number | null;
}

export interface AdbRunData {
  schema: typeof ADB_SCHEMA_ID;
  package: string;
  gfxinfo: GfxInfo | null;
  meminfo: MemSnapshot[];
  process: ProcessData;
}
