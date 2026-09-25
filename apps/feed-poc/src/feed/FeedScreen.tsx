// Écran unique du POC : feed vertical plein écran, une page par swipe (FlatList paginée, référence de base
// avant toute variante FlashList). Élément actif = élément visible à au moins 80 %.
// Mode libre (sans run) : aucune mesure. Mode mesure : les signaux sont transmis à RunSession
// (src/metrics/session.ts), qui applique le contrat V1.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewToken,
} from "react-native";
import { FEED_POC_CONFIG } from "../config";
import { itemCountFor } from "../metrics/runConfig";
import { RunSession } from "../metrics/session";
import type { ActivationCause, RunHeader } from "../metrics/types";
import { buildCatalog, type FeedItemData } from "./catalog";
import { FeedItem } from "./FeedItem";
import { PlayerPool } from "./playerPool";

const VIEWABILITY = { itemVisiblePercentThreshold: 80 };

interface FeedScreenProps {
  /** En-tête du run mesuré, ou null en mode libre. */
  run: RunHeader | null;
}

export function FeedScreen({ run }: FeedScreenProps) {
  const { height } = useWindowDimensions();
  const itemCount =
    run === null
      ? FEED_POC_CONFIG.freeModeItemCount
      : itemCountFor(run.scenario, FEED_POC_CONFIG.clipDurationS);
  const items = useMemo(
    () => buildCatalog(FEED_POC_CONFIG, run?.run_id ?? null, itemCount),
    [run, itemCount],
  );
  const [pool] = useState(() => new PlayerPool());
  const [active, setActive] = useState<number | null>(null);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [exportDetail, setExportDetail] = useState<string | null>(null);
  const [session] = useState(() =>
    run === null
      ? null
      : new RunSession(run, {
          now: () => performance.now(),
          wall: () => Date.now(),
          scheduler: {
            after: (ms, fn) => {
              const handle = setTimeout(fn, ms);
              return () => clearTimeout(handle);
            },
          },
          transport: {
            log: (line) => console.log(line),
            post: async (url, body) =>
              (
                await fetch(url, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body,
                })
              ).status,
          },
          serverOrigin: FEED_POC_CONFIG.serverOrigin,
          onScrollLock: (locked) => setScrollEnabled(!locked),
          onExported: (result) => setExportDetail(`${result.logged} lignes ; ${result.detail}`),
        }),
  );
  const listRef = useRef<FlatList<FeedItemData>>(null);
  const activeRef = useRef<number | null>(null);
  // Cause de la prochaine activation : « initial », puis « swipe » (geste), ou « auto_advance » quand l'écran
  // fait défiler le feed lui-même (lecture continue, défilement manuel alors verrouillé).
  const nextCause = useRef<ActivationCause>("initial");

  useEffect(() => {
    session?.start();
    const unsubscribe = pool.subscribe({
      onStatus: (index, status, error) => session?.status(index, status, error),
      onPlaying: (index, playing) => session?.playing(index, playing),
      onPlayToEnd: (index) => {
        if (session?.playToEnd(index) === true && index === activeRef.current) {
          nextCause.current = "auto_advance";
          listRef.current?.scrollToIndex({ index: index + 1, animated: true });
        }
      },
    });
    return () => {
      unsubscribe();
      session?.dispose();
      pool.release();
    };
  }, [pool, session]);

  // Fil JavaScript : un rappel requestAnimationFrame par image, échantillonné en phase swipe uniquement.
  useEffect(() => {
    if (session === null) return undefined;
    let handle = 0;
    const loop = () => {
      session.frame(performance.now());
      if (session.state === "launch" || session.state === "swipe") {
        handle = requestAnimationFrame(loop);
      }
    };
    handle = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(handle);
  }, [session]);

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken<FeedItemData>[] }) => {
      const index = viewableItems.find((v) => v.isViewable)?.index;
      if (index === undefined || index === null || index === activeRef.current) {
        return;
      }
      const cause = nextCause.current;
      nextCause.current = "swipe";
      activeRef.current = index;
      session?.activation(index, cause);
      pool.activate(index, items, (i, message) => session?.error(message, i));
      setActive(index);
    },
  ).current;

  const onFirstFrame = useMemo(
    () => (index: number) => {
      if (pool.markFirstFrame(index)) {
        session?.firstFrame(index, pool.videoHeight(index));
      }
    },
    [pool, session],
  );

  return (
    <View style={styles.root}>
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(item) => String(item.index)}
        renderItem={({ item }) => (
          <FeedItem
            item={item}
            height={height}
            player={pool.playerFor(item.index)}
            onFirstFrame={onFirstFrame}
          />
        )}
        extraData={active}
        pagingEnabled
        scrollEnabled={scrollEnabled}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
        initialNumToRender={1}
        maxToRenderPerBatch={1}
        windowSize={3}
        removeClippedSubviews
        viewabilityConfig={VIEWABILITY}
        onViewableItemsChanged={onViewableItemsChanged}
      />
      {exportDetail !== null ? (
        <Text style={styles.banner}>Run terminé : {exportDetail}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  banner: { position: "absolute", top: 40, left: 16, right: 16, color: "#fff", fontSize: 14 },
});
