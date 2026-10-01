import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, StyleSheet, View } from "react-native";
import { AppText, Button, Card, ErrorState, Loading } from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import type { PickedFile } from "../../../services/candidateMedia/types.ts";
import {
  checkVideo,
  currentVideoCv,
  describeVideoCvError,
  formatDuration,
  type PickedVideo,
  shouldPoll,
  type VideoCv,
  videoCvActions,
  videoCvApi,
  type VideoCvErrorKey,
  type VideoCvMetadataInput,
  type VideoCvSettings,
} from "../../../services/videoCv/index.ts";
import { spacing } from "../../../theme/tokens.ts";
import { importVideo, recordVideo, thumbnailOf, type VideoPick } from "./videoDevice.ts";
import { VideoGuide, VideoMetadataEditor, VideoPlayer } from "./VideoCvParts.tsx";

type Load =
  | { status: "loading" }
  | { status: "error"; key: VideoCvErrorKey }
  | { status: "ready"; settings: VideoCvSettings; items: VideoCv[] };
type Message = {
  key:
    | VideoCvErrorKey
    | "videoCv.uploaded"
    | "videoCv.saved"
    | "videoCv.published"
    | "videoCv.archived"
    | "videoCv.deleted";
  ok: boolean;
};
/** Vidéo choisie, en aperçu avant envoi : création ou remplacement (« recommencer »). */
type Preview = { video: PickedVideo; thumbnail: PickedFile; replaceId: string | null };

const POLL_MS = 4000;

/**
 * CV vidéo du candidat (CDC §6.3) : guide, enregistrement ou import, aperçu avant envoi, recommencer, envoi,
 * suivi du traitement, métadonnées, publication, archivage, suppression.
 */
export function VideoCvCard({
  token,
  language,
  profileExists,
  onSessionExpired,
}: {
  token: string;
  language: Language;
  profileExists: boolean;
  onSessionExpired: () => void;
}) {
  const { t } = useTranslation();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"upload" | "action" | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const pollStarted = useRef<number | null>(null);

  const fail = useCallback(
    (key: VideoCvErrorKey, sessionExpired = false) => {
      if (sessionExpired) onSessionExpired();
      setMessage({ key, ok: false });
    },
    [onSessionExpired],
  );

  const reload = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoad({ status: "loading" });
      const [settings, list] = await Promise.all([
        videoCvApi.settings(token),
        videoCvApi.list(token),
      ]);
      if (!settings.ok) {
        const view = describeVideoCvError(settings.error);
        if (view.sessionExpired) onSessionExpired();
        setLoad({ status: "error", key: view.key });
        return;
      }
      if (!list.ok) {
        const view = describeVideoCvError(list.error);
        if (view.sessionExpired) onSessionExpired();
        setLoad({ status: "error", key: view.key });
        return;
      }
      setLoad({ status: "ready", settings: settings.data.settings, items: list.data.items });
    },
    [token, onSessionExpired],
  );

  useEffect(() => {
    if (profileExists) void reload();
  }, [profileExists, reload]);

  const current = load.status === "ready" ? currentVideoCv(load.items) : null;

  // Suivi du traitement en arrière-plan : relecture régulière tant que la vidéo est en traitement.
  useEffect(() => {
    if (current?.status !== "PROCESSING") {
      pollStarted.current = null;
      return;
    }
    pollStarted.current ??= Date.now();
    const timer = setInterval(() => {
      if (!shouldPoll(current, Date.now() - (pollStarted.current ?? Date.now()))) return;
      void reload(true);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [current, reload]);

  const choose = async (pick: (max: number) => Promise<VideoPick>, replaceId: string | null) => {
    if (load.status !== "ready") return;
    setMessage(null);
    let outcome: VideoPick;
    try {
      outcome = await pick(load.settings.maxDurationSeconds);
    } catch {
      fail("videoCv.errors.unexpected");
      return;
    }
    if (outcome.status === "canceled") return;
    if (outcome.status === "denied") {
      fail("videoCv.errors.permissionDenied");
      return;
    }
    const invalid = checkVideo(outcome.video, load.settings);
    if (invalid !== undefined) {
      fail(invalid);
      return;
    }
    try {
      setPreview({ video: outcome.video, thumbnail: await thumbnailOf(outcome.video), replaceId });
    } catch {
      fail("videoCv.errors.thumbnailFailed");
    }
  };

  const send = async (pending: Preview) => {
    setBusy("upload");
    setMessage(null);
    const file = { ...pending.video };
    const result =
      pending.replaceId === null
        ? await videoCvApi.create(token, file, pending.thumbnail)
        : await videoCvApi.replaceMedia(token, pending.replaceId, file, pending.thumbnail);
    setBusy(null);
    if (!result.ok) {
      const view = describeVideoCvError(result.error);
      fail(view.key, view.sessionExpired);
      return;
    }
    setPreview(null);
    setMessage({ key: "videoCv.uploaded", ok: true });
    await reload(true);
  };

  const act = async (
    run: () => Promise<
      { ok: true } | { ok: false; error: Parameters<typeof describeVideoCvError>[0] }
    >,
    success: Message["key"],
  ) => {
    setBusy("action");
    setMessage(null);
    const result = await run();
    setBusy(null);
    if (!result.ok) {
      const view = describeVideoCvError(result.error);
      fail(view.key, view.sessionExpired);
      return;
    }
    setMessage({ key: success, ok: true });
    await reload(true);
  };

  const confirm = (title: string, onConfirm: () => void) =>
    Alert.alert(title, t("videoCv.confirm.message"), [
      { text: t("sections.cancel"), style: "cancel" },
      { text: t("videoCv.confirm.continue"), style: "destructive", onPress: onConfirm },
    ]);

  const saveMetadata = (videoCv: VideoCv, metadata: VideoCvMetadataInput) =>
    void act(() => videoCvApi.updateMetadata(token, videoCv.id, metadata), "videoCv.saved");

  const feedback =
    message === null ? null : (
      <AppText
        tone={message.ok ? "success" : "danger"}
        accessibilityRole={message.ok ? undefined : "alert"}
        accessibilityLiveRegion="polite"
      >
        {t(message.key)}
      </AppText>
    );

  const pickers = (replaceId: string | null) => (
    <View style={styles.actions}>
      <Button
        label={t(replaceId === null ? "videoCv.record" : "videoCv.recordAgain")}
        disabled={busy !== null}
        onPress={() => void choose(recordVideo, replaceId)}
      />
      <Button
        label={t("videoCv.import")}
        variant="secondary"
        disabled={busy !== null}
        onPress={() => void choose(importVideo, replaceId)}
      />
    </View>
  );

  let body: React.ReactNode;
  if (!profileExists) {
    body = <AppText tone="muted">{t("videoCv.profileFirst")}</AppText>;
  } else if (load.status === "loading") {
    body = <Loading label={t("sections.loading")} />;
  } else if (load.status === "error") {
    body = (
      <ErrorState
        title={t(load.key)}
        retryLabel={t("common.retry")}
        onRetry={() => void reload()}
      />
    );
  } else if (preview !== null) {
    // Aperçu avant envoi : regarder, recommencer ou envoyer.
    body = (
      <View style={styles.block}>
        <AppText variant="label">{t("videoCv.preview.title")}</AppText>
        <VideoPlayer uri={preview.video.uri} />
        {preview.video.durationMs === null ? null : (
          <AppText variant="caption" tone="muted">
            {t("videoCv.duration", { duration: formatDuration(preview.video.durationMs) })}
          </AppText>
        )}
        {busy === "upload" ? <Loading label={t("videoCv.uploading")} /> : null}
        <View style={styles.actions}>
          <Button
            label={t("videoCv.preview.send")}
            loading={busy === "upload"}
            onPress={() => void send(preview)}
          />
          <Button
            label={t("videoCv.preview.restart")}
            variant="secondary"
            disabled={busy !== null}
            onPress={() => setPreview(null)}
          />
        </View>
      </View>
    );
  } else if (current === null) {
    body = (
      <View style={styles.block}>
        <AppText tone="muted">{t("videoCv.none")}</AppText>
        <VideoGuide settings={load.settings} />
        {pickers(null)}
      </View>
    );
  } else {
    const actions = videoCvActions(current);
    const url = videoCvApi.videoUrl(current);
    const thumbnailUrl = videoCvApi.thumbnailUrl(current);
    body = (
      <View style={styles.block}>
        <AppText variant="label">{t(`videoCv.status.${current.status}`)}</AppText>
        <AppText variant="caption" tone="muted">
          {t(`videoCv.statusHint.${current.status}`)}
        </AppText>
        {current.status === "REFUSED" && current.refusalReason !== null ? (
          <AppText tone="danger">{t(`videoCv.refusal.${current.refusalReason}`)}</AppText>
        ) : null}
        {current.status === "PROCESSING" ? (
          <>
            {thumbnailUrl === null ? null : (
              <Image
                source={{ uri: thumbnailUrl, headers: { Authorization: `Bearer ${token}` } }}
                style={styles.thumbnail}
                accessibilityLabel={t("videoCv.thumbnail")}
              />
            )}
            <Loading label={t("videoCv.processing")} />
          </>
        ) : null}
        {actions.canPlay && url !== null ? <VideoPlayer uri={url} token={token} /> : null}
        <AppText variant="caption" tone="muted">
          {t("videoCv.duration", { duration: formatDuration(current.durationMs) })}
        </AppText>
        {actions.canEditMetadata ? (
          <VideoMetadataEditor
            key={current.updatedAt}
            token={token}
            language={language}
            videoCv={current}
            busy={busy === "action"}
            onSave={(metadata) => saveMetadata(current, metadata)}
          />
        ) : null}
        {current.status === "DRAFT" && current.missingForPublication.length > 0 ? (
          <AppText variant="caption" tone="muted">
            {t("videoCv.missing", {
              fields: current.missingForPublication
                .map((field) => t(`videoCv.missingFields.${field}`))
                .join(", "),
            })}
          </AppText>
        ) : null}
        <View style={styles.actions}>
          {current.status === "DRAFT" ? (
            <Button
              label={t("videoCv.publish")}
              disabled={!actions.canPublish || busy !== null}
              onPress={() =>
                void act(() => videoCvApi.publish(token, current.id), "videoCv.published")
              }
            />
          ) : null}
          {actions.canArchive ? (
            <Button
              label={t("videoCv.archive")}
              variant="secondary"
              disabled={busy !== null}
              onPress={() =>
                confirm(
                  t("videoCv.confirm.archiveTitle"),
                  () => void act(() => videoCvApi.archive(token, current.id), "videoCv.archived"),
                )
              }
            />
          ) : null}
          <Button
            label={t("videoCv.delete")}
            variant="secondary"
            disabled={busy !== null}
            onPress={() =>
              confirm(
                t("videoCv.confirm.deleteTitle"),
                () => void act(() => videoCvApi.remove(token, current.id), "videoCv.deleted"),
              )
            }
          />
        </View>
        {actions.canReplace ? (
          <View style={styles.block}>
            <AppText variant="label">{t("videoCv.replaceTitle")}</AppText>
            {pickers(current.id)}
          </View>
        ) : null}
      </View>
    );
  }

  const archived =
    load.status === "ready" ? load.items.filter((item) => item.status === "ARCHIVED") : [];
  return (
    <Card title={t("videoCv.title")}>
      {body}
      {feedback}
      {archived.length === 0 ? null : (
        <View style={styles.block}>
          <AppText variant="label">
            {t("videoCv.archivedTitle", { count: archived.length })}
          </AppText>
          {archived.map((item) => (
            <View key={item.id} style={styles.archivedRow}>
              <AppText style={styles.archivedText}>{item.title ?? t("videoCv.untitled")}</AppText>
              <Button
                label={t("videoCv.delete")}
                variant="secondary"
                disabled={busy !== null}
                accessibilityHint={item.title ?? undefined}
                onPress={() =>
                  confirm(
                    t("videoCv.confirm.deleteTitle"),
                    () => void act(() => videoCvApi.remove(token, item.id), "videoCv.deleted"),
                  )
                }
              />
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.md,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  thumbnail: {
    width: 90,
    height: 160,
    borderRadius: 8,
    alignSelf: "center",
  },
  archivedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  archivedText: {
    flex: 1,
  },
});
