// Détection DÉRIVÉE des stalls (rebuffering) à partir des seuls signaux réellement exposés par expo-video
// 57.0.5. Logique pure, testée par node:test. Ce n'est PAS une mesure native de rebuffering : capacité
// « partially-instrumented » tant que la règle n'est pas confirmée sur appareil réel.
//
// expo-video n'a pas d'événement de rebuffering. Son statut, lui, suit l'état du lecteur natif (code source
// installé, vérifié) :
// - Android (Media3/ExoPlayer) : STATE_BUFFERING → « loading », STATE_READY → « readyToPlay »,
//   STATE_ENDED → « idle » (+ playToEnd) ; `playing` = ExoPlayer.isPlaying (faux pendant le buffering) ;
// - iOS (AVPlayer) : timeControlStatus « waitingToPlayAtSpecifiedRate » → « loading » (sauf l'évaluation
//   instantanée du débit, filtrée par expo-video) ; `playing` = timeControlStatus « playing ».
//
// Règle : un stall de l'élément ACTIF commence au passage de son statut à « loading » si sa première image a
// déjà été rendue, que sa lecture est demandée et qu'il n'est pas arrivé à la fin. Il se termine au retour à
// « readyToPlay », à une erreur, à la fin de la vidéo ou quand l'élément cesse d'être actif (swipe). Un stall
// encore ouvert à la fin du run reste ouvert : le run est alors INCOMPLETE (aucune durée inventée).
// Le chargement initial (avant la première image) n'est pas un stall : il relève du time-to-first-frame.
// Une attente après une première image préchargée (image figée) EST un stall, tel que l'utilisateur le voit.
// « Lecture demandée » : vrai à l'activation (le POC lance toujours l'élément actif), faux après une mise en pause
// volontaire (setPlaybackRequested) ; le POC ne met jamais l'élément actif en pause pendant un run.
// Tous les stalls sont enregistrés, même très courts : une éventuelle durée minimale est appliquée à l'analyse
// (tools/lib/analysis.mjs, MIN_STALL_DURATION_MS), jamais à l'enregistrement, pour que les données brutes restent
// réanalysables.

export interface StallSink {
  stallStart(index: number): void;
  stallEnd(index: number): void;
}

export type PlayerStatus = "idle" | "loading" | "readyToPlay" | "error";

export class StallDetector {
  private active: number | null = null;
  private open: number | null = null;
  private ended = false;
  private playbackRequested = false;
  private readonly framed = new Set<number>();
  private readonly sink: StallSink;

  constructor(sink: StallSink) {
    this.sink = sink;
  }

  private close(): void {
    if (this.open !== null) {
      this.sink.stallEnd(this.open);
      this.open = null;
    }
  }

  /** Nouvel élément actif : un stall de l'élément précédent se termine (l'utilisateur l'a quitté). */
  activate(index: number): void {
    this.close();
    this.active = index;
    this.ended = false;
    this.playbackRequested = true;
  }

  /** Lecture demandée ou non pour l'élément actif ; une mise en pause volontaire termine un stall ouvert. */
  setPlaybackRequested(index: number, requested: boolean): void {
    if (index !== this.active) return;
    this.playbackRequested = requested;
    if (!requested) this.close();
  }

  /** Première image rendue pour l'élément (peut précéder son activation : préchargement). */
  firstFrame(index: number): void {
    this.framed.add(index);
  }

  status(index: number, status: PlayerStatus): void {
    if (index !== this.active) return;
    if (status === "loading") {
      if (this.open === null && this.playbackRequested && !this.ended && this.framed.has(index)) {
        this.open = index;
        this.sink.stallStart(index);
      }
    } else {
      this.close();
    }
  }

  /** Fin de la vidéo active : plus de lecture demandée jusqu'à la prochaine activation. */
  playToEnd(index: number): void {
    if (index !== this.active) return;
    this.close();
    this.ended = true;
  }

  /** Stall ouvert (élément), s'il y en a un. */
  get openStall(): number | null {
    return this.open;
  }
}
