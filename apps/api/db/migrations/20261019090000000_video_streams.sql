-- Up Migration
-- Streaming adaptatif des CV vidéo (CDC §12.1 « streaming adaptatif et contrôle d'accès », §12.2 « connexion mobile
-- moyenne ») : plusieurs qualités HLS (fMP4) regroupées dans UN objet de stockage ; listes de lecture par qualité
-- (plages d'octets de cet objet) en JSON. La vidéo progressive existante reste la version de secours.
ALTER TABLE video_cvs
  ADD COLUMN stream_key text,
  ADD COLUMN stream_size_bytes bigint,
  ADD COLUMN stream_sha256 text,
  ADD COLUMN stream_renditions jsonb,
  ADD CONSTRAINT video_cvs_stream_key_key UNIQUE (stream_key),
  ADD CONSTRAINT video_cvs_stream_check CHECK (
    (stream_key IS NULL AND stream_size_bytes IS NULL AND stream_sha256 IS NULL AND stream_renditions IS NULL)
    OR (stream_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND stream_size_bytes > 0
      AND stream_sha256 ~ '^[0-9a-f]{64}$'
      AND jsonb_typeof(stream_renditions) = 'array'
      AND jsonb_array_length(stream_renditions) BETWEEN 1 AND 4)
  );

-- Candidature : copie figée, comme la vidéo progressive (même objet, compté dans les références).
ALTER TABLE applications
  ADD COLUMN stream_key text,
  ADD COLUMN stream_size_bytes bigint,
  ADD COLUMN stream_renditions jsonb,
  ADD CONSTRAINT applications_stream_check CHECK (
    (stream_key IS NULL AND stream_size_bytes IS NULL AND stream_renditions IS NULL)
    OR (stream_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND stream_size_bytes > 0
      AND jsonb_typeof(stream_renditions) = 'array'
      AND jsonb_array_length(stream_renditions) BETWEEN 1 AND 4)
  );
CREATE INDEX applications_stream_key_idx ON applications (stream_key) WHERE stream_key IS NOT NULL;

-- Clé de signature des liens de lecture à durée limitée (§11 « liens d'accès limités dans le temps ») : aléatoire,
-- propre à cette base, partagée par toutes les instances de l'API.
CREATE TABLE media_stream_settings (
  id boolean NOT NULL DEFAULT true,
  signing_key text NOT NULL,
  CONSTRAINT media_stream_settings_pkey PRIMARY KEY (id),
  CONSTRAINT media_stream_settings_single_check CHECK (id),
  CONSTRAINT media_stream_settings_key_check CHECK (signing_key ~ '^[0-9a-f]{64}$')
);
INSERT INTO media_stream_settings (signing_key)
  VALUES (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

CREATE OR REPLACE FUNCTION video_cvs_queue_released_keys() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO media_storage_deletions (storage_key, reason)
      SELECT key, 'DELETED' FROM unnest(ARRAY[OLD.video_key, OLD.thumbnail_key, OLD.stream_key]) AS key
      WHERE key IS NOT NULL
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
    RETURN OLD;
  END IF;
  IF NEW.video_key IS DISTINCT FROM OLD.video_key THEN
    INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.video_key, 'REPLACED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  END IF;
  IF NEW.thumbnail_key IS DISTINCT FROM OLD.thumbnail_key THEN
    INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.thumbnail_key, 'REPLACED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  END IF;
  IF OLD.stream_key IS NOT NULL AND NEW.stream_key IS DISTINCT FROM OLD.stream_key THEN
    INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.stream_key, 'REPLACED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER video_cvs_released_keys ON video_cvs;
CREATE TRIGGER video_cvs_released_keys
  AFTER UPDATE OF video_key, thumbnail_key, stream_key OR DELETE ON video_cvs
  FOR EACH ROW EXECUTE FUNCTION video_cvs_queue_released_keys();

CREATE OR REPLACE FUNCTION applications_queue_released_keys() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO media_storage_deletions (storage_key, reason)
    SELECT key, 'DELETED' FROM unnest(ARRAY[OLD.video_key, OLD.thumbnail_key, OLD.cv_key, OLD.stream_key]) AS key
    WHERE key IS NOT NULL
    ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  RETURN OLD;
END;
$$;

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
  UNION ALL SELECT stream_key FROM applications WHERE stream_key IS NOT NULL;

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
  UNION ALL SELECT thumbnail_key FROM professional_campaigns WHERE thumbnail_key IS NOT NULL;
-- Les objets de streaming deviennent non référencés : mis en file de suppression avant le retrait des colonnes.
INSERT INTO media_storage_deletions (storage_key, reason)
  SELECT stream_key, 'DELETED' FROM video_cvs WHERE stream_key IS NOT NULL
  UNION SELECT stream_key, 'DELETED' FROM applications WHERE stream_key IS NOT NULL
  ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
CREATE OR REPLACE FUNCTION applications_queue_released_keys() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO media_storage_deletions (storage_key, reason)
    SELECT key, 'DELETED' FROM unnest(ARRAY[OLD.video_key, OLD.thumbnail_key, OLD.cv_key]) AS key
    WHERE key IS NOT NULL
    ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  RETURN OLD;
END;
$$;
DROP TRIGGER video_cvs_released_keys ON video_cvs;
CREATE OR REPLACE FUNCTION video_cvs_queue_released_keys() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO media_storage_deletions (storage_key, reason)
      VALUES (OLD.video_key, 'DELETED'), (OLD.thumbnail_key, 'DELETED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
    RETURN OLD;
  END IF;
  IF NEW.video_key IS DISTINCT FROM OLD.video_key THEN
    INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.video_key, 'REPLACED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  END IF;
  IF NEW.thumbnail_key IS DISTINCT FROM OLD.thumbnail_key THEN
    INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.thumbnail_key, 'REPLACED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER video_cvs_released_keys AFTER UPDATE OF video_key, thumbnail_key OR DELETE ON video_cvs
  FOR EACH ROW EXECUTE FUNCTION video_cvs_queue_released_keys();
DROP TABLE media_stream_settings;
DROP INDEX applications_stream_key_idx;
ALTER TABLE applications
  DROP CONSTRAINT applications_stream_check,
  DROP COLUMN stream_renditions,
  DROP COLUMN stream_size_bytes,
  DROP COLUMN stream_key;
ALTER TABLE video_cvs
  DROP CONSTRAINT video_cvs_stream_check,
  DROP CONSTRAINT video_cvs_stream_key_key,
  DROP COLUMN stream_renditions,
  DROP COLUMN stream_sha256,
  DROP COLUMN stream_size_bytes,
  DROP COLUMN stream_key;
