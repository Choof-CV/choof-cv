-- Lot 3.D — Photo de profil (facultative) et CV PDF (facultatif) du candidat (CDC §6.2 ; §11 « stockage privé
-- des médias »). Les octets des fichiers sont dans le stockage objet (S3), JAMAIS dans PostgreSQL : la base ne
-- garde que la clé de stockage (générée par le serveur) et les métadonnées validées. Aucune donnée insérée.
-- Hors périmètre : vidéo (§6.3), pièces jointes de messagerie, antivirus (O-020).

-- Up Migration

-- Au plus un fichier actif par candidat et par usage (une photo, un CV) : clé primaire (user_id, purpose).
CREATE TABLE candidate_media (
  user_id uuid NOT NULL,
  purpose text NOT NULL,
  storage_key text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  width integer,
  height integer,
  -- Nom d'affichage du CV, nettoyé (jamais un chemin) ; NULL pour la photo.
  original_filename text,
  sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_media_pkey PRIMARY KEY (user_id, purpose),
  CONSTRAINT candidate_media_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT candidate_media_storage_key_key UNIQUE (storage_key),
  CONSTRAINT candidate_media_storage_key_check CHECK (
    storage_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  CONSTRAINT candidate_media_purpose_check CHECK (purpose IN ('PROFILE_PHOTO', 'CV_PDF')),
  CONSTRAINT candidate_media_sha256_check CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- Photo : JPEG, PNG ou WebP, 5 Mio au plus, dimensions connues (64 à 10 000 pixels de côté).
  -- CV : PDF, 10 Mio au plus, nom d'affichage sans caractère de contrôle ni séparateur de chemin.
  CONSTRAINT candidate_media_content_check CHECK (
    (purpose = 'PROFILE_PHOTO'
      AND mime_type IN ('image/jpeg', 'image/png', 'image/webp')
      AND size_bytes BETWEEN 1 AND 5242880
      AND width BETWEEN 64 AND 10000 AND height BETWEEN 64 AND 10000
      AND original_filename IS NULL)
    OR (purpose = 'CV_PDF'
      AND mime_type = 'application/pdf'
      AND size_bytes BETWEEN 1 AND 10485760
      AND width IS NULL AND height IS NULL
      AND original_filename ~ '[^[:space:]]' AND original_filename !~ '[[:cntrl:]/\\]'
      AND char_length(original_filename) <= 150)
  ),
  CONSTRAINT candidate_media_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER candidate_media_touch BEFORE UPDATE ON candidate_media
  FOR EACH ROW EXECUTE FUNCTION referential_touch();
CREATE TRIGGER candidate_media_owner_immutable BEFORE UPDATE OF user_id ON candidate_media
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Objets de stockage à supprimer (aucun fichier orphelin) : clé remplacée, fichier supprimé — y compris par
-- la suppression en cascade d'un profil —, ou envoi en cours (enregistré AVANT l'écriture de l'objet, retiré
-- une fois la référence en base validée). L'API supprime l'objet puis la ligne ; en cas d'échec, la ligne
-- reste pour une nouvelle tentative (purge des entrées en attente).
CREATE TABLE media_storage_deletions (
  storage_key text NOT NULL,
  reason text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_storage_deletions_pkey PRIMARY KEY (storage_key),
  CONSTRAINT media_storage_deletions_reason_check CHECK (reason IN ('REPLACED', 'DELETED', 'UPLOAD_PENDING')),
  CONSTRAINT media_storage_deletions_attempts_check CHECK (attempts >= 0)
);
CREATE INDEX media_storage_deletions_created_at_idx ON media_storage_deletions (created_at);

-- Toute clé qui cesse d'être référencée (remplacement, suppression, cascade) est mise en file, dans la même
-- transaction que la modification de la référence.
CREATE FUNCTION candidate_media_queue_released_key() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.storage_key, 'DELETED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
    RETURN OLD;
  END IF;
  IF NEW.storage_key IS DISTINCT FROM OLD.storage_key THEN
    INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.storage_key, 'REPLACED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER candidate_media_released_key AFTER UPDATE OF storage_key OR DELETE ON candidate_media
  FOR EACH ROW EXECUTE FUNCTION candidate_media_queue_released_key();

-- Down Migration

DROP TABLE candidate_media;
DROP FUNCTION candidate_media_queue_released_key();
DROP TABLE media_storage_deletions;
