-- Staff accounts remain unavailable through public signup.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('candidate','recruiter','admin','moderator'));
ALTER TABLE users DROP CONSTRAINT users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active','suspended','deletion_pending'));
ALTER TABLE companies DROP CONSTRAINT companies_verification_status_check;
ALTER TABLE companies ADD CONSTRAINT companies_verification_status_check CHECK (verification_status IN ('pending','verified','rejected','restricted'));
ALTER TABLE identity_audit DROP CONSTRAINT identity_audit_actor_id_fkey;
ALTER TABLE identity_audit DROP CONSTRAINT identity_audit_subject_id_fkey;
ALTER TABLE identity_audit ADD FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE identity_audit ADD FOREIGN KEY(subject_id) REFERENCES users(id) ON DELETE SET NULL;
-- Preserve anonymized consent proofs after explicit erasure.
ALTER TABLE user_consents DROP CONSTRAINT user_consents_pkey;
ALTER TABLE user_consents ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY;
ALTER TABLE user_consents ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE user_consents ADD UNIQUE(user_id);
ALTER TABLE user_consents DROP CONSTRAINT user_consents_user_id_fkey;
ALTER TABLE user_consents ADD FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE user_consents ADD COLUMN document_snapshots jsonb;
