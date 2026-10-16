-- Up Migration
ALTER TABLE users ADD COLUMN identity_name text;
-- Down Migration
ALTER TABLE users DROP COLUMN identity_name;
