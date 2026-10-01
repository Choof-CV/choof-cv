-- Lot 3.B — Profil candidat de base (CDC §6.2) : identité, titre professionnel, ville, zone de mobilité
-- (régions), disponibilité, visibilité. Aucune donnée insérée. Hors périmètre : photo (3.D, stockage média),
-- expériences, formations, compétences, langues, CV PDF, vidéo.
-- Les migrations LOT 08 et LOT 09 ne sont pas modifiées ; `referential_touch()` (LOT 08) est réutilisée.

-- Up Migration

-- Un profil ne peut appartenir qu'à un compte CANDIDAT : clé étrangère composite (id, role) vers users.
ALTER TABLE users ADD CONSTRAINT users_id_role_key UNIQUE (id, role);

-- Tableau sans doublon (types de poste).
CREATE FUNCTION array_has_no_duplicates(items text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT items IS NOT NULL
    AND cardinality(items) = (SELECT count(DISTINCT item) FROM unnest(items) AS item)
$$;

-- Profil de base : un compte candidat = au plus un profil (clé primaire = compte), jamais rattachable à
-- un autre compte (clé immuable, voir déclencheur).
CREATE TABLE candidate_profiles (
  user_id uuid NOT NULL,
  user_role text NOT NULL DEFAULT 'CANDIDATE',
  first_name text NOT NULL,
  last_name text NOT NULL,
  headline text,
  city_id uuid,
  availability text,
  available_from date,
  work_types text[] NOT NULL DEFAULT '{}',
  visibility text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_profiles_pkey PRIMARY KEY (user_id),
  CONSTRAINT candidate_profiles_user_fkey FOREIGN KEY (user_id, user_role)
    REFERENCES users (id, role) ON DELETE RESTRICT,
  CONSTRAINT candidate_profiles_city_id_fkey FOREIGN KEY (city_id) REFERENCES cities (id) ON DELETE RESTRICT,
  CONSTRAINT candidate_profiles_user_role_check CHECK (user_role = 'CANDIDATE'),
  -- Textes sur une seule ligne, non blancs, bornés.
  CONSTRAINT candidate_profiles_first_name_check CHECK (
    first_name ~ '[^[:space:]]' AND first_name !~ '[[:cntrl:]]' AND char_length(first_name) <= 100
  ),
  CONSTRAINT candidate_profiles_last_name_check CHECK (
    last_name ~ '[^[:space:]]' AND last_name !~ '[[:cntrl:]]' AND char_length(last_name) <= 100
  ),
  CONSTRAINT candidate_profiles_headline_check CHECK (
    headline ~ '[^[:space:]]' AND headline !~ '[[:cntrl:]]' AND char_length(headline) <= 120
  ),
  -- Disponibilité (§6.2) : immédiate, ou à partir d'une date (obligatoire dans ce cas seulement).
  CONSTRAINT candidate_profiles_availability_check CHECK (availability IN ('IMMEDIATE', 'FROM_DATE')),
  CONSTRAINT candidate_profiles_available_from_check CHECK (
    (availability IS NOT DISTINCT FROM 'FROM_DATE') = (available_from IS NOT NULL)
  ),
  -- Temps plein, temps partiel, stage, mission (§6.2), sans doublon.
  CONSTRAINT candidate_profiles_work_types_check CHECK (
    work_types <@ ARRAY['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'MISSION']::text[]
    AND array_has_no_duplicates(work_types)
  ),
  -- Visibilité (§6.2) : visible, masqué, visible uniquement après candidature.
  CONSTRAINT candidate_profiles_visibility_check CHECK (
    visibility IN ('VISIBLE', 'HIDDEN', 'ON_APPLICATION_ONLY')
  ),
  CONSTRAINT candidate_profiles_timestamps_check CHECK (updated_at >= created_at)
);
CREATE INDEX candidate_profiles_city_id_idx ON candidate_profiles (city_id);
CREATE TRIGGER candidate_profiles_touch BEFORE UPDATE ON candidate_profiles
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Le propriétaire d'un profil ne change jamais.
CREATE FUNCTION candidate_profiles_owner_is_immutable() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'candidate_profiles.user_id est immuable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER candidate_profiles_owner_immutable BEFORE UPDATE OF user_id ON candidate_profiles
  FOR EACH ROW EXECUTE FUNCTION candidate_profiles_owner_is_immutable();

-- Zone de mobilité (§6.2, §7.3) : régions où le candidat accepte de travailler (référentiel `regions`).
CREATE TABLE candidate_mobility_regions (
  user_id uuid NOT NULL,
  region_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_mobility_regions_pkey PRIMARY KEY (user_id, region_id),
  CONSTRAINT candidate_mobility_regions_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT candidate_mobility_regions_region_id_fkey FOREIGN KEY (region_id)
    REFERENCES regions (id) ON DELETE RESTRICT
);
CREATE INDEX candidate_mobility_regions_region_id_idx ON candidate_mobility_regions (region_id);

-- Down Migration

DROP TABLE candidate_mobility_regions;
DROP TABLE candidate_profiles;
DROP FUNCTION candidate_profiles_owner_is_immutable();
DROP FUNCTION array_has_no_duplicates(text[]);
ALTER TABLE users DROP CONSTRAINT users_id_role_key;
