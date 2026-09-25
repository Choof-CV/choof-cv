// Pool logique de 3 lecteurs expo-video (précédent / courant / suivant), réutilisés au fil du feed.
// APIs utilisées, vérifiées dans expo-video 57.0.5 installé (build/*.d.ts) : createVideoPlayer, replaceAsync,
// play, pause, muted, loop, release, videoTrack, événements statusChange / playingChange / playToEnd.
import { createVideoPlayer, type VideoPlayer, type VideoPlayerStatus } from "expo-video";
import type { FeedItemData } from "./catalog";

export const POOL_SIZE = 3;

export interface PlayerPoolListener {
  onStatus(index: number, status: VideoPlayerStatus, error?: string): void;
  onPlaying(index: number, playing: boolean): void;
  onPlayToEnd(index: number): void;
}

interface Slot {
  player: VideoPlayer;
  /** Élément du feed actuellement chargé dans ce lecteur (null : aucun). */
  index: number | null;
  /** Première image déjà signalée pour ce chargement (onFirstFrameRender peut se répéter). */
  firstFrameReported: boolean;
}

/**
 * L'élément i utilise toujours le lecteur i % 3 : la fenêtre {actif - 1, actif, actif + 1} occupe trois lecteurs
 * distincts. Seul l'élément actif joue, avec le son ; les autres sont en pause et muets. Le suivant reçoit sa
 * source à l'avance (préchargement : le lecteur prépare la source dès qu'elle est assignée — comportement réel
 * à confirmer sur appareil).
 */
export class PlayerPool {
  private readonly slots: Slot[];
  private active: number | null = null;

  constructor() {
    this.slots = Array.from({ length: POOL_SIZE }, () => {
      const player = createVideoPlayer(null);
      player.loop = false;
      player.muted = true;
      return { player, index: null, firstFrameReported: false };
    });
  }

  private slotOf(index: number): Slot {
    return this.slots[index % POOL_SIZE] as Slot;
  }

  /** Lecteur de l'élément s'il est chargé dans le pool, sinon null (l'élément n'affiche pas de vidéo). */
  playerFor(index: number): VideoPlayer | null {
    const slot = this.slotOf(index);
    return slot.index === index ? slot.player : null;
  }

  /**
   * Active l'élément `active` : charge précédent / courant / suivant, lance le courant, met les autres en pause.
   * @param onError erreur de chargement d'une source (message technique uniquement)
   */
  activate(
    active: number,
    items: readonly FeedItemData[],
    onError: (index: number, message: string) => void,
  ): void {
    this.active = active;
    for (const index of [active - 1, active, active + 1]) {
      const item = items[index];
      if (item === undefined) {
        continue;
      }
      const slot = this.slotOf(index);
      let load: Promise<void> = Promise.resolve();
      if (slot.index !== index) {
        slot.index = index;
        slot.firstFrameReported = false;
        load = slot.player.replaceAsync(item.source);
      }
      if (index === active) {
        void load.then(
          () => {
            if (this.active === index) {
              slot.player.muted = false;
              slot.player.play();
            }
          },
          (error: unknown) =>
            onError(index, error instanceof Error ? error.message : String(error)),
        );
      } else {
        slot.player.pause();
        slot.player.muted = true;
        void load.catch((error: unknown) =>
          onError(index, error instanceof Error ? error.message : String(error)),
        );
      }
    }
  }

  /** Vrai la première fois qu'une image est rendue pour le chargement courant de l'élément. */
  markFirstFrame(index: number): boolean {
    const slot = this.slotOf(index);
    if (slot.index !== index || slot.firstFrameReported) {
      return false;
    }
    slot.firstFrameReported = true;
    return true;
  }

  /** Hauteur de la piste vidéo en cours (videoTrack.size), si le lecteur l'expose. */
  videoHeight(index: number): number | undefined {
    return this.playerFor(index)?.videoTrack?.size.height;
  }

  /**
   * Abonnement aux événements des lecteurs. L'élément est résolu au moment de l'événement : un événement tardif
   * de l'ancienne source d'un lecteur réassigné serait attribué au nouvel élément (limite connue du POC).
   */
  subscribe(listener: PlayerPoolListener): () => void {
    const subscriptions = this.slots.flatMap((slot) => [
      slot.player.addListener("statusChange", ({ status, error }) => {
        if (slot.index !== null) listener.onStatus(slot.index, status, error?.message);
      }),
      slot.player.addListener("playingChange", ({ isPlaying }) => {
        if (slot.index !== null) listener.onPlaying(slot.index, isPlaying);
      }),
      slot.player.addListener("playToEnd", () => {
        if (slot.index !== null) listener.onPlayToEnd(slot.index);
      }),
    ]);
    return () => subscriptions.forEach((s) => s.remove());
  }

  /** Libère les lecteurs natifs (createVideoPlayer ne les libère pas automatiquement). */
  release(): void {
    this.active = null;
    for (const slot of this.slots) {
      slot.player.release();
    }
  }
}
