import {
  AudioSession,
  LiveKitRoom,
  registerGlobals,
  useConnectionState,
  useLocalParticipant,
  useRoomContext,
  useTracks,
  VideoTrack,
} from "@livekit/react-native";
import { ConnectionState, Room, Track } from "livekit-client";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, StyleSheet, View } from "react-native";
import { AppText, Button } from "../../components/index.ts";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import type { NativeInterviewProps } from "./LiveInterviewSheet.tsx";

registerGlobals();

export function NativeLiveInterview({ session, onLeave }: NativeInterviewProps) {
  const { t } = useTranslation();
  const [room] = useState(
    () => new Room({ adaptiveStream: { pixelDensity: "screen" }, dynacast: true }),
  );
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    // Keep camera/microphone off until the participant explicitly enables them.
    void AudioSession.startAudioSession()
      .then(async () => {
        if (cancelled) {
          await AudioSession.stopAudioSession();
          return;
        }
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    const listener = AppState.addEventListener("change", (state) => {
      // iOS permission dialogs briefly report inactive; they must not end the interview.
      if (state === "background") onLeave();
    });
    return () => {
      cancelled = true;
      listener.remove();
      void room
        .disconnect()
        .finally(() => AudioSession.stopAudioSession())
        .catch(() => undefined);
    };
  }, [room, onLeave]);
  if (failed)
    return (
      <>
        <AppText>{t("liveInterview.unavailable")}</AppText>
        <Button label={t("liveInterview.leave")} onPress={onLeave} />
      </>
    );
  if (!ready) return <AppText>{t("liveInterview.connecting")}</AppText>;
  return (
    <LiveKitRoom
      room={room}
      serverUrl={session.room.serverUrl}
      token={session.room.token}
      connect
      audio={false}
      video={false}
      onError={() => setFailed(true)}
      onDisconnected={onLeave}
      onMediaDeviceFailure={() => setFailed(true)}
    >
      <InterviewControls onLeave={onLeave} />
    </LiveKitRoom>
  );
}

function InterviewControls({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation();
  const connection = useConnectionState();
  const room = useRoomContext();
  const { isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const tracks = useTracks([Track.Source.Camera]);
  const [mediaError, setMediaError] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggle = async (kind: "mic" | "camera") => {
    setBusy(true);
    setMediaError(false);
    try {
      if (kind === "mic") await room.localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
      else await room.localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch {
      setMediaError(true);
    } finally {
      setBusy(false);
    }
  };
  const connected = connection === ConnectionState.Connected;
  return (
    <View style={styles.content}>
      <AppText accessibilityLiveRegion="polite">
        {t(
          connected
            ? "liveInterview.connected"
            : connection === ConnectionState.Reconnecting
              ? "liveInterview.reconnecting"
              : "liveInterview.connecting",
        )}
      </AppText>
      {tracks.length ? (
        tracks.map((track) => (
          <VideoTrack
            key={`${track.participant.identity}:${track.source}`}
            trackRef={track}
            mirror={track.participant.isLocal}
            objectFit="contain"
            style={styles.video}
          />
        ))
      ) : (
        <AppText tone="muted">{t("liveInterview.waiting")}</AppText>
      )}
      {mediaError ? <AppText tone="danger">{t("liveInterview.permission")}</AppText> : null}
      <View style={styles.controls}>
        <Button
          size="sm"
          variant="secondary"
          disabled={!connected || busy}
          label={t(isMicrophoneEnabled ? "liveInterview.mute" : "liveInterview.unmute")}
          onPress={() => void toggle("mic")}
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={!connected || busy}
          label={t(isCameraEnabled ? "liveInterview.cameraOff" : "liveInterview.cameraOn")}
          onPress={() => void toggle("camera")}
        />
        <Button size="sm" variant="danger" label={t("liveInterview.leave")} onPress={onLeave} />
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  content: { gap: spacing.ms },
  controls: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  video: { height: 200, width: "100%", backgroundColor: colors.video, borderRadius: radius.md },
});
