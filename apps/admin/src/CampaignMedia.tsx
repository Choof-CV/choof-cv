import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { campaignViewSchema } from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import { ErrorState, failure } from "./ui.tsx";

type Campaign = z.infer<typeof campaignViewSchema>;

/** The same private campaign file is inspectable by staff before and after withdrawal. */
export function PrivateCampaignMedia({ campaign }: { campaign: Campaign }) {
  const { api, session } = useAdmin();
  const media = campaign.media;
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setUrl("");
    setError("");
    if (media?.status === "READY") {
      void api
        .media(
          `/v1/admin/campaigns/${encodeURIComponent(campaign.id)}/media/content`,
          session.token,
          controller.signal,
        )
        .then((blob) => {
          if (controller.signal.aborted) return;
          const expected = media.kind === "VIDEO" ? "video/" : "image/";
          if (blob.size === 0 || !blob.type.startsWith(expected))
            throw new Error("Le fichier reçu ne correspond pas au média de l’annonce.");
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) setError(failure(err));
        });
    }
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [api, session.token, campaign.id, media?.updatedAt, media?.kind, media?.status, revision]);
  useEffect(() => {
    const pauseHidden = () => {
      if (document.visibilityState !== "visible") video.current?.pause();
    };
    document.addEventListener("visibilitychange", pauseHidden);
    return () => document.removeEventListener("visibilitychange", pauseHidden);
  }, []);
  if (!media) return null;
  if (media.status === "PROCESSING")
    return (
      <p role="status">Vidéo en cours de traitement. Actualisez le dossier pour suivre son état.</p>
    );
  if (media.status === "FAILED")
    return <p className="notice error">Le traitement de ce média a échoué.</p>;
  if (error) return <ErrorState message={error} retry={() => setRevision((value) => value + 1)} />;
  if (!url) return <p role="status">Chargement du média privé…</p>;
  return media.kind === "IMAGE" ? (
    <img className="moderation-image" src={url} alt={`Visuel de l’annonce : ${campaign.title}`} />
  ) : (
    <video
      ref={video}
      className="moderation-video"
      src={url}
      controls
      preload="metadata"
      playsInline
      aria-label={`Vidéo de l’annonce : ${campaign.title}`}
    />
  );
}
