-- Up Migration
-- Streaming adaptatif des vidéos d'annonces (CDC §7.5, §12.1, D-011) : mêmes qualités HLS que les CV vidéo,
-- regroupées dans un objet de stockage ; la vidéo progressive reste la version de secours.
ALTER TABLE professional_campaigns
  ADD COLUMN stream_key text,
  ADD COLUMN stream_size_bytes bigint,
  ADD COLUMN stream_renditions jsonb,
  ADD CONSTRAINT professional_campaigns_stream_key_key UNIQUE (stream_key),
  ADD CONSTRAINT professional_campaigns_stream_check CHECK (
    (stream_key IS NULL AND stream_size_bytes IS NULL AND stream_renditions IS NULL)
    OR (stream_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND stream_size_bytes > 0
      AND jsonb_typeof(stream_renditions) = 'array'
      AND jsonb_array_length(stream_renditions) BETWEEN 1 AND 4)
  );

CREATE OR REPLACE FUNCTION professional_campaigns_queue_released_keys() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO media_storage_deletions (storage_key, reason)
      SELECT key, 'DELETED'
      FROM unnest(ARRAY[OLD.image_key, OLD.video_key, OLD.thumbnail_key, OLD.stream_key]) AS key
      WHERE key IS NOT NULL
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
    RETURN OLD;
  END IF;
  INSERT INTO media_storage_deletions (storage_key, reason)
    SELECT old_key, 'REPLACED'
    FROM (VALUES (OLD.image_key, NEW.image_key), (OLD.video_key, NEW.video_key),
                 (OLD.thumbnail_key, NEW.thumbnail_key), (OLD.stream_key, NEW.stream_key))
      AS keys (old_key, new_key)
    WHERE old_key IS NOT NULL AND old_key IS DISTINCT FROM new_key
    ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  RETURN NEW;
END;
$$;
DROP TRIGGER professional_campaigns_released_keys ON professional_campaigns;
CREATE TRIGGER professional_campaigns_released_keys
  AFTER UPDATE OF image_key, video_key, thumbnail_key, stream_key OR DELETE ON professional_campaigns
  FOR EACH ROW EXECUTE FUNCTION professional_campaigns_queue_released_keys();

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
  UNION ALL SELECT thumbnail_key FROM professional_campaigns WHERE thumbnail_key IS NOT NULL
  UNION ALL SELECT stream_key FROM video_cvs WHERE stream_key IS NOT NULL
  UNION ALL SELECT stream_key FROM applications WHERE stream_key IS NOT NULL
  UNION ALL SELECT storage_key FROM video_upload_chunks
  UNION ALL SELECT stream_key FROM professional_campaigns WHERE stream_key IS NOT NULL;

-- Down Migration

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
  UNION ALL SELECT thumbnail_key FROM professional_campaigns WHERE thumbnail_key IS NOT NULL
  UNION ALL SELECT stream_key FROM video_cvs WHERE stream_key IS NOT NULL
  UNION ALL SELECT stream_key FROM applications WHERE stream_key IS NOT NULL
  UNION ALL SELECT storage_key FROM video_upload_chunks;
-- Objets de streaming des annonces : mis en file de suppression avant le retrait des colonnes.
INSERT INTO media_storage_deletions (storage_key, reason)
  SELECT stream_key, 'DELETED' FROM professional_campaigns WHERE stream_key IS NOT NULL
  ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
DROP TRIGGER professional_campaigns_released_keys ON professional_campaigns;
CREATE OR REPLACE FUNCTION professional_campaigns_queue_released_keys() RETURNS trigger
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
ALTER TABLE professional_campaigns
  DROP CONSTRAINT professional_campaigns_stream_check,
  DROP CONSTRAINT professional_campaigns_stream_key_key,
  DROP COLUMN stream_renditions,
  DROP COLUMN stream_size_bytes,
  DROP COLUMN stream_key;
