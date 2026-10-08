-- Up Migration
-- Lot 8 — Matching MVP (CDC §8) : score explicable fondé sur des critères structurés, pondérations administrables,
-- raisons conservées pour l'explication et l'audit. Choix d'Omar du 04/10/2026 :
--   - offre : date de prise de poste et niveau de formation minimal (facultatifs), critères du §8 « Disponibilité »
--     et « Langues et formation » ;
--   - critère non précisé par l'offre → moitié des points ; précisé mais absent du profil → 0 (O-049, provisoire) ;
--   - recruteur : tri par pertinence pour une de ses offres, sans masquer les autres profils visibles.
-- Aucune donnée sensible n'entre dans le calcul (§8) : il ne lit que compétences, métier, ville et mobilité,
-- expérience, disponibilité, langues et diplômes déclarés.

ALTER TABLE job_offers
  ADD COLUMN starts_on date,
  ADD COLUMN education_level_id uuid,
  ADD CONSTRAINT job_offers_education_level_id_fkey FOREIGN KEY (education_level_id)
    REFERENCES education_levels (id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_offers_starts_on_check CHECK (starts_on BETWEEN '2000-01-01' AND '2100-12-31');
CREATE INDEX job_offers_education_level_id_idx ON job_offers (education_level_id);

-- Pondérations du score (§8 « administrables et testables », §10 « Paramètres ») : une version par modification,
-- en ajout seulement ; la version courante est la plus récente. Chaque score garde la version appliquée.
CREATE TABLE matching_weights (
  id integer GENERATED ALWAYS AS IDENTITY,
  skills smallint NOT NULL,
  occupation smallint NOT NULL,
  location smallint NOT NULL,
  experience smallint NOT NULL,
  availability smallint NOT NULL,
  languages_education smallint NOT NULL,
  reason text,
  created_by_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT matching_weights_pkey PRIMARY KEY (id),
  CONSTRAINT matching_weights_created_by_fkey FOREIGN KEY (created_by_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT matching_weights_range_check CHECK (
    skills BETWEEN 0 AND 100 AND occupation BETWEEN 0 AND 100 AND location BETWEEN 0 AND 100
    AND experience BETWEEN 0 AND 100 AND availability BETWEEN 0 AND 100 AND languages_education BETWEEN 0 AND 100
  ),
  CONSTRAINT matching_weights_sum_check CHECK (
    skills + occupation + location + experience + availability + languages_education = 100
  ),
  CONSTRAINT matching_weights_reason_check CHECK (
    reason IS NULL OR (reason ~ '[^[:space:]]' AND char_length(reason) <= 1000)
  )
);
CREATE INDEX matching_weights_created_by_idx ON matching_weights (created_by_user_id);

CREATE FUNCTION matching_weights_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'matching_weights : historique en ajout seulement' USING ERRCODE = 'check_violation';
  END IF;
  -- Seul l'auteur peut être effacé, par la suppression de son compte.
  IF (NEW.id, NEW.skills, NEW.occupation, NEW.location, NEW.experience, NEW.availability, NEW.languages_education,
      NEW.reason, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.skills, OLD.occupation, OLD.location, OLD.experience, OLD.availability,
      OLD.languages_education, OLD.reason, OLD.created_at)
     OR NEW.created_by_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'matching_weights : historique en ajout seulement' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER matching_weights_append_only BEFORE UPDATE OR DELETE ON matching_weights
  FOR EACH ROW EXECUTE FUNCTION matching_weights_append_only();

-- Pondération initiale du CDC §8 (paramètre, pas une donnée de test).
INSERT INTO matching_weights (skills, occupation, location, experience, availability, languages_education, reason)
VALUES (30, 20, 15, 15, 10, 10, 'Pondération initiale du CDC §8');

-- Dernier score calculé pour chaque couple candidat ↔ offre (§8 « conserve les raisons principales ») : score,
-- composantes, raisons, version des pondérations et des règles. Recalculé à la lecture de la première page d'une
-- liste ; les pages suivantes lisent les scores conservés (pagination stable).
CREATE TABLE match_scores (
  candidate_user_id uuid NOT NULL,
  job_offer_id uuid NOT NULL,
  weights_id integer NOT NULL,
  engine_version smallint NOT NULL,
  score smallint NOT NULL,
  components jsonb NOT NULL,
  reasons jsonb NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT match_scores_pkey PRIMARY KEY (candidate_user_id, job_offer_id),
  CONSTRAINT match_scores_candidate_fkey FOREIGN KEY (candidate_user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT match_scores_job_offer_fkey FOREIGN KEY (job_offer_id) REFERENCES job_offers (id) ON DELETE CASCADE,
  CONSTRAINT match_scores_weights_fkey FOREIGN KEY (weights_id) REFERENCES matching_weights (id) ON DELETE RESTRICT,
  CONSTRAINT match_scores_score_check CHECK (score BETWEEN 0 AND 100),
  CONSTRAINT match_scores_engine_version_check CHECK (engine_version >= 1),
  CONSTRAINT match_scores_components_check CHECK (
    jsonb_typeof(components) = 'array' AND jsonb_array_length(components) = 6
  ),
  CONSTRAINT match_scores_reasons_check CHECK (jsonb_typeof(reasons) = 'array')
);
-- Recommandations du candidat et tri par pertinence de l'entreprise : score décroissant, ordre total.
CREATE INDEX match_scores_candidate_rank_idx ON match_scores (candidate_user_id, score DESC, job_offer_id DESC);
CREATE INDEX match_scores_offer_rank_idx ON match_scores (job_offer_id, score DESC, candidate_user_id DESC);
CREATE INDEX match_scores_weights_idx ON match_scores (weights_id);

-- Down Migration

DROP TABLE match_scores;
DROP TABLE matching_weights;
DROP FUNCTION matching_weights_append_only();
DROP INDEX job_offers_education_level_id_idx;
ALTER TABLE job_offers
  DROP CONSTRAINT job_offers_starts_on_check,
  DROP CONSTRAINT job_offers_education_level_id_fkey,
  DROP COLUMN education_level_id,
  DROP COLUMN starts_on;
