import * as ImagePicker from "expo-image-picker";
import { PrivateSource } from "../usePrivateSource.tsx";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, StyleSheet, View } from "react-native";
import { AppText, Button, Loading } from "../../components/index.ts";
import { pickOutcome, type PickOutcome } from "../../services/candidateMedia/index.ts";
import {
  type Campaign,
  campaignsApi,
  describeCampaignMediaError,
} from "../../services/campaigns/index.ts";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import {
  importVideo,
  recordVideo,
  thumbnailOf,
  type VideoPick,
} from "../candidate/video/videoDevice.ts";
import { VideoPlayer } from "../candidate/video/VideoCvParts.tsx";

/** Durée maximale proposée à l'enregistrement ; l'API applique la limite réglée par l'administration. */
const MAX_VIDEO_SECONDS = 90;
const POLL_MS = 4000;

/** Image d'annonce : sélecteur du système, sans recadrage imposé, sans métadonnées (l'API les retire aussi). */
async function pickCampaignImage(): Promise<PickOutcome> {
  return pickOutcome(
    await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
      exif: false,
    }),
    { name: "image.jpg", mimeType: "image/jpeg" },
  );
}

/** Durée d'affichage d'une image d'annonce à partir de laquelle elle compte comme « vue » (§7.5). */
const IMAGE_VIEW_MS = 1000;

/**
 * Médias d'une annonce (§7.5) : vidéo verticale traitée, sinon image ; rien si l'annonce n'en a pas. `onViewed` :
 * vue réelle, une fois (vidéo lue au moins 2 s, ou image affichée au moins 1 s).
 */
export function CampaignMediaView({
  campaign,
  scope,
  token,
  onViewed,
}: {
  campaign: Campaign;
  scope: "recruiter" | "candidate";
  token: string;
  onViewed?: () => void;
}) {
  const { t } = useTranslation();
  const { image, video } = campaign.media;
  const imageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (imageTimer.current !== null) clearTimeout(imageTimer.current);
    },
    [],
  );
  const videoUrl = campaignsApi.playbackUrl(campaign, scope);
  const imageUrl = campaignsApi.mediaUrl(campaign, scope, "image");
  return (
    <View style={styles.block}>
      {video?.status === "READY" && videoUrl !== null ? (
        <VideoPlayer uri={videoUrl} token={token} onWatched={onViewed} />
      ) : null}
      {video?.status !== "READY" && image !== null && imageUrl !== null ? (
        <PrivateSource url={imageUrl} token={token}>
          {(source) => (
            <Image
              source={source}
              style={[
                styles.image,
                { aspectRatio: image.height === 0 ? 1 : image.width / image.height },
              ]}
              resizeMode="cover"
              accessibilityLabel={t("campaigns.media.image")}
              onLoad={() => {
                if (onViewed === undefined || imageTimer.current !== null) return;
                imageTimer.current = setTimeout(onViewed, IMAGE_VIEW_MS);
              }}
            />
          )}
        </PrivateSource>
      ) : null}
      {scope === "recruiter" && video !== null && video.status !== "READY" ? (
        <AppText variant="caption" tone={video.status === "FAILED" ? "danger" : "muted"}>
          {t(`campaigns.media.videoStatus.${video.status}`)}
        </AppText>
      ) : null}
    </View>
  );
}

/**
 * Édition des médias d'une annonce en brouillon : image (ajout, remplacement, retrait) et vidéo verticale
 * (enregistrement ou import, envoi, retrait). Suivi du traitement de la vidéo jusqu'à « prête ».
 */
export function CampaignMediaEditor({
  campaign,
  token,
  onChanged,
  onSessionExpired,
}: {
  campaign: Campaign;
  token: string;
  onChanged: (campaign: Campaign) => void;
  onSessionExpired: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const processing = campaign.media.video?.status === "PROCESSING";

  const reload = async () => {
    const result = await campaignsApi.get(token, campaign.id);
    if (result.ok) onChanged(result.data.campaign);
  };

  // Suivi du traitement en arrière-plan de la vidéo.
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => {
      void campaignsApi.get(token, campaign.id).then((result) => {
        if (result.ok) onChanged(result.data.campaign);
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [processing, token, campaign.id, onChanged]);

  const run = async (
    work: () => Promise<
      { ok: true } | { ok: false; error: Parameters<typeof describeCampaignMediaError>[0] }
    >,
  ) => {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      if (!result.ok) {
        const view = describeCampaignMediaError(result.error);
        if (view.sessionExpired) onSessionExpired();
        setError(t(view.key));
        return;
      }
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const addImage = async () => {
    const outcome = await pickCampaignImage().catch(() => null);
    if (outcome === null) {
      setError(t("campaigns.media.errors.pickerFailed"));
      return;
    }
    if (outcome.status !== "picked") return;
    await run(() => campaignsApi.uploadImage(token, campaign.id, outcome.file));
  };

  const addVideo = async (pick: (max: number) => Promise<VideoPick>) => {
    let outcome: VideoPick;
    try {
      outcome = await pick(MAX_VIDEO_SECONDS);
    } catch {
      setError(t("campaigns.media.errors.pickerFailed"));
      return;
    }
    if (outcome.status === "canceled") return;
    if (outcome.status === "denied") {
      setError(t("campaigns.media.errors.permissionDenied"));
      return;
    }
    const video = outcome.video;
    let thumbnail;
    try {
      thumbnail = await thumbnailOf(video);
    } catch {
      setError(t("campaigns.media.errors.invalid"));
      return;
    }
    await run(() => campaignsApi.uploadVideo(token, campaign.id, video, thumbnail));
  };

  const { image, video } = campaign.media;
  return (
    <View style={styles.block}>
      <AppText variant="caption" tone="muted">
        {t("campaigns.media.hint")}
      </AppText>
      <CampaignMediaView campaign={campaign} scope="recruiter" token={token} />
      {busy ? <Loading label={t("campaigns.media.uploading")} /> : null}
      <View style={styles.actions}>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          label={t(image === null ? "campaigns.media.addImage" : "campaigns.media.replaceImage")}
          onPress={() => void addImage()}
        />
        {image !== null ? (
          <Button
            size="sm"
            variant="tertiary"
            disabled={busy}
            label={t("campaigns.media.removeImage")}
            onPress={() => void run(() => campaignsApi.removeImage(token, campaign.id))}
          />
        ) : null}
      </View>
      <View style={styles.actions}>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          label={t("campaigns.media.recordVideo")}
          onPress={() => void addVideo(recordVideo)}
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          label={t("campaigns.media.importVideo")}
          onPress={() => void addVideo(importVideo)}
        />
        {video !== null ? (
          <Button
            size="sm"
            variant="tertiary"
            disabled={busy}
            label={t("campaigns.media.removeVideo")}
            onPress={() => void run(() => campaignsApi.removeVideo(token, campaign.id))}
          />
        ) : null}
      </View>
      {error !== null ? (
        <AppText tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.sm,
  },
  image: {
    width: "100%",
    maxHeight: 420,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
});
