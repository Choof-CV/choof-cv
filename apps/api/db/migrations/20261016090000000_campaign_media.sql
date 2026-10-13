-- Up Migration
-- Médias des annonces professionnelles (CDC §7.5 « Les annonces et publicités peuvent contenir une vidéo
-- verticale, une image, un texte court, un bouton d'action et une date de fin »). Choix de l'utilisateur du
-- 08/10/2026 : vidéo et image, chacune facultative, mêmes contrôles que le CV vidéo (9:16, taille, encodage).
-- Stockage privé (Lot 3.D), file de suppression commune, lecture par l'API uniquement.

ALTER TABLE professional_campaigns
  ADD COLUMN image_key text,
  ADD COLUMN image_mime text,
  ADD COLUMN image_width integer,
  ADD COLUMN image_height integer,
  ADD COLUMN video_key text,
  ADD COLUMN video_mime text,
  ADD COLUMN video_size_bytes bigint,
  ADD COLUMN video_duration_ms integer,
  ADD COLUMN video_width integer,
  ADD COLUMN video_height integer,
  ADD COLUMN thumbnail_key text,
  ADD COLUMN thumbnail_mime text,
  -- Traitement en arrière-plan de la vidéo (même processeur que le CV vidéo) : publication refusée tant
  -- qu'il n'est pas terminé (READY).
  ADD COLUMN video_status text,
  ADD COLUMN video_processing_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN video_uploaded_at timestamptz,
  ADD CONSTRAINT professional_campaigns_image_check CHECK (
    (image_key IS NULL) = (image_mime IS NULL) AND (image_key IS NULL) = (image_width IS NULL)
    AND (image_key IS NULL) = (image_height IS NULL)
  ),
  ADD CONSTRAINT professional_campaigns_image_mime_check CHECK (
    image_mime IN ('image/jpeg', 'image/png', 'image/webp')
  ),
  ADD CONSTRAINT professional_campaigns_video_check CHECK (
    (video_key IS NULL) = (video_mime IS NULL) AND (video_key IS NULL) = (video_size_bytes IS NULL)
    AND (video_key IS NULL) = (video_duration_ms IS NULL) AND (video_key IS NULL) = (video_width IS NULL)
    AND (video_key IS NULL) = (video_height IS NULL) AND (video_key IS NULL) = (thumbnail_key IS NULL)
    AND (video_key IS NULL) = (thumbnail_mime IS NULL) AND (video_key IS NULL) = (video_status IS NULL)
    AND (video_key IS NULL) = (video_uploaded_at IS NULL)
  ),
  ADD CONSTRAINT professional_campaigns_video_status_check CHECK (
    video_status IN ('PROCESSING', 'READY', 'FAILED')
  ),
  ADD CONSTRAINT professional_campaigns_video_attempts_check CHECK (video_processing_attempts >= 0);
CREATE INDEX professional_campaigns_video_processing_idx ON professional_campaigns (video_uploaded_at)
  WHERE video_status = 'PROCESSING';

-- Clés libérées (remplacement, retrait, suppression, cascade de l'entreprise) : même file que le Lot 3.D.
CREATE FUNCTION professional_campaigns_queue_released_keys() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO media_storage_deletions (storage_key, reason)
      SELECT key, 'DELETED' FROM unnest(ARRAY[OLD.image_key, OLD.video_key, OLD.thumbnail_key]) AS key
      WHERE key IS NOT NULL
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
    RETURN OLD;
  END IF;
  INSERT INTO media_storage_deletions (storage_key, reason)
    SELECT old_key, 'REPLACED'
    FROM (VALUES (OLD.image_key, NEW.image_key), (OLD.video_key, NEW.video_key),
                 (OLD.thumbnail_key, NEW.thumbnail_key)) AS keys (old_key, new_key)
    WHERE old_key IS NOT NULL AND old_key IS DISTINCT FROM new_key
    ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  RETURN NEW;
END;
$$;
CREATE TRIGGER professional_campaigns_released_keys
  AFTER UPDATE OF image_key, video_key, thumbnail_key OR DELETE ON professional_campaigns
  FOR EACH ROW EXECUTE FUNCTION professional_campaigns_queue_released_keys();

-- Clés encore référencées : celles des Lots 3.D à 3.J, plus les médias des annonces.
CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs
  UNION ALL SELECT video_key FROM applications
  UNION ALL SELECT thumbnail_key FROM applications
  UNION ALL SELECT cv_key FROM applications WHERE cv_key IS NOT NULL
  UNION ALL SELECT logo_key FROM companies WHERE logo_key IS NOT NULL
  UNION ALL SELECT attachment_key FROM messages WHERE attachment_key IS NOT NULL
  UNION ALL SELECT image_key FROM professional_campaigns WHERE image_key IS NOT NULL
  UNION ALL SELECT video_key FROM professional_campaigns WHERE video_key IS NOT NULL
  UNION ALL SELECT thumbnail_key FROM professional_campaigns WHERE thumbnail_key IS NOT NULL;

-- Down Migration

CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs
  UNION ALL SELECT video_key FROM applications
  UNION ALL SELECT thumbnail_key FROM applications
  UNION ALL SELECT cv_key FROM applications WHERE cv_key IS NOT NULL
  UNION ALL SELECT logo_key FROM companies WHERE logo_key IS NOT NULL
  UNION ALL SELECT attachment_key FROM messages WHERE attachment_key IS NOT NULL;
-- Les fichiers encore référencés par une annonce sont mis en file de suppression avant le retrait des colonnes.
INSERT INTO media_storage_deletions (storage_key, reason)
  SELECT key, 'DELETED' FROM professional_campaigns,
    unnest(ARRAY[image_key, video_key, thumbnail_key]) AS key
  WHERE key IS NOT NULL
  ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
DROP TRIGGER professional_campaigns_released_keys ON professional_campaigns;
DROP FUNCTION professional_campaigns_queue_released_keys();
DROP INDEX professional_campaigns_video_processing_idx;
ALTER TABLE professional_campaigns
  DROP CONSTRAINT professional_campaigns_video_attempts_check,
  DROP CONSTRAINT professional_campaigns_video_status_check,
  DROP CONSTRAINT professional_campaigns_video_check,
  DROP CONSTRAINT professional_campaigns_image_mime_check,
  DROP CONSTRAINT professional_campaigns_image_check,
  DROP COLUMN video_uploaded_at,
  DROP COLUMN video_processing_attempts,
  DROP COLUMN video_status,
  DROP COLUMN thumbnail_mime,
  DROP COLUMN thumbnail_key,
  DROP COLUMN video_height,
  DROP COLUMN video_width,
  DROP COLUMN video_duration_ms,
  DROP COLUMN video_size_bytes,
  DROP COLUMN video_mime,
  DROP COLUMN video_key,
  DROP COLUMN image_height,
  DROP COLUMN image_width,
  DROP COLUMN image_mime,
  DROP COLUMN image_key;
