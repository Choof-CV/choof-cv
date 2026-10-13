// Chargé uniquement quand le module natif WebRTC est présent (version installable) : jamais dans Expo Go.
import {
  AudioSession,
  isTrackReference,
  LiveKitRoom,
  registerGlobals,
  useConnectionState,
  useLocalParticipant,
  useTracks,
  VideoTrack,
} from "@livekit/react-native";
import { ConnectionState, Track } from "livekit-client";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, IconButton } from "../../components/index.ts";
import type { LiveRoom } from "../../services/live/index.ts";
import { colors, spacing } from "../../theme/tokens.ts";

registerGlobals();

/**
 * Vidéo d'un direct (§9.3) : le présentateur publie caméra et micro ; le public voit et entend le présentateur,
 * sans jamais publier (droits du jeton). Rien n'est enregistré.
 */
export function LiveBroadcastView({
  room,
  host,
  onDisconnected,
}: {
  room: LiveRoom;
  host: boolean;
  onDisconnected: () => void;
}) {
  useEffect(() => {
    void AudioSession.startAudioSession();
    return () => {
      void AudioSession.stopAudioSession();
    };
  }, []);
  return (
    <LiveKitRoom
      serverUrl={room.url}
      token={room.token}
      connect
      audio={host}
      video={host}
      onDisconnected={onDisconnected}
    >
      <Stage host={host} />
    </LiveKitRoom>
  );
}

function Stage({ host }: { host: boolean }) {
  const { t } = useTranslation();
  const state = useConnectionState();
  const tracks = useTracks([Track.Source.Camera]);
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  // Présentateur : son propre aperçu ; public : la caméra du présentateur.
  const shown = tracks.find(
    (track) => isTrackReference(track) && track.participant.isLocal === host,
  );
  return (
    <View style={styles.stage}>
      {shown !== undefined && isTrackReference(shown) ? (
        <VideoTrack
          trackRef={shown}
          style={StyleSheet.absoluteFill}
          objectFit="cover"
          mirror={host}
        />
      ) : (
        <View style={styles.waiting}>
          <AppText tone="inverse" variant="h3">
            {state === ConnectionState.Connected
              ? t(host ? "live.connecting" : "liveEvents.waitingHost")
              : t("live.connecting")}
          </AppText>
        </View>
      )}
      {host ? (
        <View style={styles.controls}>
          <IconButton
            icon={isMicrophoneEnabled ? "mic" : "micOff"}
            label={t(isMicrophoneEnabled ? "live.muteMic" : "live.unmuteMic")}
            variant="glass"
            onPress={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}
          />
          <IconButton
            icon={isCameraEnabled ? "video" : "videoOff"}
            label={t(isCameraEnabled ? "live.cameraOff" : "live.cameraOn")}
            variant="glass"
            onPress={() => void localParticipant.setCameraEnabled(!isCameraEnabled)}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: colors.video },
  waiting: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.lg },
  controls: {
    position: "absolute",
    top: spacing.sm,
    end: spacing.sm,
    flexDirection: "row",
    gap: spacing.sm,
  },
});
