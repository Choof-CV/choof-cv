-- Lot 3.F — Offres d'emploi (lecture candidat), favoris et candidatures (CDC §6.4, §13). Aucune donnée insérée :
-- la création et la gestion des offres par les recruteurs (§7.4) relèvent d'un lot ultérieur ; `companies` et
-- `company_members` ne portent ici que le minimum nécessaire au propriétaire d'une offre.
-- Référentiels du LOT 08 réutilisés (métiers, secteurs, villes, contrats, compétences, langues).
-- Les migrations précédentes ne sont pas modifiées ; la vue `media_storage_references` (Lot 3.E) est redéfinie
-- pour inclure les médias figés des candidatures.

-- Up Migration

-- Entreprise propriétaire des offres (§7.1, §13). Fiche complète (logo, secteur, ville, taille, vérification) :
-- lot recruteur.
CREATE TABLE companies (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT companies_pkey PRIMARY KEY (id),
  CONSTRAINT companies_name_check CHECK (
    name ~ '[^[:space:]]' AND name !~ '[[:cntrl:]]' AND char_length(name) <= 150
  ),
  CONSTRAINT companies_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER companies_touch BEFORE UPDATE ON companies
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Recruteurs rattachés à une entreprise : uniquement des comptes RECRUTEUR (clé étrangère composite).
CREATE TABLE company_members (
  company_id uuid NOT NULL,
  user_id uuid NOT NULL,
  user_role text NOT NULL DEFAULT 'RECRUITER',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_members_pkey PRIMARY KEY (company_id, user_id),
  CONSTRAINT company_members_company_id_fkey FOREIGN KEY (company_id)
    REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT company_members_user_fkey FOREIGN KEY (user_id, user_role)
    REFERENCES users (id, role) ON DELETE RESTRICT,
  CONSTRAINT company_members_user_role_check CHECK (user_role = 'RECRUITER')
);
CREATE INDEX company_members_user_id_idx ON company_members (user_id);

-- Offre d'emploi (§6.4 « fiche offre avec entreprise, missions, critères, localisation, type de contrat et date
-- limite » ; §7.4 « créer, modifier, dupliquer, mettre en pause et clôturer » ; §13 « poste, description,
-- critères, contrat, lieu, statut, dates »).
-- Statuts : DRAFT (brouillon), PUBLISHED (publiée), PAUSED (en pause, §7.4), CLOSED (clôturée, §7.4),
-- ARCHIVED (archivée, retirée de toute liste). Seule une offre PUBLISHED dont la date limite n'est pas passée est
-- disponible pour les candidats.
CREATE TABLE job_offers (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  missions text,
  occupation_id uuid,
  sector_id uuid,
  city_id uuid,
  -- Télétravail possible (§7.3 « mobilité et télétravail ») ; mobilité géographique exigée par le poste.
  remote_possible boolean NOT NULL DEFAULT false,
  requires_mobility boolean NOT NULL DEFAULT false,
  contract_type_id uuid,
  -- Expérience minimale en années (§7.3 « débutant, nombre d'années ») : 0 = débutant accepté ; NULL = non précisé.
  min_experience_years smallint,
  status text NOT NULL DEFAULT 'DRAFT',
  published_at timestamptz,
  -- Date limite de candidature (§6.4) : au-delà, l'offre n'est plus disponible.
  closes_at timestamptz,
  closed_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT job_offers_pkey PRIMARY KEY (id),
  CONSTRAINT job_offers_company_id_fkey FOREIGN KEY (company_id)
    REFERENCES companies (id) ON DELETE RESTRICT,
  CONSTRAINT job_offers_occupation_id_fkey FOREIGN KEY (occupation_id)
    REFERENCES occupations (id) ON DELETE RESTRICT,
  CONSTRAINT job_offers_sector_id_fkey FOREIGN KEY (sector_id) REFERENCES sectors (id) ON DELETE RESTRICT,
  CONSTRAINT job_offers_city_id_fkey FOREIGN KEY (city_id) REFERENCES cities (id) ON DELETE RESTRICT,
  CONSTRAINT job_offers_contract_type_id_fkey FOREIGN KEY (contract_type_id)
    REFERENCES contract_types (id) ON DELETE RESTRICT,
  CONSTRAINT job_offers_title_check CHECK (
    title ~ '[^[:space:]]' AND title !~ '[[:cntrl:]]' AND char_length(title) <= 120
  ),
  CONSTRAINT job_offers_description_check CHECK (
    description ~ '[^[:space:]]' AND char_length(description) <= 5000
  ),
  CONSTRAINT job_offers_missions_check CHECK (missions ~ '[^[:space:]]' AND char_length(missions) <= 5000),
  CONSTRAINT job_offers_min_experience_years_check CHECK (min_experience_years BETWEEN 0 AND 50),
  CONSTRAINT job_offers_status_check CHECK (
    status IN ('DRAFT', 'PUBLISHED', 'PAUSED', 'CLOSED', 'ARCHIVED')
  ),
  -- Cohérence des dates : jamais publiée en brouillon ; date de publication pour une offre publiée ou en pause ;
  -- date de clôture pour une offre clôturée ; date d'archivage si et seulement si archivée.
  CONSTRAINT job_offers_published_check CHECK (
    (status <> 'DRAFT' OR published_at IS NULL)
    AND (status NOT IN ('PUBLISHED', 'PAUSED') OR published_at IS NOT NULL)
  ),
  CONSTRAINT job_offers_closed_check CHECK (status <> 'CLOSED' OR closed_at IS NOT NULL),
  CONSTRAINT job_offers_archived_check CHECK ((status = 'ARCHIVED') = (archived_at IS NOT NULL)),
  CONSTRAINT job_offers_timestamps_check CHECK (updated_at >= created_at)
);
-- Fil candidat : offres publiées, les plus récentes d'abord (ordre stable par identifiant).
CREATE INDEX job_offers_feed_idx ON job_offers (published_at DESC, id DESC) WHERE status = 'PUBLISHED';
CREATE INDEX job_offers_company_id_idx ON job_offers (company_id);
CREATE INDEX job_offers_occupation_id_idx ON job_offers (occupation_id);
CREATE INDEX job_offers_sector_id_idx ON job_offers (sector_id);
CREATE INDEX job_offers_city_id_idx ON job_offers (city_id);
CREATE INDEX job_offers_contract_type_id_idx ON job_offers (contract_type_id);
CREATE TRIGGER job_offers_touch BEFORE UPDATE ON job_offers
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Critères de l'offre (§7.4 « critères obligatoires et souhaités ») : compétences et langues des référentiels.
CREATE TABLE job_offer_skills (
  job_offer_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  is_required boolean NOT NULL,
  CONSTRAINT job_offer_skills_pkey PRIMARY KEY (job_offer_id, skill_id),
  CONSTRAINT job_offer_skills_job_offer_id_fkey FOREIGN KEY (job_offer_id)
    REFERENCES job_offers (id) ON DELETE CASCADE,
  CONSTRAINT job_offer_skills_skill_id_fkey FOREIGN KEY (skill_id) REFERENCES skills (id) ON DELETE RESTRICT
);
CREATE INDEX job_offer_skills_skill_id_idx ON job_offer_skills (skill_id);

-- Niveau minimum : même échelle PROVISOIRE que les langues du candidat (Lot 3.C, docs/database/candidate-profile.md).
CREATE TABLE job_offer_languages (
  job_offer_id uuid NOT NULL,
  language_id uuid NOT NULL,
  min_level text,
  is_required boolean NOT NULL,
  CONSTRAINT job_offer_languages_pkey PRIMARY KEY (job_offer_id, language_id),
  CONSTRAINT job_offer_languages_job_offer_id_fkey FOREIGN KEY (job_offer_id)
    REFERENCES job_offers (id) ON DELETE CASCADE,
  CONSTRAINT job_offer_languages_language_id_fkey FOREIGN KEY (language_id)
    REFERENCES languages (id) ON DELETE RESTRICT,
  CONSTRAINT job_offer_languages_min_level_check CHECK (
    min_level IN ('BASIC', 'INTERMEDIATE', 'FLUENT', 'NATIVE')
  )
);
CREATE INDEX job_offer_languages_language_id_idx ON job_offer_languages (language_id);

-- Offres enregistrées par un candidat (§6.4 « enregistrer une offre », §13 « Favori : utilisateur, profil ou offre,
-- date »). Un seul favori par candidat et par offre (clé primaire).
CREATE TABLE candidate_job_favorites (
  user_id uuid NOT NULL,
  job_offer_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_job_favorites_pkey PRIMARY KEY (user_id, job_offer_id),
  CONSTRAINT candidate_job_favorites_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT candidate_job_favorites_job_offer_id_fkey FOREIGN KEY (job_offer_id)
    REFERENCES job_offers (id) ON DELETE CASCADE
);
CREATE INDEX candidate_job_favorites_user_created_idx
  ON candidate_job_favorites (user_id, created_at DESC, job_offer_id DESC);
CREATE INDEX candidate_job_favorites_job_offer_id_idx ON candidate_job_favorites (job_offer_id);
CREATE TRIGGER candidate_job_favorites_owner_immutable BEFORE UPDATE OF user_id ON candidate_job_favorites
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Candidature (§6.4 « avec le profil Choof CV, le CV vidéo choisi et éventuellement le CV PDF » ; §13 « candidat,
-- offre, vidéo, statut, historique et dates »). Statuts du CDC, exactement : envoyée, consultée, présélectionnée,
-- entretien, retenue, refusée, retirée.
-- Médias FIGÉS : la candidature garde les fichiers exacts envoyés (clés de stockage, empreintes), pas un lien vers
-- le CV vidéo ou le CV PDF actuel du candidat, qui peuvent être remplacés ou supprimés ensuite.
CREATE TABLE applications (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  job_offer_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'SENT',
  -- CV vidéo d'origine (information) ; NULL s'il a été supprimé depuis. Les fichiers restent ceux figés ci-dessous.
  video_cv_id uuid,
  video_title text NOT NULL,
  video_key text NOT NULL,
  video_mime text NOT NULL,
  video_size_bytes bigint NOT NULL,
  video_sha256 text NOT NULL,
  video_duration_ms integer NOT NULL,
  video_width integer NOT NULL,
  video_height integer NOT NULL,
  thumbnail_key text NOT NULL,
  thumbnail_mime text NOT NULL,
  -- CV PDF joint (facultatif) : tout ou rien.
  cv_key text,
  cv_mime text,
  cv_size_bytes integer,
  cv_sha256 text,
  cv_filename text,
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT applications_pkey PRIMARY KEY (id),
  CONSTRAINT applications_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT applications_job_offer_id_fkey FOREIGN KEY (job_offer_id)
    REFERENCES job_offers (id) ON DELETE RESTRICT,
  CONSTRAINT applications_video_cv_id_fkey FOREIGN KEY (video_cv_id)
    REFERENCES video_cvs (id) ON DELETE SET NULL,
  -- Une seule candidature par candidat et par offre, y compris après un retrait (règle conservatrice : une
  -- candidature retirée ne peut pas être refaite ; décision ouverte, docs/database/jobs-applications.md).
  CONSTRAINT applications_candidate_job_key UNIQUE (user_id, job_offer_id),
  CONSTRAINT applications_status_check CHECK (
    status IN ('SENT', 'VIEWED', 'SHORTLISTED', 'INTERVIEW', 'HIRED', 'REJECTED', 'WITHDRAWN')
  ),
  CONSTRAINT applications_withdrawn_check CHECK ((status = 'WITHDRAWN') = (withdrawn_at IS NOT NULL)),
  CONSTRAINT applications_video_title_check CHECK (
    video_title ~ '[^[:space:]]' AND video_title !~ '[[:cntrl:]]' AND char_length(video_title) <= 80
  ),
  CONSTRAINT applications_keys_check CHECK (
    video_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND thumbnail_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND (cv_key IS NULL
      OR cv_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ),
  CONSTRAINT applications_video_check CHECK (
    video_mime IN ('video/mp4', 'video/quicktime')
    AND video_size_bytes BETWEEN 1 AND 104857600
    AND video_sha256 ~ '^[0-9a-f]{64}$'
    AND video_duration_ms > 0
    AND video_width > 0 AND video_height > video_width
    AND thumbnail_mime IN ('image/jpeg', 'image/png', 'image/webp')
  ),
  CONSTRAINT applications_cv_check CHECK (
    (cv_key IS NULL AND cv_mime IS NULL AND cv_size_bytes IS NULL AND cv_sha256 IS NULL AND cv_filename IS NULL)
    OR (cv_key IS NOT NULL
      AND cv_mime = 'application/pdf'
      AND cv_size_bytes BETWEEN 1 AND 10485760
      AND cv_sha256 ~ '^[0-9a-f]{64}$'
      AND cv_filename ~ '[^[:space:]]' AND cv_filename !~ '[[:cntrl:]/\\]'
      AND char_length(cv_filename) <= 150)
  ),
  CONSTRAINT applications_timestamps_check CHECK (
    updated_at >= created_at AND status_changed_at >= created_at
  )
);
CREATE INDEX applications_user_created_idx ON applications (user_id, created_at DESC, id DESC);
CREATE INDEX applications_job_offer_id_idx ON applications (job_offer_id);
CREATE INDEX applications_video_cv_id_idx ON applications (video_cv_id);
CREATE TRIGGER applications_touch BEFORE UPDATE ON applications
  FOR EACH ROW EXECUTE FUNCTION referential_touch();
CREATE TRIGGER applications_owner_immutable BEFORE UPDATE OF user_id ON applications
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Offre et médias figés à l'envoi : jamais modifiés ensuite. Une candidature retirée le reste. Changement de
-- statut : date du changement tenue à jour ici (une seule définition).
CREATE FUNCTION applications_guard() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.job_offer_id, NEW.video_title, NEW.video_key, NEW.video_mime, NEW.video_size_bytes, NEW.video_sha256,
      NEW.video_duration_ms, NEW.video_width, NEW.video_height, NEW.thumbnail_key, NEW.thumbnail_mime,
      NEW.cv_key, NEW.cv_mime, NEW.cv_size_bytes, NEW.cv_sha256, NEW.cv_filename)
     IS DISTINCT FROM
     (OLD.job_offer_id, OLD.video_title, OLD.video_key, OLD.video_mime, OLD.video_size_bytes, OLD.video_sha256,
      OLD.video_duration_ms, OLD.video_width, OLD.video_height, OLD.thumbnail_key, OLD.thumbnail_mime,
      OLD.cv_key, OLD.cv_mime, OLD.cv_size_bytes, OLD.cv_sha256, OLD.cv_filename) THEN
    RAISE EXCEPTION 'applications : offre et médias de la candidature immuables' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'WITHDRAWN' AND NEW.status IS DISTINCT FROM 'WITHDRAWN' THEN
    RAISE EXCEPTION 'applications : une candidature retirée le reste' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status_changed_at := now();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER applications_guard BEFORE UPDATE ON applications
  FOR EACH ROW EXECUTE FUNCTION applications_guard();

-- Historique des statuts (§13 « historique »), alimenté par la base : aucune transition n'y échappe.
-- Ajout seulement (aucune modification) ; supprimé avec la candidature.
CREATE TABLE application_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY,
  application_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_status_history_pkey PRIMARY KEY (id),
  CONSTRAINT application_status_history_application_id_fkey FOREIGN KEY (application_id)
    REFERENCES applications (id) ON DELETE CASCADE,
  CONSTRAINT application_status_history_status_check CHECK (
    to_status IN ('SENT', 'VIEWED', 'SHORTLISTED', 'INTERVIEW', 'HIRED', 'REJECTED', 'WITHDRAWN')
    AND (from_status IS NULL
      OR from_status IN ('SENT', 'VIEWED', 'SHORTLISTED', 'INTERVIEW', 'HIRED', 'REJECTED', 'WITHDRAWN'))
  )
);
CREATE INDEX application_status_history_application_idx ON application_status_history (application_id, id);

CREATE FUNCTION applications_record_status() RETURNS trigger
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
CREATE TRIGGER applications_record_status AFTER INSERT OR UPDATE OF status ON applications
  FOR EACH ROW EXECUTE FUNCTION applications_record_status();

CREATE FUNCTION application_status_history_is_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'application_status_history : ajout seulement' USING ERRCODE = 'check_violation';
END;
$$;
CREATE TRIGGER application_status_history_append_only BEFORE UPDATE ON application_status_history
  FOR EACH ROW EXECUTE FUNCTION application_status_history_is_append_only();

-- Suppression d'une candidature (cascade du profil) : ses fichiers figés passent dans la file de suppression
-- du Lot 3.D ; la purge ne supprime un objet que s'il n'est plus référencé nulle part.
CREATE FUNCTION applications_queue_released_keys() RETURNS trigger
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
CREATE TRIGGER applications_released_keys AFTER DELETE ON applications
  FOR EACH ROW EXECUTE FUNCTION applications_queue_released_keys();

-- Clés encore référencées : celles du Lot 3.E, plus les fichiers figés des candidatures.
CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs
  UNION ALL SELECT video_key FROM applications
  UNION ALL SELECT thumbnail_key FROM applications
  UNION ALL SELECT cv_key FROM applications WHERE cv_key IS NOT NULL;

-- Down Migration

CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs;
DROP TABLE application_status_history;
DROP TABLE applications;
DROP FUNCTION application_status_history_is_append_only();
DROP FUNCTION applications_queue_released_keys();
DROP FUNCTION applications_record_status();
DROP FUNCTION applications_guard();
DROP TABLE candidate_job_favorites;
DROP TABLE job_offer_languages;
DROP TABLE job_offer_skills;
DROP TABLE job_offers;
DROP TABLE company_members;
DROP TABLE companies;
