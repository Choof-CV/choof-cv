-- Up Migration
-- Équipe de l'entreprise et partage de profils (CDC §7.2 « partager dans l'équipe » ; règle validée par Omar le
-- 13/10/2026 : plusieurs recruteurs par entreprise, invités par leur adresse e-mail). Les rôles et droits
-- différenciés restent une évolution (§7.1) : tous les membres ont les mêmes droits, sauf la fiche de
-- l'entreprise et l'équipe, gérées par le représentant (créateur de l'entreprise).

-- Représentant : le membre qui a créé l'entreprise (toutes les lignes existantes, une par entreprise).
ALTER TABLE company_members ADD COLUMN is_representative boolean NOT NULL DEFAULT false;
UPDATE company_members SET is_representative = true;
CREATE UNIQUE INDEX company_members_one_representative_idx ON company_members (company_id)
  WHERE is_representative;

-- Invitation d'un collègue par son adresse e-mail : acceptée depuis son compte recruteur vérifié portant cette
-- adresse (aucun lien ni code n'est envoyé ; le compte vérifié prouve l'adresse).
CREATE TABLE company_member_invitations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  email text NOT NULL,
  invited_by_user_id uuid,
  status text NOT NULL DEFAULT 'PENDING',
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CONSTRAINT company_member_invitations_pkey PRIMARY KEY (id),
  CONSTRAINT company_member_invitations_company_fkey FOREIGN KEY (company_id)
    REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT company_member_invitations_inviter_fkey FOREIGN KEY (invited_by_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT company_member_invitations_email_check CHECK (
    email = lower(email) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' AND char_length(email) <= 254
  ),
  CONSTRAINT company_member_invitations_status_check CHECK (
    status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED')
  ),
  CONSTRAINT company_member_invitations_responded_check CHECK ((status = 'PENDING') = (responded_at IS NULL))
);
CREATE UNIQUE INDEX company_member_invitations_pending_idx ON company_member_invitations (company_id, email)
  WHERE status = 'PENDING';
CREATE INDEX company_member_invitations_email_idx ON company_member_invitations (email) WHERE status = 'PENDING';

-- Profil partagé avec un collègue de la même entreprise, avec un mot facultatif.
CREATE TABLE team_shares (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  video_cv_id uuid NOT NULL,
  from_user_id uuid NOT NULL,
  to_user_id uuid NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CONSTRAINT team_shares_pkey PRIMARY KEY (id),
  CONSTRAINT team_shares_company_fkey FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT team_shares_video_fkey FOREIGN KEY (video_cv_id) REFERENCES video_cvs (id) ON DELETE CASCADE,
  CONSTRAINT team_shares_from_fkey FOREIGN KEY (from_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT team_shares_to_fkey FOREIGN KEY (to_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT team_shares_distinct_check CHECK (from_user_id <> to_user_id),
  CONSTRAINT team_shares_note_check CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500)
);
CREATE INDEX team_shares_to_idx ON team_shares (to_user_id, created_at DESC);
CREATE INDEX team_shares_from_idx ON team_shares (from_user_id, created_at DESC);

-- Down Migration

DROP TABLE team_shares;
DROP TABLE company_member_invitations;
-- Les membres ajoutés par invitation restent rattachés à leur entreprise (aucune donnée supprimée en silence).
DROP INDEX company_members_one_representative_idx;
ALTER TABLE company_members DROP COLUMN is_representative;
