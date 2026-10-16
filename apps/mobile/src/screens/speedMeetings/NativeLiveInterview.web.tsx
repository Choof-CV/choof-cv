import { ConnectionState, Room, RoomEvent, Track, type Participant } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button } from "../../components/index.ts";
import { colors, spacing } from "../../theme/tokens.ts";
import type { NativeInterviewProps } from "./LiveInterviewSheet.tsx";

/** Browser SDK only: native WebRTC is never imported by the web bundle. */
export function NativeLiveInterview({ session, onLeave }: NativeInterviewProps) {
  const { t } = useTranslation();
  const [room] = useState(() => new Room({ adaptiveStream: true, dynacast: true }));
  const [, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [busy, setBusy] = useState(false);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    let active = true;
    const update = () => {
      if (active) refresh((value) => value + 1);
    };
    const disconnected = () => {
      if (active) leave.current();
    };
    const changed = [
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.ConnectionStateChanged,
      RoomEvent.AudioPlaybackStatusChanged,
    ] as const;
    for (const event of changed) room.on(event, update);
    room.on(RoomEvent.Disconnected, disconnected);
    setFailed(false);
    // Connecting publishes no microphone or camera. Each device needs an explicit user action.
    void room
      .connect(session.room.serverUrl, session.room.token)
      .then(async () => {
        if (!active) await room.disconnect();
        else update();
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      for (const event of changed) room.off(event, update);
      room.off(RoomEvent.Disconnected, disconnected);
      void room.disconnect(true).catch(() => undefined);
    };
  }, [room, session]);
  const connected = room.state === ConnectionState.Connected;
  const participants: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()];
  const media = participants.flatMap((participant) =>
    [...participant.trackPublications.values()]
      .filter(
        (publication) =>
          publication.track &&
          !publication.isMuted &&
          (!participant.isLocal || publication.kind === Track.Kind.Video),
      )
      .map((publication) => ({
        key: participant.identity + ":" + publication.trackSid,
        track: publication.track,
        local: participant.isLocal,
      })),
  );
  const availableMedia = media.filter(
    (item): item is typeof item & { track: Track } => item.track !== undefined,
  );
  const toggle = async (kind: "microphone" | "camera") => {
    if (busy || !connected) return;
    setBusy(true);
    setMediaError(false);
    try {
      if (kind === "microphone")
        await room.localParticipant.setMicrophoneEnabled(
          !room.localParticipant.isMicrophoneEnabled,
        );
      else await room.localParticipant.setCameraEnabled(!room.localParticipant.isCameraEnabled);
      refresh((value) => value + 1);
    } catch {
      setMediaError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.content}>
      <AppText accessibilityLiveRegion="polite">
        {t(
          failed
            ? "liveInterview.unavailable"
            : connected
              ? "liveInterview.connected"
              : room.state === ConnectionState.Reconnecting
                ? "liveInterview.reconnecting"
                : "liveInterview.connecting",
        )}
      </AppText>
      {availableMedia.some((item) => item.track.kind === Track.Kind.Video) ? null : (
        <AppText tone="muted">{t("liveInterview.waiting")}</AppText>
      )}
      {availableMedia.map((item) => (
        <MediaTrack
          key={item.key}
          track={item.track}
          local={item.local}
          label={t("liveInterview.title")}
        />
      ))}
      {mediaError ? (
        <AppText tone="danger" accessibilityRole="alert">
          {t("liveInterview.permission")}
        </AppText>
      ) : null}
      {!room.canPlaybackAudio && connected ? (
        <Button
          size="sm"
          label={t("webRecruiter.enableAudio")}
          onPress={() => {
            void room.startAudio().catch(() => setMediaError(true));
          }}
        />
      ) : null}
      <View style={styles.controls}>
        <Button
          size="sm"
          variant="secondary"
          disabled={!connected || busy}
          label={t(
            room.localParticipant.isMicrophoneEnabled
              ? "liveInterview.mute"
              : "liveInterview.unmute",
          )}
          onPress={() => void toggle("microphone")}
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={!connected || busy}
          label={t(
            room.localParticipant.isCameraEnabled
              ? "liveInterview.cameraOff"
              : "liveInterview.cameraOn",
          )}
          onPress={() => void toggle("camera")}
        />
        <Button size="sm" variant="danger" label={t("liveInterview.leave")} onPress={onLeave} />
      </View>
    </View>
  );
}
function MediaTrack({ track, local, label }: { track: Track; local: boolean; label: string }) {
  const element = useRef<HTMLMediaElement | null>(null);
  useEffect(() => {
    const node = element.current;
    if (!node) return;
    track.attach(node);
    return () => {
      track.detach(node);
    };
  }, [track]);
  return track.kind === Track.Kind.Video ? (
    <video
      ref={(node) => {
        element.current = node;
      }}
      autoPlay
      playsInline
      muted={local}
      aria-label={label}
      style={{
        width: "100%",
        maxHeight: 300,
        objectFit: "contain",
        background: colors.video,
        borderRadius: 12,
      }}
    />
  ) : (
    <audio
      ref={(node) => {
        element.current = node;
      }}
      autoPlay
    />
  );
}
const styles = StyleSheet.create({
  content: { gap: spacing.ms },
  controls: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
