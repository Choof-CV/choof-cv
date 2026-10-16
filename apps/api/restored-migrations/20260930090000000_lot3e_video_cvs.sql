-- Lot 3.E — CV vidéo du candidat (CDC §6.3). Vidéo et miniature dans le stockage objet privé (celui du
-- Lot 3.D, D-041 en développement ; production : D-009), JAMAIS dans PostgreSQL. Statuts du CDC uniquement :
-- brouillon, en cours de traitement, publié, refusé, archivé. Transcodage, streaming adaptatif et fournisseur
-- vidéo : D-010, D-011, O-003, O-025 (non décidés). Modération : A7, lot ultérieur.

-- Up Migration

-- Paramètres réglables par l'administration (§6.3 « durée cible configurable par l'administrateur »).
-- Une seule ligne. Valeurs de départ : recommandation MVP du CDC (30 à 90 s) ; durée minimale : O-028.
CREATE TABLE video_cv_settings (
  id boolean NOT NULL DEFAULT true,
  min_duration_seconds integer NOT NULL,
  max_duration_seconds integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT video_cv_settings_pkey PRIMARY KEY (id),
  CONSTRAINT video_cv_settings_single_row_check CHECK (id),
  CONSTRAINT video_cv_settings_durations_check CHECK (
    min_duration_seconds >= 1 AND max_duration_seconds <= 600
    AND max_duration_seconds >= min_duration_seconds
  )
);
INSERT INTO video_cv_settings (min_duration_seconds, max_duration_seconds) VALUES (30, 90);

CREATE TABLE video_cvs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'PROCESSING',
  title text,
  -- Catégorie métier (§6.3) : référentiel `occupations` (LOT 08).
  occupation_id uuid,
  video_key text NOT NULL,
  video_mime text NOT NULL,
  video_size_bytes bigint NOT NULL,
  video_sha256 text NOT NULL,
  duration_ms integer NOT NULL,
  -- Dimensions d'affichage (rotation appliquée).
  width integer NOT NULL,
  height integer NOT NULL,
  thumbnail_key text NOT NULL,
  thumbnail_mime text NOT NULL,
  thumbnail_size_bytes integer NOT NULL,
  thumbnail_width integer NOT NULL,
  thumbnail_height integer NOT NULL,
  -- Motif codé d'un refus ; refus de modération : lot ultérieur (A7).
  refusal_reason text,
  processing_attempts integer NOT NULL DEFAULT 0,
  processed_at timestamptz,
  published_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT video_cvs_pkey PRIMARY KEY (id),
  CONSTRAINT video_cvs_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT video_cvs_occupation_id_fkey FOREIGN KEY (occupation_id)
    REFERENCES occupations (id) ON DELETE RESTRICT,
  CONSTRAINT video_cvs_video_key_key UNIQUE (video_key),
  CONSTRAINT video_cvs_thumbnail_key_key UNIQUE (thumbnail_key),
  CONSTRAINT video_cvs_status_check CHECK (
    status IN ('DRAFT', 'PROCESSING', 'PUBLISHED', 'REFUSED', 'ARCHIVED')
  ),
  CONSTRAINT video_cvs_title_check CHECK (
    title ~ '[^[:space:]]' AND title !~ '[[:cntrl:]]' AND char_length(title) <= 80
  ),
  CONSTRAINT video_cvs_keys_check CHECK (
    video_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND thumbnail_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND video_key <> thumbnail_key
  ),
  -- Vidéo MP4 ou MOV, 100 Mio au plus (envoi par l'API, D-012), format vertical (O-010).
  CONSTRAINT video_cvs_video_check CHECK (
    video_mime IN ('video/mp4', 'video/quicktime')
    AND video_size_bytes BETWEEN 1 AND 104857600
    AND video_sha256 ~ '^[0-9a-f]{64}$'
    AND duration_ms > 0
    AND width > 0 AND height > width
  ),
  CONSTRAINT video_cvs_thumbnail_check CHECK (
    thumbnail_mime IN ('image/jpeg', 'image/png', 'image/webp')
    AND thumbnail_size_bytes BETWEEN 1 AND 5242880
    AND thumbnail_width BETWEEN 64 AND 10000 AND thumbnail_height BETWEEN 64 AND 10000
  ),
  -- Cohérence des statuts : motif si et seulement si refusé ; traité avant brouillon ou publication ;
  -- publication complète (titre, catégorie ; compétences vérifiées par l'API) ; date d'archivage.
  CONSTRAINT video_cvs_refusal_check CHECK (
    (status = 'REFUSED') = (refusal_reason IS NOT NULL)
    AND refusal_reason IN ('PROCESSING_FAILED')
  ),
  CONSTRAINT video_cvs_processed_check CHECK (status NOT IN ('DRAFT', 'PUBLISHED') OR processed_at IS NOT NULL),
  CONSTRAINT video_cvs_published_check CHECK (
    (status = 'PUBLISHED') = (published_at IS NOT NULL)
    AND (status <> 'PUBLISHED' OR (title IS NOT NULL AND occupation_id IS NOT NULL))
  ),
  CONSTRAINT video_cvs_archived_check CHECK ((status = 'ARCHIVED') = (archived_at IS NOT NULL)),
  CONSTRAINT video_cvs_attempts_check CHECK (processing_attempts >= 0),
  CONSTRAINT video_cvs_timestamps_check CHECK (updated_at >= created_at)
);
-- Un seul CV vidéo en cours (non archivé) par candidat : le remplacer ou l'archiver avant d'en créer un autre.
CREATE UNIQUE INDEX video_cvs_current_key ON video_cvs (user_id) WHERE status <> 'ARCHIVED';
CREATE INDEX video_cvs_user_created_idx ON video_cvs (user_id, created_at DESC);
-- Reprise du traitement en arrière-plan (redémarrage, échec transitoire).
CREATE INDEX video_cvs_processing_idx ON video_cvs (updated_at) WHERE status = 'PROCESSING';
CREATE INDEX video_cvs_occupation_id_idx ON video_cvs (occupation_id);
CREATE TRIGGER video_cvs_touch BEFORE UPDATE ON video_cvs
  FOR EACH ROW EXECUTE FUNCTION referential_touch();
CREATE TRIGGER video_cvs_owner_immutable BEFORE UPDATE OF user_id ON video_cvs
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Compétences mises en avant (§6.3) : référentiel `skills` ; propriétaire déterminé par la vidéo.
CREATE TABLE video_cv_skills (
  video_cv_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  CONSTRAINT video_cv_skills_pkey PRIMARY KEY (video_cv_id, skill_id),
  CONSTRAINT video_cv_skills_video_cv_id_fkey FOREIGN KEY (video_cv_id)
    REFERENCES video_cvs (id) ON DELETE CASCADE,
  CONSTRAINT video_cv_skills_skill_id_fkey FOREIGN KEY (skill_id)
    REFERENCES skills (id) ON DELETE RESTRICT
);
CREATE INDEX video_cv_skills_skill_id_idx ON video_cv_skills (skill_id);

-- Clés libérées (remplacement, suppression, cascade) : même file que le Lot 3.D, même transaction.
CREATE FUNCTION video_cvs_queue_released_keys() RETURNS trigger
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

-- Toutes les clés de stockage encore référencées : une clé listée ici n'est jamais supprimée du stockage.
CREATE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs;

-- Down Migration

DROP VIEW media_storage_references;
DROP TABLE video_cv_skills;
DROP TABLE video_cvs;
DROP FUNCTION video_cvs_queue_released_keys();
DROP TABLE video_cv_settings;
