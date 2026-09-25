// Une page du feed : plein écran, vidéo verticale 9:16 rendue en « cover » (les clips de test sont en 9:16).
import { VideoView, type VideoPlayer } from "expo-video";
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import type { FeedItemData } from "./catalog";

interface FeedItemProps {
  item: FeedItemData;
  height: number;
  /** Lecteur du pool si l'élément est dans la fenêtre précédent / courant / suivant, sinon null. */
  player: VideoPlayer | null;
  onFirstFrame: (index: number) => void;
}

export const FeedItem = memo(function FeedItem({
  item,
  height,
  player,
  onFirstFrame,
}: FeedItemProps) {
  return (
    <View style={[styles.page, { height }]}>
      {player !== null ? (
        <VideoView
          player={player}
          style={styles.video}
          contentFit="cover"
          nativeControls={false}
          onFirstFrameRender={() => onFirstFrame(item.index)}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  page: { width: "100%", backgroundColor: "#000" },
  video: { flex: 1 },
});
