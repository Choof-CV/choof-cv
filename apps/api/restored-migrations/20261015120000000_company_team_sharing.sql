-- Plusieurs recruteurs par entreprise, invités par e-mail ; partage interne (§7.2).
-- Up Migration
ALTER TABLE company_members ADD COLUMN member_role text NOT NULL DEFAULT 'MEMBER'
  CHECK (member_role IN ('OWNER', 'MEMBER'));
-- Conserver les membres existants et désigner un seul responsable de chaque entreprise.
WITH owners AS (
  SELECT DISTINCT ON (company_id) company_id, user_id FROM company_members
  ORDER BY company_id, created_at, user_id
)
UPDATE company_members m SET member_role = 'OWNER' FROM owners o
WHERE m.company_id = o.company_id AND m.user_id = o.user_id;
CREATE UNIQUE INDEX company_members_owner_key ON company_members(company_id) WHERE member_role = 'OWNER';

CREATE TABLE company_team_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES users(id),
  email text NOT NULL CHECK (email = lower(email) AND char_length(email) <= 254),
  language text NOT NULL CHECK (language IN ('fr', 'ar')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED')),
  accepted_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  sent_at timestamptz,
  delivery_attempted_at timestamptz,
  delivery_requested_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at),
  CHECK ((status = 'ACCEPTED') = (accepted_by IS NOT NULL))
);
CREATE UNIQUE INDEX company_team_invitations_pending_key ON company_team_invitations(company_id, email) WHERE status = 'PENDING';
CREATE INDEX company_team_invitations_email_idx ON company_team_invitations(email, created_at DESC);
CREATE INDEX company_team_invitations_outbox_idx ON company_team_invitations(created_at) WHERE status = 'PENDING' AND sent_at IS NULL;

CREATE TABLE company_candidate_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  video_cv_id uuid NOT NULL REFERENCES video_cvs(id) ON DELETE CASCADE,
  shared_by uuid NOT NULL REFERENCES users(id),
  note text CHECK (char_length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id, video_cv_id)
);
CREATE INDEX company_candidate_shares_page_idx ON company_candidate_shares(company_id, created_at DESC, id DESC);
CREATE TABLE company_team_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL CHECK (action IN ('INVITED', 'RESENT', 'REVOKED', 'ACCEPTED', 'DECLINED', 'SHARED', 'UNSHARED')),
  subject_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Down Migration
DROP TABLE company_team_audit;
DROP TABLE company_candidate_shares;
DROP TABLE company_team_invitations;
DROP INDEX company_members_owner_key;
ALTER TABLE company_members DROP COLUMN member_role;
