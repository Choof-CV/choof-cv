CREATE TABLE users (
  id uuid PRIMARY KEY, email text NOT NULL UNIQUE,
  password_hash text NOT NULL, role text NOT NULL CHECK (role IN ('candidate','recruiter','admin')),
  name text NOT NULL, language text NOT NULL CHECK (language IN ('fr','ar')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE user_consents (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  terms_version text NOT NULL, privacy_version text NOT NULL,
  processing boolean NOT NULL CHECK (processing), accepted_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE candidate_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city text NOT NULL DEFAULT '', skills jsonb NOT NULL DEFAULT '[]',
  urgent_consent boolean NOT NULL DEFAULT false, title text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE companies (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '', city text NOT NULL DEFAULT '', sector text NOT NULL DEFAULT '',
  representative_function text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', description text NOT NULL DEFAULT '',
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','rejected')),
  verification_reason text, verified_by uuid REFERENCES users(id), verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth_challenges (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
  code_hash text NOT NULL, expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0, used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_challenges_user_idx ON auth_challenges(user_id,purpose,created_at DESC);
CREATE TABLE auth_sessions (
  token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
CREATE TABLE auth_rate_limits (
  key_hash text PRIMARY KEY, window_at timestamptz NOT NULL, attempts integer NOT NULL
);
CREATE TABLE identity_audit (
  id uuid PRIMARY KEY, actor_id uuid REFERENCES users(id), subject_id uuid REFERENCES users(id),
  action text NOT NULL, payload jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth_outbox (
  id uuid PRIMARY KEY REFERENCES auth_challenges(id) ON DELETE CASCADE,
  encrypted_message text NOT NULL, delivered_at timestamptz
);
CREATE TABLE live_events (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id),
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 100),
  status text NOT NULL CHECK (status IN ('published','open','closed','cancelled')), data jsonb NOT NULL
);
CREATE INDEX live_events_owner_idx ON live_events(owner_id);
CREATE TABLE live_slots (
  event_id uuid NOT NULL REFERENCES live_events(id), slot_index integer NOT NULL CHECK (slot_index >= 0),
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  PRIMARY KEY(event_id,slot_index)
);
CREATE TABLE live_registrations (
  id uuid PRIMARY KEY, event_id uuid NOT NULL REFERENCES live_events(id),
  candidate_id uuid NOT NULL REFERENCES users(id), slot_index integer,
  status text NOT NULL CHECK (status IN ('confirmed','waitlisted','withdrawn','completed','absent')),
  data jsonb NOT NULL, FOREIGN KEY(event_id,slot_index) REFERENCES live_slots(event_id,slot_index)
);
CREATE UNIQUE INDEX live_registration_candidate_active ON live_registrations(event_id,candidate_id) WHERE status <> 'withdrawn';
CREATE UNIQUE INDEX live_registration_slot_active ON live_registrations(event_id,slot_index) WHERE status <> 'withdrawn' AND slot_index IS NOT NULL;
CREATE TABLE live_notifications (
  id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES users(id), event_id uuid NOT NULL REFERENCES live_events(id),
  notice_key text NOT NULL, data jsonb NOT NULL, UNIQUE(account_id,notice_key)
);
CREATE TABLE live_audit (
  id bigserial PRIMARY KEY, event_id uuid NOT NULL REFERENCES live_events(id), actor_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL, at timestamptz NOT NULL
);
