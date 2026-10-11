import { useCallback, useEffect, useState } from "react";
import { PrivateSource } from "../../usePrivateSource.tsx";
import { useTranslation } from "react-i18next";
import { Alert, Image, StyleSheet, View } from "react-native";
import { AppText, Button, Card, ErrorState, Loading } from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import type { ApiResult } from "../../../services/api/types.ts";
import {
  type CandidateCv,
  checkCv,
  checkPhoto,
  describeMediaError,
  formatFileSize,
  mediaApi,
  type MediaErrorKey,
  type PickOutcome,
} from "../../../services/candidateMedia/index.ts";
import { colors, spacing } from "../../../theme/tokens.ts";
import { openCv, pickCvDocument, pickPhotoFromLibrary, takePhoto } from "./devicePickers.ts";

type Load<T> =
  { status: "loading" } | { status: "error"; key: MediaErrorKey } | { status: "ready"; value: T };
type Message = {
  key:
    | MediaErrorKey
    | "media.photo.saved"
    | "media.photo.removed"
    | "media.cv.saved"
    | "media.cv.removed";
  ok: boolean;
};

interface MediaCardProps {
  token: string;
  /** Le profil de base existe : les fichiers ne peuvent être ajoutés qu'à un profil enregistré. */
  profileExists: boolean;
  onSessionExpired: () => void;
  /** Le fichier existe (indicateur de complétion du profil), une fois l'état connu. */
  onPresence?: (present: boolean) => void;
}

/** Chargement initial d'un fichier (métadonnées) avec rechargement, erreur et session expirée. */
function useMedia<T>(
  fetch: () => Promise<ApiResult<T>>,
  onSessionExpired: () => void,
): [Load<T>, (load: Load<T>) => void, () => Promise<void>] {
  const [load, setLoad] = useState<Load<T>>({ status: "loading" });
  const reload = useCallback(async () => {
    setLoad({ status: "loading" });
    const result = await fetch();
    if (result.ok) {
      setLoad({ status: "ready", value: result.data });
      return;
    }
    const view = describeMediaError(result.error);
    if (view.sessionExpired) onSessionExpired();
    setLoad({ status: "error", key: view.key });
  }, [fetch, onSessionExpired]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return [load, setLoad, reload];
}

function Feedback({ message }: { message: Message | null }) {
  const { t } = useTranslation();
  if (message === null) return null;
  return (
    <AppText
      tone={message.ok ? "success" : "danger"}
      accessibilityRole={message.ok ? undefined : "alert"}
      accessibilityLiveRegion="polite"
    >
      {t(message.key)}
    </AppText>
  );
}

/** Confirmation native avant une suppression définitive. */
function confirm(
  title: string,
  message: string,
  cancel: string,
  confirmLabel: string,
  onConfirm: () => void,
) {
  Alert.alert(title, message, [
    { text: cancel, style: "cancel" },
    { text: confirmLabel, style: "destructive", onPress: onConfirm },
  ]);
}

/** Photo de profil facultative (CDC §6.2) : affichage, ajout (galerie ou appareil photo), remplacement, suppression. */
export function PhotoCard({
  token,
  profileExists,
  initials,
  onSessionExpired,
  onPresence,
}: MediaCardProps & { initials: string }) {
  const { t } = useTranslation();
  const fetch = useCallback(() => mediaApi.getPhoto(token), [token]);
  const [load, setLoad, reload] = useMedia(fetch, onSessionExpired);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  const fail = (key: MediaErrorKey, sessionExpired = false) => {
    if (sessionExpired) onSessionExpired();
    setMessage({ key, ok: false });
  };

  const choose = async (pick: () => Promise<PickOutcome>) => {
    setMessage(null);
    let outcome: PickOutcome;
    try {
      outcome = await pick();
    } catch {
      fail("media.errors.unexpected");
      return;
    }
    if (outcome.status === "canceled") return;
    if (outcome.status === "denied") {
      fail("media.errors.permissionDenied");
      return;
    }
    const invalid = checkPhoto(outcome.file);
    if (invalid !== undefined) {
      fail(invalid);
      return;
    }
    setBusy(true);
    const result = await mediaApi.uploadPhoto(token, outcome.file);
    setBusy(false);
    if (!result.ok) {
      const view = describeMediaError(result.error);
      fail(view.key, view.sessionExpired);
      return;
    }
    setImageFailed(false);
    setLoad({ status: "ready", value: { photo: result.data.photo } });
    setMessage({ key: "media.photo.saved", ok: true });
  };

  const remove = () =>
    confirm(
      t("media.confirmDelete.photoTitle"),
      t("media.confirmDelete.message"),
      t("sections.cancel"),
      t("sections.delete"),
      () => {
        void (async () => {
          setBusy(true);
          setMessage(null);
          const result = await mediaApi.removePhoto(token);
          setBusy(false);
          if (!result.ok && !(result.error.kind === "http" && result.error.status === 404)) {
            const view = describeMediaError(result.error);
            fail(view.key, view.sessionExpired);
            return;
          }
          setLoad({ status: "ready", value: { photo: null } });
          setMessage({ key: "media.photo.removed", ok: true });
        })();
      },
    );

  const photo = load.status === "ready" ? load.value.photo : null;
  const url = photo === null ? null : mediaApi.photoUrl(photo);
  useEffect(() => {
    if (load.status === "ready") onPresence?.(load.value.photo !== null);
  }, [load, onPresence]);

  return (
    <Card title={t("media.photo.title")} icon="camera" collapsible>
      <View style={styles.photoRow}>
        {url !== null && !imageFailed ? (
          <PrivateSource url={url} token={token}>
            {(source) => (
              <Image
                source={source}
                style={styles.avatar}
                accessibilityLabel={t("media.photo.alt")}
                onError={() => setImageFailed(true)}
              />
            )}
          </PrivateSource>
        ) : (
          <View
            style={[styles.avatar, styles.initials]}
            accessibilityElementsHidden
            importantForAccessibility="no"
          >
            <AppText variant="subtitle" tone="inverse">
              {initials}
            </AppText>
          </View>
        )}
        <View style={styles.photoText}>
          <AppText tone="muted">{t("media.photo.optional")}</AppText>
          <AppText variant="caption" tone="muted">
            {t("media.photo.hint")}
          </AppText>
        </View>
      </View>
      {!profileExists ? (
        <AppText tone="muted">{t("media.profileFirst")}</AppText>
      ) : load.status === "loading" ? (
        <Loading label={t("sections.loading")} />
      ) : load.status === "error" ? (
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void reload()}
        />
      ) : (
        <>
          {imageFailed ? (
            <AppText variant="caption" tone="danger">
              {t("media.photo.loadFailed")}
            </AppText>
          ) : null}
          {busy ? <Loading label={t("media.uploading")} /> : null}
          <View style={styles.actions}>
            <Button
              label={t(
                photo === null ? "media.photo.fromLibrary" : "media.photo.replaceFromLibrary",
              )}
              variant="secondary"
              size="md"
              icon="image"
              disabled={busy}
              onPress={() => void choose(pickPhotoFromLibrary)}
            />
            <Button
              label={t("media.photo.fromCamera")}
              variant="secondary"
              size="md"
              icon="camera"
              disabled={busy}
              onPress={() => void choose(takePhoto)}
            />
            {photo === null ? null : (
              <Button
                label={t("media.photo.remove")}
                variant="danger"
                size="md"
                disabled={busy}
                onPress={remove}
              />
            )}
          </View>
        </>
      )}
      <Feedback message={message} />
    </Card>
  );
}

/** CV PDF facultatif (CDC §6.2) : nom, taille, date ; ouverture, ajout, remplacement, suppression. */
export function CvCard({
  token,
  language,
  profileExists,
  onSessionExpired,
  onPresence,
}: MediaCardProps & { language: Language }) {
  const { t } = useTranslation();
  const fetch = useCallback(() => mediaApi.getCv(token), [token]);
  const [load, setLoad, reload] = useMedia(fetch, onSessionExpired);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const fail = (key: MediaErrorKey, sessionExpired = false) => {
    if (sessionExpired) onSessionExpired();
    setMessage({ key, ok: false });
  };

  const choose = async () => {
    setMessage(null);
    let outcome: PickOutcome;
    try {
      outcome = await pickCvDocument();
    } catch {
      fail("media.errors.unexpected");
      return;
    }
    if (outcome.status !== "picked") return;
    const invalid = checkCv(outcome.file);
    if (invalid !== undefined) {
      fail(invalid);
      return;
    }
    setBusy(true);
    const result = await mediaApi.uploadCv(token, outcome.file);
    setBusy(false);
    if (!result.ok) {
      const view = describeMediaError(result.error);
      fail(view.key, view.sessionExpired);
      return;
    }
    setLoad({ status: "ready", value: { cv: result.data.cv } });
    setMessage({ key: "media.cv.saved", ok: true });
  };

  const open = async (cv: CandidateCv) => {
    const url = mediaApi.cvUrl(cv);
    if (url === null) {
      fail("media.errors.config");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      if (!(await openCv(url, token))) fail("media.errors.openFailed");
    } catch {
      // Échec du téléchargement : la session ou le fichier ont peut-être changé ; l'état est relu.
      const current = await mediaApi.getCv(token);
      if (!current.ok) {
        const view = describeMediaError(current.error);
        fail(view.key, view.sessionExpired);
      } else {
        setLoad({ status: "ready", value: current.data });
        fail(current.data.cv === null ? "media.errors.notFound" : "media.errors.openFailed");
      }
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    confirm(
      t("media.confirmDelete.cvTitle"),
      t("media.confirmDelete.message"),
      t("sections.cancel"),
      t("sections.delete"),
      () => {
        void (async () => {
          setBusy(true);
          setMessage(null);
          const result = await mediaApi.removeCv(token);
          setBusy(false);
          if (!result.ok && !(result.error.kind === "http" && result.error.status === 404)) {
            const view = describeMediaError(result.error);
            fail(view.key, view.sessionExpired);
            return;
          }
          setLoad({ status: "ready", value: { cv: null } });
          setMessage({ key: "media.cv.removed", ok: true });
        })();
      },
    );

  const cv = load.status === "ready" ? load.value.cv : null;
  const size = cv === null ? null : formatFileSize(cv.sizeBytes);
  useEffect(() => {
    if (load.status === "ready") onPresence?.(load.value.cv !== null);
  }, [load, onPresence]);

  return (
    <Card title={t("media.cv.title")} icon="fileText" collapsible>
      <AppText variant="caption" tone="muted">
        {t("media.cv.hint")}
      </AppText>
      {!profileExists ? (
        <AppText tone="muted">{t("media.profileFirst")}</AppText>
      ) : load.status === "loading" ? (
        <Loading label={t("sections.loading")} />
      ) : load.status === "error" ? (
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void reload()}
        />
      ) : (
        <>
          {cv === null || size === null ? (
            <AppText tone="muted">{t("media.cv.none")}</AppText>
          ) : (
            <View style={styles.cvInfo}>
              <AppText variant="label">{cv.filename}</AppText>
              <AppText variant="caption" tone="muted">
                {t("media.cv.details", {
                  size: t(size.key, { value: size.value }),
                  date: new Date(cv.updatedAt).toLocaleDateString(
                    language === "ar" ? "ar-MA" : "fr-FR",
                  ),
                })}
              </AppText>
            </View>
          )}
          {busy ? <Loading label={t("media.uploading")} /> : null}
          <View style={styles.actions}>
            {cv === null ? (
              <Button
                label={t("media.cv.add")}
                size="md"
                icon="plus"
                disabled={busy}
                onPress={() => void choose()}
              />
            ) : (
              <>
                <Button
                  label={t("media.cv.open")}
                  size="md"
                  icon="fileText"
                  disabled={busy}
                  onPress={() => void open(cv)}
                />
                <Button
                  label={t("media.cv.replace")}
                  variant="secondary"
                  size="md"
                  disabled={busy}
                  onPress={() => void choose()}
                />
                <Button
                  label={t("media.cv.remove")}
                  variant="danger"
                  size="md"
                  disabled={busy}
                  onPress={remove}
                />
              </>
            )}
          </View>
        </>
      )}
      <Feedback message={message} />
    </Card>
  );
}

const styles = StyleSheet.create({
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.border,
  },
  initials: {
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  photoText: {
    flex: 1,
    gap: spacing.xs,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  cvInfo: {
    gap: spacing.xs,
  },
});
