// Configuration fixe du POC feed (LOT 05, branche poc/feed-perf uniquement). Aucune donnée personnelle.
// Tout ce qui varie d'un run à l'autre (run_id, SHA, appareil, profil réseau, scénario) arrive par l'URL de
// lancement : src/metrics/runConfig.ts.

export interface FeedPocConfig {
  /**
   * Origine du serveur HLS de test (tools/hls-server.mjs, bouclage uniquement).
   * - Android : le téléphone joint 127.0.0.1 du PC via `adb reverse tcp:8787 tcp:8787` (scenario-android.sh) ;
   * - iOS : 127.0.0.1 désigne l'iPhone lui-même ; le chemin réseau iOS reste à définir séparément (le serveur
   *   refuse aujourd'hui toute écoute hors bouclage).
   */
  serverOrigin: string;
  /** Nombre de clips distincts générés par tools/generate-hls.sh (clip-01 … clip-NN). */
  clipCount: number;
  /** Durée d'un clip (tools/generate-hls.sh, DURATION_S) : dimensionne la lecture continue. */
  clipDurationS: number;
  /** Nombre d'éléments en mode libre (sans run) ; en mode mesure, calculé depuis le scénario. */
  freeModeItemCount: number;
  /**
   * Cache disque d'expo-video (VideoSource.useCaching) : désactivé explicitement pour ne pas fausser le
   * time-to-first-frame (valeur par défaut false dans expo-video 57.0.5, forcée ici).
   */
  useCaching: false;
}

export const FEED_POC_CONFIG: FeedPocConfig = {
  serverOrigin: "http://127.0.0.1:8787",
  clipCount: 20,
  clipDurationS: 15,
  freeModeItemCount: 160,
  useCaching: false,
};
