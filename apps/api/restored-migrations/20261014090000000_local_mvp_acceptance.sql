-- Up Migration
-- Configurable professional criteria; no business taxonomy or retention values seeded.
CREATE TABLE responsibility_levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE,
  label_fr text NOT NULL CHECK (length(trim(label_fr)) BETWEEN 1 AND 200),
  label_ar text NOT NULL CHECK (length(trim(label_ar)) BETWEEN 1 AND 200),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0), is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE education_domains (LIKE responsibility_levels INCLUDING ALL);
CREATE TRIGGER responsibility_levels_touch BEFORE UPDATE ON responsibility_levels FOR EACH ROW EXECUTE FUNCTION referential_touch();
CREATE TRIGGER education_domains_touch BEFORE UPDATE ON education_domains FOR EACH ROW EXECUTE FUNCTION referential_touch();
ALTER TABLE candidate_search_preferences
  ADD COLUMN responsibility_level_id uuid REFERENCES responsibility_levels(id) ON DELETE RESTRICT,
  ADD COLUMN education_domain_id uuid REFERENCES education_domains(id) ON DELETE RESTRICT;
CREATE INDEX candidate_search_responsibility_idx ON candidate_search_preferences(responsibility_level_id);
CREATE INDEX candidate_search_domain_idx ON candidate_search_preferences(education_domain_id);

-- Retain only deidentified consent/document proof when a subject is erased.
ALTER TABLE user_consents ALTER COLUMN user_id DROP NOT NULL,
  DROP CONSTRAINT user_consents_user_id_fkey,
  ADD CONSTRAINT user_consents_user_id_fkey FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL;
CREATE TABLE data_erasure_jobs (
  request_id uuid PRIMARY KEY REFERENCES data_requests(id) ON DELETE RESTRICT,
  database_erased_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE data_erasure_media (
  request_id uuid NOT NULL REFERENCES data_erasure_jobs(request_id) ON DELETE CASCADE,
  storage_key text NOT NULL, PRIMARY KEY(request_id,storage_key)
);

-- Down Migration
-- Refuse reversal when deidentified legal proof or erasure receipts would be lost.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM user_consents WHERE user_id IS NULL) OR EXISTS(SELECT 1 FROM data_erasure_jobs)
 THEN RAISE EXCEPTION 'erasure proof exists: restore/recovery review required before rollback'; END IF;
END $$;
DROP TABLE data_erasure_media;
DROP TABLE data_erasure_jobs;
ALTER TABLE user_consents DROP CONSTRAINT user_consents_user_id_fkey,
 ADD CONSTRAINT user_consents_user_id_fkey FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT,
 ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE candidate_search_preferences DROP COLUMN education_domain_id, DROP COLUMN responsibility_level_id;
DROP TABLE education_domains;
DROP TABLE responsibility_levels;
