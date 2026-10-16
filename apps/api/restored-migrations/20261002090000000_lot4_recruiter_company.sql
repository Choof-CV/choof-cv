-- Lot 4 — Espace recruteur et entreprise (CDC §7.1 compte entreprise, §7.4 offres et suivi des candidatures,
-- §13 Entreprise, §15 « Offre » et « Candidature »). Complète les tables du Lot 3.F sans les recréer.
-- Hors périmètre : vérification par l'administrateur (interface d'administration, §10 : lot dédié), invitations
-- et messagerie (§7.4, §9), fil de découverte des candidats (§7.2), multi-collaborateurs (§7.1, évolution).
-- Aucune donnée insérée, sauf la ligne unique des réglages (valeur en attente de décision : O-038).

-- Up Migration

-- Adresses web : https uniquement, 300 caractères au plus, sans espace ni doublon, 5 au plus.
CREATE FUNCTION https_urls_are_valid(urls text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT urls IS NOT NULL
    AND cardinality(urls) <= 5
    AND (cardinality(urls) = 0 OR array_ndims(urls) = 1)
    AND NOT EXISTS (
      SELECT 1 FROM unnest(urls) AS u(value)
      WHERE u.value IS NULL OR u.value !~ '^https://[^[:space:]]+$' OR char_length(u.value) > 300
    )
    AND array_has_no_duplicates(urls)
$$;

-- Fiche entreprise (§7.1 : raison sociale, logo, secteur, ville, taille, description, site et réseaux) et statut
-- de vérification par l'administrateur (§7.1, §10 ; traitement : lot administration).
ALTER TABLE companies
  ADD COLUMN sector_id uuid,
  ADD COLUMN city_id uuid,
  ADD COLUMN size_range text,
  ADD COLUMN description text,
  ADD COLUMN website_url text,
  ADD COLUMN social_urls text[] NOT NULL DEFAULT '{}',
  ADD COLUMN logo_key text,
  ADD COLUMN logo_mime text,
  ADD COLUMN logo_size_bytes integer,
  ADD COLUMN logo_width integer,
  ADD COLUMN logo_height integer,
  ADD COLUMN logo_sha256 text,
  ADD COLUMN verification_status text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN verified_at timestamptz,
  ADD CONSTRAINT companies_sector_id_fkey FOREIGN KEY (sector_id) REFERENCES sectors (id) ON DELETE RESTRICT,
  ADD CONSTRAINT companies_city_id_fkey FOREIGN KEY (city_id) REFERENCES cities (id) ON DELETE RESTRICT,
  -- Taille : tranches d'effectif PROVISOIRES (décision ouverte O-040).
  ADD CONSTRAINT companies_size_range_check CHECK (
    size_range IN ('SIZE_1_9', 'SIZE_10_49', 'SIZE_50_249', 'SIZE_250_PLUS')
  ),
  ADD CONSTRAINT companies_description_check CHECK (
    description ~ '[^[:space:]]' AND char_length(description) <= 3000
  ),
  ADD CONSTRAINT companies_website_url_check CHECK (
    website_url ~ '^https://[^[:space:]]+$' AND char_length(website_url) <= 300
  ),
  ADD CONSTRAINT companies_social_urls_check CHECK (https_urls_are_valid(social_urls)),
  ADD CONSTRAINT companies_logo_key_key UNIQUE (logo_key),
  -- Logo : image JPEG, PNG ou WebP vérifiée par l'API (mêmes règles que la photo de profil, Lot 3.D) ; tout ou rien.
  ADD CONSTRAINT companies_logo_check CHECK (
    (logo_key IS NULL AND logo_mime IS NULL AND logo_size_bytes IS NULL AND logo_width IS NULL
      AND logo_height IS NULL AND logo_sha256 IS NULL)
    OR (logo_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND logo_mime IN ('image/jpeg', 'image/png', 'image/webp')
      AND logo_size_bytes BETWEEN 1 AND 5242880
      AND logo_width BETWEEN 64 AND 10000 AND logo_height BETWEEN 64 AND 10000
      AND logo_sha256 ~ '^[0-9a-f]{64}$')
  ),
  ADD CONSTRAINT companies_verification_status_check CHECK (
    verification_status IN ('PENDING', 'VERIFIED', 'REJECTED', 'RESTRICTED')
  ),
  ADD CONSTRAINT companies_verified_check CHECK ((verification_status = 'VERIFIED') = (verified_at IS NOT NULL));
CREATE INDEX companies_sector_id_idx ON companies (sector_id);
CREATE INDEX companies_city_id_idx ON companies (city_id);

-- Représentant (§7.1 « nom, fonction, téléphone et adresse électronique professionnelle »). Colonnes facultatives
-- en base (lignes antérieures), exigées par l'API à la création et à la modification de l'entreprise.
ALTER TABLE company_members
  ADD COLUMN first_name text,
  ADD COLUMN last_name text,
  ADD COLUMN job_title text,
  ADD COLUMN professional_email text,
  ADD COLUMN professional_phone text,
  ADD CONSTRAINT company_members_first_name_check CHECK (
    first_name ~ '[^[:space:]]' AND first_name !~ '[[:cntrl:]]' AND char_length(first_name) <= 100
  ),
  ADD CONSTRAINT company_members_last_name_check CHECK (
    last_name ~ '[^[:space:]]' AND last_name !~ '[[:cntrl:]]' AND char_length(last_name) <= 100
  ),
  ADD CONSTRAINT company_members_job_title_check CHECK (
    job_title ~ '[^[:space:]]' AND job_title !~ '[[:cntrl:]]' AND char_length(job_title) <= 100
  ),
  ADD CONSTRAINT company_members_professional_email_check CHECK (
    professional_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' AND char_length(professional_email) <= 254
  ),
  ADD CONSTRAINT company_members_professional_phone_check CHECK (professional_phone ~ '^\+[1-9][0-9]{7,14}$');
-- Un recruteur appartient à une seule entreprise au MVP (collaborateurs multiples : évolution, §7.1).
DROP INDEX company_members_user_id_idx;
CREATE UNIQUE INDEX company_members_user_key ON company_members (user_id);

-- Réglages des entreprises (§7.1 « publication illimitée » après vérification ; §10 « limites »). Une seule ligne.
-- NULL : aucune limite appliquée, tant que la valeur n'est pas décidée (O-038).
CREATE TABLE recruiter_settings (
  id boolean NOT NULL DEFAULT true,
  unverified_max_open_offers integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recruiter_settings_pkey PRIMARY KEY (id),
  CONSTRAINT recruiter_settings_single_row_check CHECK (id),
  CONSTRAINT recruiter_settings_unverified_max_open_offers_check CHECK (unverified_max_open_offers >= 0)
);
INSERT INTO recruiter_settings (unverified_max_open_offers) VALUES (NULL);

-- Auteur de chaque changement de statut d'une candidature (§11 « journalisation des actions sensibles », §13).
-- Identifiant d'audit (pas de clé étrangère : l'historique est en ajout seulement). Renseigné par la transaction
-- (`set_config('choofcv.actor', …, true)`) ; à défaut : le candidat pour l'envoi et le retrait (actions qui lui
-- sont réservées), sinon NULL.
ALTER TABLE application_status_history ADD COLUMN changed_by uuid;

CREATE OR REPLACE FUNCTION applications_record_status() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  actor uuid := nullif(current_setting('choofcv.actor', true), '')::uuid;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status = 'WITHDRAWN' THEN
    actor := coalesce(actor, NEW.user_id);
  END IF;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO application_status_history (application_id, from_status, to_status, changed_at, changed_by)
      VALUES (NEW.id, NULL, NEW.status, NEW.status_changed_at, actor);
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO application_status_history (application_id, from_status, to_status, changed_at, changed_by)
      VALUES (NEW.id, OLD.status, NEW.status, NEW.status_changed_at, actor);
  END IF;
  RETURN NULL;
END;
$$;

-- Notes internes (§7.4 « ajouter des notes internes non visibles par le candidat »). Jamais exposées au candidat.
CREATE TABLE application_notes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL,
  author_user_id uuid,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_notes_pkey PRIMARY KEY (id),
  CONSTRAINT application_notes_application_id_fkey FOREIGN KEY (application_id)
    REFERENCES applications (id) ON DELETE CASCADE,
  CONSTRAINT application_notes_author_user_id_fkey FOREIGN KEY (author_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT application_notes_body_check CHECK (body ~ '[^[:space:]]' AND char_length(body) <= 2000)
);
CREATE INDEX application_notes_application_idx ON application_notes (application_id, created_at, id);
CREATE INDEX application_notes_author_user_id_idx ON application_notes (author_user_id);

-- Logo libéré (remplacement, suppression) : même file de suppression que les Lots 3.D à 3.F.
CREATE FUNCTION companies_queue_released_logo() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.logo_key IS NOT NULL THEN
      INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.logo_key, 'DELETED')
        ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.logo_key IS NOT NULL AND NEW.logo_key IS DISTINCT FROM OLD.logo_key THEN
    INSERT INTO media_storage_deletions (storage_key, reason)
      VALUES (OLD.logo_key, CASE WHEN NEW.logo_key IS NULL THEN 'DELETED' ELSE 'REPLACED' END)
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER companies_released_logo AFTER UPDATE OF logo_key OR DELETE ON companies
  FOR EACH ROW EXECUTE FUNCTION companies_queue_released_logo();

-- Clés encore référencées : celles des Lots 3.D à 3.F, plus les logos d'entreprise.
CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs
  UNION ALL SELECT video_key FROM applications
  UNION ALL SELECT thumbnail_key FROM applications
  UNION ALL SELECT cv_key FROM applications WHERE cv_key IS NOT NULL
  UNION ALL SELECT logo_key FROM companies WHERE logo_key IS NOT NULL;

-- Down Migration

CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs
  UNION ALL SELECT video_key FROM applications
  UNION ALL SELECT thumbnail_key FROM applications
  UNION ALL SELECT cv_key FROM applications WHERE cv_key IS NOT NULL;
DROP TRIGGER companies_released_logo ON companies;
DROP FUNCTION companies_queue_released_logo();
DROP TABLE application_notes;
CREATE OR REPLACE FUNCTION applications_record_status() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO application_status_history (application_id, from_status, to_status, changed_at)
      VALUES (NEW.id, NULL, NEW.status, NEW.status_changed_at);
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO application_status_history (application_id, from_status, to_status, changed_at)
      VALUES (NEW.id, OLD.status, NEW.status, NEW.status_changed_at);
  END IF;
  RETURN NULL;
END;
$$;
ALTER TABLE application_status_history DROP COLUMN changed_by;
DROP TABLE recruiter_settings;
DROP INDEX company_members_user_key;
CREATE INDEX company_members_user_id_idx ON company_members (user_id);
ALTER TABLE company_members
  DROP COLUMN first_name,
  DROP COLUMN last_name,
  DROP COLUMN job_title,
  DROP COLUMN professional_email,
  DROP COLUMN professional_phone;
DROP INDEX companies_city_id_idx;
DROP INDEX companies_sector_id_idx;
ALTER TABLE companies
  DROP CONSTRAINT companies_sector_id_fkey,
  DROP CONSTRAINT companies_city_id_fkey,
  DROP COLUMN sector_id,
  DROP COLUMN city_id,
  DROP COLUMN size_range,
  DROP COLUMN description,
  DROP COLUMN website_url,
  DROP COLUMN social_urls,
  DROP COLUMN logo_key,
  DROP COLUMN logo_mime,
  DROP COLUMN logo_size_bytes,
  DROP COLUMN logo_width,
  DROP COLUMN logo_height,
  DROP COLUMN logo_sha256,
  DROP COLUMN verification_status,
  DROP COLUMN verified_at;
DROP FUNCTION https_urls_are_valid(text[]);
