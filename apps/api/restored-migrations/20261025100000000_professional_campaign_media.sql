-- Up Migration
CREATE TABLE professional_campaign_media (
  campaign_id uuid PRIMARY KEY REFERENCES professional_campaigns(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('IMAGE','VIDEO')),
  status text NOT NULL CHECK (status IN ('PROCESSING','READY','FAILED')),
  storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^candidate-media/[0-9a-f-]{36}$'),
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  width integer NOT NULL CHECK (width > 0), height integer NOT NULL CHECK (height > 0),
  duration_ms integer,
  thumbnail_key text UNIQUE CHECK (thumbnail_key ~ '^candidate-media/[0-9a-f-]{36}$'),
  thumbnail_mime text, thumbnail_size_bytes integer,
  processing_attempts integer NOT NULL DEFAULT 0 CHECK (processing_attempts >= 0),
  processing_token uuid, processing_claimed_until timestamptz, next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind='IMAGE' AND mime_type IN ('image/jpeg','image/png') AND duration_ms IS NULL AND status='READY' AND thumbnail_key IS NULL)
      OR (kind='VIDEO' AND mime_type IN ('video/mp4','video/quicktime') AND duration_ms BETWEEN 1000 AND 91000)),
  CHECK ((thumbnail_key IS NULL AND thumbnail_mime IS NULL AND thumbnail_size_bytes IS NULL)
      OR (thumbnail_key IS NOT NULL AND thumbnail_mime IN ('image/jpeg','image/png') AND thumbnail_size_bytes > 0)),
  CHECK (kind<>'VIDEO' OR status<>'READY' OR thumbnail_key IS NOT NULL)
);
CREATE INDEX professional_campaign_media_processing_idx ON professional_campaign_media(next_attempt_at) WHERE status='PROCESSING';

CREATE FUNCTION professional_campaign_media_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.storage_key IS DISTINCT FROM NEW.storage_key THEN
    INSERT INTO media_storage_deletions(storage_key,reason) VALUES(OLD.storage_key,'DELETED')
      ON CONFLICT(storage_key) DO UPDATE SET reason=EXCLUDED.reason;
  END IF;
  IF OLD.thumbnail_key IS NOT NULL AND (TG_OP='DELETE' OR OLD.thumbnail_key IS DISTINCT FROM NEW.thumbnail_key) THEN
    INSERT INTO media_storage_deletions(storage_key,reason) VALUES(OLD.thumbnail_key,'DELETED')
      ON CONFLICT(storage_key) DO UPDATE SET reason=EXCLUDED.reason;
  END IF;
  RETURN NULL;
END $$;
ALTER FUNCTION professional_campaign_media_release() SET search_path = pg_catalog, public;
CREATE TRIGGER professional_campaign_media_released AFTER UPDATE OF storage_key,thumbnail_key OR DELETE ON professional_campaign_media
  FOR EACH ROW EXECUTE FUNCTION professional_campaign_media_release();
CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs
  UNION ALL SELECT video_key FROM applications
  UNION ALL SELECT thumbnail_key FROM applications
  UNION ALL SELECT cv_key FROM applications WHERE cv_key IS NOT NULL
  UNION ALL SELECT logo_key FROM companies WHERE logo_key IS NOT NULL
  UNION ALL SELECT attachment_key FROM messages WHERE attachment_key IS NOT NULL
  UNION ALL SELECT storage_key FROM professional_campaign_media
  UNION ALL SELECT thumbnail_key FROM professional_campaign_media WHERE thumbnail_key IS NOT NULL;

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
DROP TABLE professional_campaign_media;
DROP FUNCTION professional_campaign_media_release();
