-- Up Migration
-- Declared professional preferences only; existing sector/contract referentials, no seeded taxonomy.
CREATE TABLE candidate_search_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sector_id uuid REFERENCES sectors(id) ON DELETE RESTRICT,
  remote_work boolean
);
CREATE TABLE candidate_contract_preferences (
  user_id uuid NOT NULL REFERENCES candidate_search_preferences(user_id) ON DELETE CASCADE,
  contract_type_id uuid NOT NULL REFERENCES contract_types(id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, contract_type_id)
);
-- Down Migration
-- Reverting removes the new declared preferences; never run against user data without backup/review.
DROP TABLE candidate_contract_preferences;
DROP TABLE candidate_search_preferences;
