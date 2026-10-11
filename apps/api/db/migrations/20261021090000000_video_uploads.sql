-- Up Migration
-- Reprise d'un téléversement interrompu (CDC §12.2 « reprise d'un téléversement interrompu ou message d'erreur
-- clair ») : la vidéo est envoyée par morceaux, chacun conservé dans le stockage privé ; après une coupure,
-- l'application demande ce qui a été reçu et reprend à cet endroit. Une session par candidat, valable 24 h.
CREATE TABLE video_uploads (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  size_bytes bigint NOT NULL,
  mime_type text NOT NULL,
  received_bytes bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  CONSTRAINT video_uploads_pkey PRIMARY KEY (id),
  CONSTRAINT video_uploads_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT video_uploads_size_check CHECK (size_bytes BETWEEN 1 AND 104857600),
  CONSTRAINT video_uploads_mime_check CHECK (mime_type IN ('video/mp4', 'video/quicktime')),
  CONSTRAINT video_uploads_received_check CHECK (received_bytes BETWEEN 0 AND size_bytes),
  CONSTRAINT video_uploads_expiry_check CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX video_uploads_user_key ON video_uploads (user_id);
CREATE INDEX video_uploads_expires_at_idx ON video_uploads (expires_at);

-- Morceaux reçus, dans l'ordre (position dans le fichier) : un objet de stockage chacun.
CREATE TABLE video_upload_chunks (
  upload_id uuid NOT NULL,
  position bigint NOT NULL,
  size_bytes integer NOT NULL,
  storage_key text NOT NULL,
  CONSTRAINT video_upload_chunks_pkey PRIMARY KEY (upload_id, position),
  CONSTRAINT video_upload_chunks_upload_id_fkey FOREIGN KEY (upload_id)
    REFERENCES video_uploads (id) ON DELETE CASCADE,
  CONSTRAINT video_upload_chunks_storage_key_key UNIQUE (storage_key),
  CONSTRAINT video_upload_chunks_position_check CHECK (position >= 0),
  CONSTRAINT video_upload_chunks_size_check CHECK (size_bytes BETWEEN 1 AND 2097152),
  CONSTRAINT video_upload_chunks_key_check CHECK (
    storage_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  )
);

-- Session terminée, abandonnée ou expirée (ou compte effacé) : ses morceaux passent dans la file de suppression.
CREATE FUNCTION video_upload_chunks_queue_released_key() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.storage_key, 'DELETED')
    ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  RETURN OLD;
END;
$$;
CREATE TRIGGER video_upload_chunks_released_key AFTER DELETE ON video_upload_chunks
  FOR EACH ROW EXECUTE FUNCTION video_upload_chunks_queue_released_key();

-- Morceaux d'une session en cours : référencés, donc jamais supprimés du stockage avant la fin de la session.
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
  UNION ALL SELECT stream_key FROM applications WHERE stream_key IS NOT NULL;
-- Morceaux en attente : mis en file de suppression (déclencheur) avant le retrait des tables.
DELETE FROM video_upload_chunks;
DROP TRIGGER video_upload_chunks_released_key ON video_upload_chunks;
DROP FUNCTION video_upload_chunks_queue_released_key();
DROP TABLE video_upload_chunks;
DROP TABLE video_uploads;
