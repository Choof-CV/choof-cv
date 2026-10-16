import { createSingleFlight } from "../../../services/singleFlight.ts";
import { PrivateSource } from "../../usePrivateSource.tsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Card,
  Checkbox,
  ErrorState,
  Icon,
  Loading,
  useToast,
  type BadgeTone,
} from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import type { PickedFile } from "../../../services/candidateMedia/types.ts";
import {
  checkVideo,
  currentVideoCv,
  describeUploadError,
  describeVideoCvError,
  deviceVideoFile,
  formatDuration,
  pendingUpload,
  type PickedVideo,
  shouldPoll,
  UPLOAD_RETRY_HINTS,
  type UploadRetry,
  uploadInChunks,
  uploadReceived,
  type VideoCv,
  videoCvActions,
  videoCvApi,
  type VideoCvErrorKey,
  type VideoCvMetadataInput,
  type VideoCvSettings,
  type VideoCvStatus,
} from "../../../services/videoCv/index.ts";
import { colors, radius, spacing } from "../../../theme/tokens.ts";
import { importVideo, recordVideo, thumbnailOf, type VideoPick } from "./videoDevice.ts";
import { VideoGuide, VideoMetadataEditor, VideoPlayer } from "./VideoCvParts.tsx";
import { VideoSubtitlesEditor } from "./VideoSubtitlesEditor.tsx";

type Load =
  | { status: "loading" }
  | { status: "error"; key: VideoCvErrorKey }
  | { status: "ready"; settings: VideoCvSettings; items: VideoCv[] };
type Message = {
  key:
    | VideoCvErrorKey
    | "videoCv.uploaded"
    | "videoCv.uploadConfirmed"
    | "videoCv.saved"
    | "videoCv.published"
    | "videoCv.archived"
    | "videoCv.subtitles.saved"
    | "videoCv.subtitles.cleared"
    | "videoCv.publicListing.enabled"
    | "videoCv.publicListing.disabled"
    | "videoCv.deleted";
  ok: boolean;
  /** Après un envoi échoué : la suite possible (renvoyer, plus tard, autre vidéo, se reconnecter). */
  retry?: UploadRetry;
};
/** Vidéo choisie, en aperçu avant envoi : création ou remplacement (« recommencer »). */
type Preview = { video: PickedVideo; thumbnail: PickedFile; replaceId: string | null };

const POLL_MS = 4000;

/** Teinte du badge de chaque statut du CV vidéo (§6.3 : brouillon, traitement, publié, refusé, archivé). */
const STATUS_TONES = {
  DRAFT: "neutral",
  PROCESSING: "info",
  PUBLISHED: "success",
  REFUSED: "error",
  ARCHIVED: "neutral",
} as const satisfies Record<VideoCvStatus, BadgeTone>;

/**
 * CV vidéo du candidat (CDC §6.3) : guide, enregistrement ou import, aperçu avant envoi, recommencer, envoi,
 * suivi du traitement, métadonnées, publication, archivage, suppression.
 */
export function VideoCvCard({
  token,
  language,
  profileExists,
  onSessionExpired,
  onStatusChange,
}: {
  token: string;
  language: Language;
  profileExists: boolean;
  onSessionExpired: () => void;
  /** Statut du CV vidéo actuel (`null` : aucun), pour l'indicateur de complétion du profil. */
  onStatusChange?: (status: VideoCvStatus | null) => void;
}) {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { showToast } = useToast();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"upload" | "action" | null>(null);
  // Envoi par morceaux : avancement (%) et session à reprendre après une coupure (même vidéo).
  const [progress, setProgress] = useState<number | null>(null);
  const resumable = useRef<{ uri: string; uploadId: string; percent: number } | null>(null);
  // Envoi interrompu retrouvé après la fermeture de l'application : proposé une fois, au premier chargement.
  const [restored, setRestored] = useState(false);
  const restoreChecked = useRef(false);
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const [message, setMessage] = useState<Message | null>(null);
  const reloadVersion = useRef(0);
  const reloading = useRef(false);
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
      if (quiet && reloading.current) return;
      const version = ++reloadVersion.current;
      reloading.current = true;
      if (!quiet) setLoad({ status: "loading" });
      const [settings, list] = await Promise.all([
        videoCvApi.settings(token),
        videoCvApi.list(token),
      ]);
      if (version !== reloadVersion.current) return;
      reloading.current = false;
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
    return () => {
      reloadVersion.current += 1;
      reloading.current = false;
    };
  }, [profileExists, reload]);

  const current = load.status === "ready" ? currentVideoCv(load.items) : null;

  useEffect(() => {
    if (load.status === "ready") onStatusChange?.(current?.status ?? null);
  }, [load.status, current?.status, onStatusChange]);

  // Succès : message éphémère ; erreurs : gardées sous la carte.
  useEffect(() => {
    if (message?.ok === true) {
      showToast(t(message.key));
      setMessage(null);
    }
  }, [message, showToast, t]);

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

  // Reprise après fermeture (§12.2) : seulement si le fichier est encore là et que le serveur confirme la session
  // pour ce compte (sinon : oubliée). Réseau indisponible : gardée pour une prochaine ouverture.
  useEffect(() => {
    if (load.status !== "ready" || restoreChecked.current) return;
    restoreChecked.current = true;
    void (async () => {
      const saved = await pendingUpload.load();
      if (saved === null) return;
      let size: number;
      let thumbnail: PickedFile;
      try {
        size = deviceVideoFile.size(saved.video.uri);
        thumbnail = await thumbnailOf(saved.video);
      } catch {
        await pendingUpload.clear();
        return;
      }
      const status = await videoCvApi.uploadStatus(token, saved.uploadId);
      if (!status.ok) {
        if (status.error.kind === "http") await pendingUpload.clear();
        return;
      }
      resumable.current = {
        uri: saved.video.uri,
        uploadId: saved.uploadId,
        percent: Math.floor((status.data.upload.receivedBytes * 100) / Math.max(size, 1)),
      };
      // Une vidéo choisie entre-temps n'est jamais remplacée.
      if (previewRef.current !== null) return;
      setRestored(true);
      setPreview({ video: saved.video, thumbnail, replaceId: saved.replaceId });
    })();
  }, [load.status, token]);

  const choose = async (pick: (max: number) => Promise<VideoPick>, replaceId: string | null) =>
    mutation.current.run(async () => {
      if (load.status !== "ready") return;
      setMessage(null);
      let outcome: VideoPick;
      try {
        outcome = await pick(load.settings.maxDurationSeconds);
      } catch {
        // Appareil photo ou galerie impossible à ouvrir (ex. simulateur sans caméra, sélecteur en erreur).
        fail("videoCv.errors.pickerFailed");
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
        setPreview({
          video: outcome.video,
          thumbnail: await thumbnailOf(outcome.video),
          replaceId,
        });
      } catch {
        fail("videoCv.errors.thumbnailFailed");
      }
    });

  /**
   * Envoi par morceaux avec reprise (§12.2) ; après une coupure, « Renvoyer » reprend où le serveur en est.
   * Fichier illisible par morceaux (source particulière) : envoi en une fois, comme avant.
   */
  const upload = async (pending: Preview, file: PickedFile) => {
    let size: number;
    try {
      size = file.size ?? deviceVideoFile.size(file.uri);
    } catch {
      size = 0;
    }
    if (size > 0) {
      try {
        const previous = resumable.current?.uri === file.uri ? resumable.current.uploadId : null;
        const chunked = await uploadInChunks(
          {
            start: () => videoCvApi.startUpload(token, size, file.mimeType),
            status: (uploadId) => videoCvApi.uploadStatus(token, uploadId),
            send: (uploadId, position, bytes) =>
              videoCvApi.sendChunk(token, uploadId, position, bytes),
            read: (position, length) => deviceVideoFile.read(file.uri, position, length),
            onProgress: (received, total) => setProgress(Math.floor((received * 100) / total)),
          },
          previous,
        );
        if (!chunked.ok) {
          resumable.current =
            chunked.uploadId === null
              ? null
              : {
                  uri: file.uri,
                  uploadId: chunked.uploadId,
                  percent: Math.floor((chunked.receivedBytes * 100) / size),
                };
          if (chunked.uploadId !== null)
            void pendingUpload.save({
              uploadId: chunked.uploadId,
              video: pending.video,
              replaceId: pending.replaceId,
            });
          return { ok: false as const, error: chunked.error };
        }
        resumable.current = null;
        void pendingUpload.clear();
        return pending.replaceId === null
          ? await videoCvApi.createFromUpload(token, chunked.uploadId, pending.thumbnail)
          : await videoCvApi.replaceFromUpload(
              token,
              pending.replaceId,
              chunked.uploadId,
              pending.thumbnail,
            );
      } catch {
        // Lecture par morceaux impossible sur ce fichier : envoi en une fois.
        resumable.current = null;
        void pendingUpload.clear();
      }
    }
    return pending.replaceId === null
      ? await videoCvApi.create(token, file, pending.thumbnail)
      : await videoCvApi.replaceMedia(token, pending.replaceId, file, pending.thumbnail);
  };

  const send = async (pending: Preview) =>
    mutation.current.run(async () => {
      setBusy("upload");
      setMessage(null);
      setProgress(null);
      const before = current;
      const file = { ...pending.video };
      const result = await upload(pending, file);
      setProgress(null);
      if (!result.ok) {
        const view = describeUploadError(result.error);
        if (view.uncertain) {
          // Issue inconnue : la vidéo a pu arriver ; relire avant de proposer un nouvel envoi (pas de doublon).
          const list = await videoCvApi.list(token);
          if (
            list.ok &&
            uploadReceived(before, currentVideoCv(list.data.items), pending.replaceId)
          ) {
            setBusy(null);
            setRestored(false);
            setPreview(null);
            setMessage({ key: "videoCv.uploadConfirmed", ok: true });
            await reload(true);
            return;
          }
        }
        setBusy(null);
        if (view.sessionExpired) onSessionExpired();
        setMessage({ key: view.key, ok: false, retry: view.retry });
        return;
      }
      setBusy(null);
      setRestored(false);
      setPreview(null);
      setMessage({ key: "videoCv.uploaded", ok: true });
      await reload(true);
    });

  const act = async (
    run: () => Promise<
      { ok: true } | { ok: false; error: Parameters<typeof describeVideoCvError>[0] }
    >,
    success: Message["key"],
  ) =>
    mutation.current.run(async () => {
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
    });

  /**
   * Fil public visible sans compte (opt-in) : proposé juste après la publication, jamais coché d'office ; le
   * candidat peut aussi le régler à tout moment dans la fiche de sa vidéo.
   */
  const setPublicListing = (videoCvId: string, enabled: boolean) =>
    act(
      () => videoCvApi.updatePublicListing(token, videoCvId, enabled),
      enabled ? "videoCv.publicListing.enabled" : "videoCv.publicListing.disabled",
    );
  const offerPublicListing = (videoCvId: string) =>
    Alert.alert(t("videoCv.publicListing.offerTitle"), t("videoCv.publicListing.explanation"), [
      { text: t("videoCv.publicListing.later"), style: "cancel" },
      {
        text: t("videoCv.publicListing.accept"),
        onPress: () => void setPublicListing(videoCvId, true),
      },
    ]);
  const publishAndOffer = (videoCvId: string) => {
    let published: VideoCv | null = null;
    void act(async () => {
      const result = await videoCvApi.publish(token, videoCvId);
      if (result.ok) published = result.data.videoCv;
      return result;
    }, "videoCv.published").then(() => {
      const listing = (published as VideoCv | null)?.publicListing;
      if (listing !== undefined && !listing.enabled && listing.blockedReason === null) {
        offerPublicListing(videoCvId);
      }
    });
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
        {message.retry === undefined
          ? t(message.key)
          : `${t(message.key)} ${t(UPLOAD_RETRY_HINTS[message.retry])}`}
      </AppText>
    );

  const pickers = (replaceId: string | null) => (
    <View style={styles.actions}>
      <Button
        label={t(replaceId === null ? "videoCv.record" : "videoCv.recordAgain")}
        icon="video"
        size="md"
        disabled={busy !== null}
        onPress={() => void choose(recordVideo, replaceId)}
        style={styles.grow}
      />
      <Button
        label={t("videoCv.import")}
        variant="secondary"
        icon="download"
        size="md"
        disabled={busy !== null}
        onPress={() => void choose(importVideo, replaceId)}
        style={styles.grow}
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
        {busy === "upload" ? (
          <Loading
            label={
              progress === null
                ? t("videoCv.uploading")
                : t("videoCv.uploadingProgress", { percent: String(progress) })
            }
          />
        ) : null}
        {restored && busy === null ? (
          <AppText variant="caption">{t("videoCv.uploadRestored")}</AppText>
        ) : null}
        {busy === null && resumable.current?.uri === preview.video.uri ? (
          <AppText variant="caption" tone="muted">
            {t("videoCv.uploadResumable", { percent: String(resumable.current.percent) })}
          </AppText>
        ) : null}
        <View style={styles.actions}>
          {/* Fichier refusé par l'API : le renvoyer tel quel échouerait de nouveau. */}
          {message?.retry === "other" ? null : (
            <Button
              label={t(
                message?.retry === undefined && !restored
                  ? "videoCv.preview.send"
                  : "videoCv.preview.resend",
              )}
              loading={busy === "upload"}
              onPress={() => void send(preview)}
            />
          )}
          <Button
            label={t("videoCv.preview.restart")}
            variant="secondary"
            disabled={busy !== null}
            onPress={() => {
              // Recommencer : l'envoi interrompu est abandonné (la session du serveur expire en 24 h).
              resumable.current = null;
              setRestored(false);
              void pendingUpload.clear();
              setPreview(null);
            }}
          />
        </View>
      </View>
    );
  } else if (current === null) {
    body = (
      <View style={styles.block}>
        <AppText variant="bodySmall" tone="muted">
          {t("videoCv.none")}
        </AppText>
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
        {current.status === "PROCESSING" ? (
          <View style={styles.stage}>
            <View style={styles.processing}>
              {thumbnailUrl === null ? null : (
                <PrivateSource url={thumbnailUrl} token={token}>
                  {(source) => (
                    <Image
                      source={source}
                      style={[StyleSheet.absoluteFill, styles.processingImage]}
                      blurRadius={8}
                      accessibilityLabel={t("videoCv.thumbnail")}
                    />
                  )}
                </PrivateSource>
              )}
              <Loading inverse label={t("videoCv.processing")} />
            </View>
          </View>
        ) : null}
        {actions.canPlay && url !== null ? (
          <VideoPlayer uri={url} token={token} subtitles={current.subtitles} />
        ) : null}
        <View style={styles.meta}>
          {current.title === null ? null : <AppText variant="label">{current.title}</AppText>}
          <AppText variant="caption" tone="muted">
            {`${t(`videoCv.statusHint.${current.status}`)} · ${t("videoCv.duration", {
              duration: formatDuration(current.durationMs),
            })}`}
          </AppText>
        </View>
        {current.status === "REFUSED" && current.refusalReason !== null ? (
          <View style={styles.refusal} accessibilityRole="alert">
            <Icon name="alert" size={18} color={colors.error} />
            <AppText variant="bodySmall" tone="danger" style={styles.grow}>
              {t(`videoCv.refusal.${current.refusalReason}`)}
              {current.refusalReason === "MODERATION" && current.moderationReason !== null
                ? `
${t("videoCv.moderationReason", { reason: current.moderationReason })}`
                : ""}
            </AppText>
          </View>
        ) : null}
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
        {actions.canPlay && ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(current.status) ? (
          <VideoSubtitlesEditor
            key={current.updatedAt}
            videoCv={current}
            language={language}
            busy={busy === "action"}
            onSave={(subtitles) =>
              void act(
                () => videoCvApi.updateSubtitles(token, current.id, subtitles),
                subtitles.cues.length === 0
                  ? "videoCv.subtitles.cleared"
                  : "videoCv.subtitles.saved",
              )
            }
          />
        ) : null}
        {current.publicListing !== undefined && ["DRAFT", "PUBLISHED"].includes(current.status) ? (
          <View style={styles.block}>
            <AppText variant="label">{t("videoCv.publicListing.title")}</AppText>
            <AppText variant="caption" tone="muted">
              {t("videoCv.publicListing.explanation")}
            </AppText>
            {current.publicListing.blockedReason === null ? (
              <Checkbox
                label={t("videoCv.publicListing.checkbox")}
                checked={current.publicListing.enabled}
                disabled={busy !== null}
                onChange={(checked) => void setPublicListing(current.id, checked)}
              />
            ) : (
              <AppText variant="caption" tone="danger">
                {t("videoCv.publicListing.blocked", {
                  reason: current.publicListing.blockedReason,
                })}
              </AppText>
            )}
            {current.publicListing.enabled && current.status === "DRAFT" ? (
              <AppText variant="caption" tone="muted">
                {t("videoCv.publicListing.afterPublication")}
              </AppText>
            ) : null}
          </View>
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
              icon="check"
              size="md"
              disabled={!actions.canPublish || busy !== null}
              onPress={() => publishAndOffer(current.id)}
            />
          ) : null}
          {actions.canArchive ? (
            <Button
              label={t("videoCv.archive")}
              variant="secondary"
              icon="archive"
              size="md"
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
            variant="danger"
            icon="trash"
            size="md"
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
    <Card
      title={t("videoCv.myTitle")}
      icon="video"
      titleAside={
        current === null ? null : (
          <Badge
            label={t(`videoCv.status.${current.status}`)}
            tone={STATUS_TONES[current.status]}
          />
        )
      }
    >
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
                variant="danger"
                size="sm"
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
  grow: {
    flex: 1,
  },
  stage: {
    alignItems: "center",
    paddingVertical: spacing.ml,
    borderRadius: radius.md,
    backgroundColor: colors.video,
  },
  processing: {
    width: "62%",
    maxWidth: 240,
    aspectRatio: 9 / 16,
    borderRadius: radius.md,
    overflow: "hidden",
    justifyContent: "center",
    backgroundColor: "#000000",
  },
  processingImage: {
    opacity: 0.55,
  },
  meta: {
    gap: 2,
  },
  refusal: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: colors.errorTint,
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
