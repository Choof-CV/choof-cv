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
import { ConnectionState, type LocalVideoTrack, Track } from "livekit-client";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, IconButton } from "../../components/index.ts";
import type { LiveRoom } from "../../services/live/index.ts";
import { colors, radius, spacing } from "../../theme/tokens.ts";

registerGlobals();

/** Appel vidéo d'un entretien (§9.3, §9.4) : interlocuteur plein écran, aperçu de soi, micro, caméra, raccrocher. */
export function LiveCallView({ room, onLeave }: { room: LiveRoom; onLeave: () => void }) {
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
      audio
      video
      onDisconnected={onLeave}
    >
      <Stage onLeave={onLeave} />
    </LiveKitRoom>
  );
}

function Stage({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation();
  const state = useConnectionState();
  const tracks = useTracks([Track.Source.Camera]);
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const [front, setFront] = useState(true);
  const remote = tracks.find((track) => isTrackReference(track) && !track.participant.isLocal);
  const local = tracks.find((track) => isTrackReference(track) && track.participant.isLocal);

  const switchCamera = async () => {
    const track =
      local !== undefined && isTrackReference(local) ? local.publication.track : undefined;
    if (track === undefined) return;
    await (track as LocalVideoTrack).restartTrack({ facingMode: front ? "environment" : "user" });
    setFront(!front);
  };

  return (
    <View style={styles.stage}>
      {remote !== undefined && isTrackReference(remote) ? (
        <VideoTrack trackRef={remote} style={StyleSheet.absoluteFill} objectFit="cover" />
      ) : (
        <View style={styles.waiting}>
          <AppText tone="inverse" variant="h3">
            {state === ConnectionState.Connected ? t("live.waiting") : t("live.connecting")}
          </AppText>
        </View>
      )}
      {local !== undefined && isTrackReference(local) && isCameraEnabled ? (
        <View style={styles.self}>
          <VideoTrack
            trackRef={local}
            style={StyleSheet.absoluteFill}
            objectFit="cover"
            mirror={front}
          />
        </View>
      ) : null}
      <SafeAreaView edges={["bottom"]} style={styles.controls}>
        <IconButton
          icon={isMicrophoneEnabled ? "mic" : "micOff"}
          label={t(isMicrophoneEnabled ? "live.muteMic" : "live.unmuteMic")}
          variant="glass"
          size={44}
          onPress={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}
        />
        <IconButton
          icon={isCameraEnabled ? "video" : "videoOff"}
          label={t(isCameraEnabled ? "live.cameraOff" : "live.cameraOn")}
          variant="glass"
          size={44}
          onPress={() => void localParticipant.setCameraEnabled(!isCameraEnabled)}
        />
        <IconButton
          icon="refresh"
          label={t("live.switchCamera")}
          variant="glass"
          size={44}
          disabled={!isCameraEnabled}
          onPress={() => void switchCamera()}
        />
        <View style={styles.hangUp}>
          <IconButton
            icon="phoneOff"
            label={t("live.hangUp")}
            variant="glass"
            size={44}
            onPress={onLeave}
          />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: colors.video },
  waiting: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.lg },
  self: {
    position: "absolute",
    top: spacing.xl,
    end: spacing.md,
    width: 108,
    height: 160,
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: colors.onPrimary,
    backgroundColor: colors.primaryDark,
  },
  controls: {
    position: "absolute",
    start: 0,
    end: 0,
    bottom: 0,
    flexDirection: "row",
    justifyContent: "space-evenly",
    paddingVertical: spacing.md,
    backgroundColor: colors.overlay,
  },
  hangUp: { borderRadius: 999, backgroundColor: colors.error },
});
