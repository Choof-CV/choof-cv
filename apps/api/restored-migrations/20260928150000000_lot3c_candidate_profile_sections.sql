-- Lot 3.C — Profil candidat (CDC §6.2) : expériences, formations (diplômes, certifications), compétences,
-- langues et niveau déclaré. Aucune donnée insérée. Les migrations LOT 08, LOT 09 et 3.B ne sont pas modifiées.
--
-- Propriété : chaque ligne appartient au profil d'un compte CANDIDAT (`candidate_profiles.user_id`, lui-même
-- limité aux comptes CANDIDAT en 3.B). Suppression du profil ⇒ suppression de ses éléments (CASCADE) ;
-- un référentiel utilisé ne peut pas être supprimé physiquement (RESTRICT, suppression logique `is_active`).
-- Le propriétaire d'une ligne ne change jamais (déclencheur).
-- Hors périmètre : ajout manuel de compétences (voir le rapport 3.C), photo, CV PDF, vidéo.

-- Up Migration

-- Le propriétaire (`user_id`) d'un élément du profil est immuable.
CREATE FUNCTION candidate_owner_is_immutable() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION '%.user_id est immuable', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Expériences professionnelles (§6.2 « postes, entreprises, dates, missions principales »).
-- Dates au mois près (premier jour du mois) ; une expérience actuelle n'a pas de date de fin.
CREATE TABLE candidate_experiences (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  job_title text NOT NULL,
  company_name text,
  start_month date NOT NULL,
  end_month date,
  is_current boolean NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_experiences_pkey PRIMARY KEY (id),
  CONSTRAINT candidate_experiences_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT candidate_experiences_job_title_check CHECK (
    job_title ~ '[^[:space:]]' AND job_title !~ '[[:cntrl:]]' AND char_length(job_title) <= 120
  ),
  CONSTRAINT candidate_experiences_company_name_check CHECK (
    company_name ~ '[^[:space:]]' AND company_name !~ '[[:cntrl:]]' AND char_length(company_name) <= 120
  ),
  -- Missions : plusieurs lignes permises (saut de ligne), aucun autre caractère de contrôle.
  CONSTRAINT candidate_experiences_description_check CHECK (
    description ~ '[^[:space:]]' AND description !~ '[\x01-\x09\x0b-\x1f\x7f-\x9f]'
    AND char_length(description) <= 2000
  ),
  CONSTRAINT candidate_experiences_start_month_check CHECK (
    extract(day FROM start_month) = 1 AND start_month BETWEEN '1900-01-01' AND '2100-12-01'
  ),
  CONSTRAINT candidate_experiences_end_month_check CHECK (
    extract(day FROM end_month) = 1 AND end_month BETWEEN '1900-01-01' AND '2100-12-01'
  ),
  -- Expérience actuelle ⇔ pas de date de fin ; sinon la fin n'est pas antérieure au début.
  CONSTRAINT candidate_experiences_current_check CHECK (is_current = (end_month IS NULL)),
  CONSTRAINT candidate_experiences_dates_check CHECK (end_month >= start_month),
  CONSTRAINT candidate_experiences_timestamps_check CHECK (updated_at >= created_at)
);
-- Liste d'un candidat dans l'ordre d'affichage (actuelles, puis début décroissant).
CREATE INDEX candidate_experiences_user_order_idx
  ON candidate_experiences (user_id, is_current DESC, start_month DESC);
CREATE TRIGGER candidate_experiences_touch BEFORE UPDATE ON candidate_experiences
  FOR EACH ROW EXECUTE FUNCTION referential_touch();
CREATE TRIGGER candidate_experiences_owner_immutable BEFORE UPDATE OF user_id ON candidate_experiences
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Formations (§6.2 « diplômes, établissements, certifications ») : diplôme ou certification.
-- Le niveau d'études (référentiel `education_levels`) ne concerne que les diplômes et reste facultatif.
CREATE TABLE candidate_educations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  institution text,
  education_level_id uuid,
  start_year smallint,
  end_year smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_educations_pkey PRIMARY KEY (id),
  CONSTRAINT candidate_educations_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT candidate_educations_education_level_id_fkey FOREIGN KEY (education_level_id)
    REFERENCES education_levels (id) ON DELETE RESTRICT,
  CONSTRAINT candidate_educations_kind_check CHECK (kind IN ('DEGREE', 'CERTIFICATION')),
  CONSTRAINT candidate_educations_title_check CHECK (
    title ~ '[^[:space:]]' AND title !~ '[[:cntrl:]]' AND char_length(title) <= 150
  ),
  CONSTRAINT candidate_educations_institution_check CHECK (
    institution ~ '[^[:space:]]' AND institution !~ '[[:cntrl:]]' AND char_length(institution) <= 150
  ),
  CONSTRAINT candidate_educations_level_check CHECK (education_level_id IS NULL OR kind = 'DEGREE'),
  CONSTRAINT candidate_educations_start_year_check CHECK (start_year BETWEEN 1900 AND 2100),
  CONSTRAINT candidate_educations_end_year_check CHECK (end_year BETWEEN 1900 AND 2100),
  CONSTRAINT candidate_educations_years_check CHECK (end_year >= start_year),
  CONSTRAINT candidate_educations_timestamps_check CHECK (updated_at >= created_at)
);
CREATE INDEX candidate_educations_user_id_idx ON candidate_educations (user_id);
CREATE INDEX candidate_educations_education_level_id_idx ON candidate_educations (education_level_id);
CREATE TRIGGER candidate_educations_touch BEFORE UPDATE ON candidate_educations
  FOR EACH ROW EXECUTE FUNCTION referential_touch();
CREATE TRIGGER candidate_educations_owner_immutable BEFORE UPDATE OF user_id ON candidate_educations
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Compétences (§6.2 « tags sélectionnables ») : une compétence au plus une fois par candidat.
-- Le statut APPROVED et l'état actif sont vérifiés par l'API à l'ajout (le statut peut évoluer ensuite).
CREATE TABLE candidate_skills (
  user_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_skills_pkey PRIMARY KEY (user_id, skill_id),
  CONSTRAINT candidate_skills_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT candidate_skills_skill_id_fkey FOREIGN KEY (skill_id)
    REFERENCES skills (id) ON DELETE RESTRICT
);
CREATE INDEX candidate_skills_skill_id_idx ON candidate_skills (skill_id);
CREATE TRIGGER candidate_skills_owner_immutable BEFORE UPDATE OF user_id ON candidate_skills
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Langues (§6.2 « langue et niveau déclaré ») : une langue au plus une fois par candidat.
-- Échelle de niveau déclaré : décision à confirmer (rapport 3.C), modifiable par une migration ultérieure.
CREATE TABLE candidate_languages (
  user_id uuid NOT NULL,
  language_id uuid NOT NULL,
  level text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_languages_pkey PRIMARY KEY (user_id, language_id),
  CONSTRAINT candidate_languages_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT candidate_languages_language_id_fkey FOREIGN KEY (language_id)
    REFERENCES languages (id) ON DELETE RESTRICT,
  CONSTRAINT candidate_languages_level_check CHECK (level IN ('BASIC', 'INTERMEDIATE', 'FLUENT', 'NATIVE')),
  CONSTRAINT candidate_languages_timestamps_check CHECK (updated_at >= created_at)
);
CREATE INDEX candidate_languages_language_id_idx ON candidate_languages (language_id);
CREATE TRIGGER candidate_languages_touch BEFORE UPDATE ON candidate_languages
  FOR EACH ROW EXECUTE FUNCTION referential_touch();
CREATE TRIGGER candidate_languages_owner_immutable BEFORE UPDATE OF user_id ON candidate_languages
  FOR EACH ROW EXECUTE FUNCTION candidate_owner_is_immutable();

-- Down Migration

DROP TABLE candidate_languages;
DROP TABLE candidate_skills;
DROP TABLE candidate_educations;
DROP TABLE candidate_experiences;
DROP FUNCTION candidate_owner_is_immutable();
