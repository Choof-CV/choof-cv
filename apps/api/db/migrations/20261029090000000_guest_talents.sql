-- Up Migration
-- Fil public des CV vidéo, visible sans compte (demande de Choof CV du 08/10/2026 ; ajout au périmètre du CDC,
-- validation écrite demandée à Choof CV). Uniquement les vidéos que le candidat a choisi de partager : choix
-- désactivé par défaut, y compris pour toutes les vidéos existantes ; distinct de la visibilité du profil (§6.2).
-- Consentement daté et rattaché à la version du texte d'explication affiché ; révocable. La modération peut
-- retirer une vidéo du fil public, avec un motif, sans toucher au reste de son usage (§10).
ALTER TABLE video_cvs
  ADD COLUMN public_listing boolean NOT NULL DEFAULT false,
  ADD COLUMN public_listing_consented_at timestamptz,
  ADD COLUMN public_listing_text_version text,
  ADD COLUMN public_listing_blocked_at timestamptz,
  ADD COLUMN public_listing_blocked_reason text,
  ADD CONSTRAINT video_cvs_public_listing_consent_check CHECK (
    NOT public_listing OR (public_listing_consented_at IS NOT NULL AND public_listing_text_version IS NOT NULL
      AND public_listing_blocked_at IS NULL)
  ),
  ADD CONSTRAINT video_cvs_public_listing_text_version_check CHECK (
    public_listing_text_version IS NULL OR char_length(public_listing_text_version) BETWEEN 1 AND 32
  ),
  ADD CONSTRAINT video_cvs_public_listing_block_check CHECK (
    (public_listing_blocked_at IS NULL) = (public_listing_blocked_reason IS NULL)
  ),
  ADD CONSTRAINT video_cvs_public_listing_blocked_reason_check CHECK (
    public_listing_blocked_reason IS NULL OR char_length(public_listing_blocked_reason) BETWEEN 1 AND 1000
  );

-- Pagination du fil public : publications les plus récentes d'abord.
CREATE INDEX video_cvs_public_feed_idx ON video_cvs (published_at DESC, id DESC)
  WHERE public_listing AND status = 'PUBLISHED';

-- Down Migration

DROP INDEX video_cvs_public_feed_idx;
ALTER TABLE video_cvs
  DROP CONSTRAINT video_cvs_public_listing_blocked_reason_check,
  DROP CONSTRAINT video_cvs_public_listing_block_check,
  DROP CONSTRAINT video_cvs_public_listing_text_version_check,
  DROP CONSTRAINT video_cvs_public_listing_consent_check,
  DROP COLUMN public_listing_blocked_reason,
  DROP COLUMN public_listing_blocked_at,
  DROP COLUMN public_listing_text_version,
  DROP COLUMN public_listing_consented_at,
  DROP COLUMN public_listing;
