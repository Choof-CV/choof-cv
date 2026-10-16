-- Authentification MVP (roadmap LOT 09) : inscription, vérification par code, connexion, sessions.
--
-- Choix consignés (docs/TECHNICAL-DECISIONS.md) : authentification interne (O-026, option A), mot de passe +
-- code de vérification (O-008), un compte = un rôle (A11). Mots de passe hachés par scrypt (CDC §11), codes et
-- jetons de session stockés uniquement sous forme d'empreinte SHA-256 (jamais en clair).
-- Aucune donnée n'est insérée. La fonction referential_touch() est celle de la migration LOT 08.

-- Up Migration

CREATE TABLE users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  role text NOT NULL,
  email text,
  phone text,
  password_hash text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING_VERIFICATION',
  verified_at timestamptz,
  failed_login_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_pkey PRIMARY KEY (id),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_phone_key UNIQUE (phone),
  CONSTRAINT users_role_check CHECK (role IN ('CANDIDATE', 'RECRUITER')),
  CONSTRAINT users_status_check CHECK (status IN ('PENDING_VERIFICATION', 'ACTIVE')),
  -- Inscription par téléphone ou adresse électronique (CDC §6.1) : au moins un identifiant.
  CONSTRAINT users_identifier_check CHECK (num_nonnulls(email, phone) >= 1),
  CONSTRAINT users_email_check CHECK (
    email = lower(email) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$' AND char_length(email) <= 254
  ),
  -- Numéro au format international E.164.
  CONSTRAINT users_phone_check CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT users_verified_check CHECK ((status = 'ACTIVE') = (verified_at IS NOT NULL)),
  CONSTRAINT users_password_hash_check CHECK (password_hash ~ '^scrypt\$'),
  CONSTRAINT users_failed_login_count_check CHECK (failed_login_count >= 0),
  CONSTRAINT users_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER users_touch BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Codes de vérification à usage unique : empreinte seule, durée limitée, nombre d'essais limité.
CREATE TABLE verification_codes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  purpose text NOT NULL,
  channel text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT verification_codes_pkey PRIMARY KEY (id),
  CONSTRAINT verification_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT verification_codes_purpose_check CHECK (purpose IN ('REGISTRATION')),
  CONSTRAINT verification_codes_channel_check CHECK (channel IN ('EMAIL', 'SMS')),
  CONSTRAINT verification_codes_code_hash_check CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT verification_codes_attempts_check CHECK (attempts >= 0),
  CONSTRAINT verification_codes_expiry_check CHECK (expires_at > created_at)
);
CREATE INDEX verification_codes_user_id_idx ON verification_codes (user_id, purpose, created_at DESC);

-- Sessions : jeton opaque côté client, empreinte SHA-256 côté serveur ; révocables (déconnexion).
CREATE TABLE sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT sessions_pkey PRIMARY KEY (id),
  CONSTRAINT sessions_token_hash_key UNIQUE (token_hash),
  CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT sessions_token_hash_check CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT sessions_expiry_check CHECK (expires_at > created_at)
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

-- Consentements obligatoires à l'inscription (CDC §6.1, §11) : preuve conservée (ON DELETE RESTRICT).
CREATE TABLE user_consents (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  consent_type text NOT NULL,
  document_version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_consents_pkey PRIMARY KEY (id),
  CONSTRAINT user_consents_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT user_consents_key UNIQUE (user_id, consent_type, document_version),
  CONSTRAINT user_consents_type_check CHECK (consent_type IN ('TERMS', 'PRIVACY', 'DATA_PROCESSING')),
  CONSTRAINT user_consents_version_check CHECK (document_version ~ '[^[:space:]]')
);

-- Down Migration

DROP TABLE user_consents;
DROP TABLE sessions;
DROP TABLE verification_codes;
DROP TABLE users;
