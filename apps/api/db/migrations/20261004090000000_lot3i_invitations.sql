-- Lot 3.I — Invitations du recruteur vers le candidat (CDC §7.2 « inviter à postuler », §7.4 « envoyer une
-- invitation à un entretien ou une demande d'information »). Trois types :
--   APPLY        : inviter un candidat visible à postuler à une offre ouverte de l'entreprise ;
--   INTERVIEW    : inviter à un entretien (présentiel ou téléphone ; entretien vidéo : A2, hors lot), sur une
--                  candidature reçue ;
--   INFO_REQUEST : une question, une réponse texte unique du candidat, sur une candidature reçue (pas de la
--                  messagerie : ni conversation, ni pièce jointe).
-- Statuts : PENDING (en attente), ACCEPTED (acceptée ; pour INFO_REQUEST : répondue), DECLINED (refusée),
-- CANCELLED (annulée par l'entreprise), EXPIRED (expirée). Seule une invitation en attente change de statut.
-- Aucune donnée insérée, sauf la valeur PROVISOIRE de la limite quotidienne (O-046).

-- Up Migration

-- Clés composites : une invitation porte sur une offre DE SON entreprise, et une candidature DE CE candidat à
-- CETTE offre (cohérence garantie par la base, pas seulement par l'API).
ALTER TABLE job_offers ADD CONSTRAINT job_offers_id_company_key UNIQUE (id, company_id);
ALTER TABLE applications ADD CONSTRAINT applications_id_user_job_key UNIQUE (id, user_id, job_offer_id);

CREATE TABLE invitations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING',
  company_id uuid NOT NULL,
  -- Auteur (recruteur membre de l'entreprise) : audit et limite quotidienne.
  recruiter_user_id uuid NOT NULL,
  candidate_user_id uuid NOT NULL,
  job_offer_id uuid NOT NULL,
  -- Candidature d'origine (INTERVIEW, INFO_REQUEST) ; NULL pour APPLY (la candidature créée référence
  -- l'invitation : `applications.invitation_id`).
  application_id uuid,
  -- APPLY, INTERVIEW : mot facultatif de l'entreprise ; INFO_REQUEST : la question (obligatoire).
  message text,
  interview_mode text,
  interview_at timestamptz,
  -- Lieu (présentiel, obligatoire) ou consigne courte (téléphone, facultative).
  interview_details text,
  -- Réponse texte unique du candidat (INFO_REQUEST).
  answer text,
  responded_at timestamptz,
  cancelled_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invitations_pkey PRIMARY KEY (id),
  CONSTRAINT invitations_id_candidate_job_key UNIQUE (id, candidate_user_id, job_offer_id),
  CONSTRAINT invitations_member_fkey FOREIGN KEY (company_id, recruiter_user_id)
    REFERENCES company_members (company_id, user_id) ON DELETE CASCADE,
  CONSTRAINT invitations_job_offer_fkey FOREIGN KEY (job_offer_id, company_id)
    REFERENCES job_offers (id, company_id) ON DELETE CASCADE,
  CONSTRAINT invitations_candidate_fkey FOREIGN KEY (candidate_user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT invitations_application_fkey FOREIGN KEY (application_id, candidate_user_id, job_offer_id)
    REFERENCES applications (id, user_id, job_offer_id) ON DELETE CASCADE,
  CONSTRAINT invitations_kind_check CHECK (kind IN ('APPLY', 'INTERVIEW', 'INFO_REQUEST')),
  CONSTRAINT invitations_status_check CHECK (
    status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED')
  ),
  CONSTRAINT invitations_message_check CHECK (message ~ '[^[:space:]]' AND char_length(message) <= 1000),
  CONSTRAINT invitations_interview_mode_check CHECK (interview_mode IN ('ON_SITE', 'PHONE')),
  CONSTRAINT invitations_interview_details_check CHECK (
    interview_details ~ '[^[:space:]]' AND interview_details !~ '[[:cntrl:]]'
    AND char_length(interview_details) <= 200
  ),
  CONSTRAINT invitations_answer_check CHECK (answer ~ '[^[:space:]]' AND char_length(answer) <= 2000),
  -- Règles propres à chaque type.
  CONSTRAINT invitations_apply_check CHECK (
    kind <> 'APPLY' OR (application_id IS NULL AND interview_mode IS NULL AND interview_at IS NULL
      AND interview_details IS NULL AND answer IS NULL)
  ),
  CONSTRAINT invitations_interview_check CHECK (
    kind <> 'INTERVIEW' OR (application_id IS NOT NULL AND interview_mode IS NOT NULL
      AND interview_at IS NOT NULL AND answer IS NULL
      AND (interview_mode <> 'ON_SITE' OR interview_details IS NOT NULL))
  ),
  CONSTRAINT invitations_info_request_check CHECK (
    kind <> 'INFO_REQUEST' OR (application_id IS NOT NULL AND message IS NOT NULL AND interview_mode IS NULL
      AND interview_at IS NULL AND interview_details IS NULL AND status <> 'DECLINED'
      AND (status = 'ACCEPTED') = (answer IS NOT NULL))
  ),
  -- Dates cohérentes avec le statut.
  CONSTRAINT invitations_responded_check CHECK (
    (status IN ('ACCEPTED', 'DECLINED')) = (responded_at IS NOT NULL)
  ),
  CONSTRAINT invitations_cancelled_check CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL)),
  CONSTRAINT invitations_expired_check CHECK ((status = 'EXPIRED') = (expired_at IS NOT NULL)),
  CONSTRAINT invitations_timestamps_check CHECK (updated_at >= created_at)
);
-- Une seule invitation à postuler en attente ou acceptée par candidat et par offre.
CREATE UNIQUE INDEX invitations_apply_open_key ON invitations (candidate_user_id, job_offer_id)
  WHERE kind = 'APPLY' AND status IN ('PENDING', 'ACCEPTED');
-- Une seule invitation à un entretien, ou demande d'information, en attente par candidature.
CREATE UNIQUE INDEX invitations_application_pending_key ON invitations (application_id, kind)
  WHERE status = 'PENDING';
CREATE INDEX invitations_candidate_created_idx ON invitations (candidate_user_id, created_at DESC, id DESC);
CREATE INDEX invitations_company_created_idx ON invitations (company_id, created_at DESC, id DESC);
CREATE INDEX invitations_recruiter_created_idx ON invitations (recruiter_user_id, created_at);
CREATE INDEX invitations_job_offer_id_idx ON invitations (job_offer_id);
CREATE INDEX invitations_application_id_idx ON invitations (application_id);
CREATE TRIGGER invitations_touch BEFORE UPDATE ON invitations
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Contenu de l'invitation immuable ; seule une invitation en attente change de statut (les autres statuts sont
-- définitifs).
CREATE FUNCTION invitations_guard() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.kind, NEW.company_id, NEW.recruiter_user_id, NEW.candidate_user_id, NEW.job_offer_id, NEW.application_id,
      NEW.message, NEW.interview_mode, NEW.interview_at, NEW.interview_details, NEW.created_at)
     IS DISTINCT FROM
     (OLD.kind, OLD.company_id, OLD.recruiter_user_id, OLD.candidate_user_id, OLD.job_offer_id, OLD.application_id,
      OLD.message, OLD.interview_mode, OLD.interview_at, OLD.interview_details, OLD.created_at) THEN
    RAISE EXCEPTION 'invitations : contenu de l''invitation immuable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'PENDING' AND (NEW.status, NEW.answer) IS DISTINCT FROM (OLD.status, OLD.answer) THEN
    RAISE EXCEPTION 'invitations : statut définitif' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invitations_guard BEFORE UPDATE ON invitations
  FOR EACH ROW EXECUTE FUNCTION invitations_guard();

-- Candidature issue d'une invitation à postuler (§7.2) : référence conservée. Même candidat et même offre
-- (clé composite) ; l'invitation supprimée, la candidature reste (référence effacée).
ALTER TABLE applications
  ADD COLUMN invitation_id uuid,
  ADD CONSTRAINT applications_invitation_key UNIQUE (invitation_id),
  ADD CONSTRAINT applications_invitation_fkey FOREIGN KEY (invitation_id, user_id, job_offer_id)
    REFERENCES invitations (id, candidate_user_id, job_offer_id) ON DELETE SET NULL (invitation_id);

-- Limite anti-spam : invitations envoyées par un recruteur sur 24 heures glissantes (§9.1 « protection contre le
-- spam », §10 « limites »). NULL : aucune limite. Valeur PROVISOIRE (20), non exigée par le CDC : décision
-- ouverte O-046.
ALTER TABLE recruiter_settings
  ADD COLUMN daily_invitation_limit integer,
  ADD CONSTRAINT recruiter_settings_daily_invitation_limit_check CHECK (daily_invitation_limit >= 1);
UPDATE recruiter_settings SET daily_invitation_limit = 20;

-- Down Migration

ALTER TABLE recruiter_settings
  DROP CONSTRAINT recruiter_settings_daily_invitation_limit_check,
  DROP COLUMN daily_invitation_limit;
ALTER TABLE applications
  DROP CONSTRAINT applications_invitation_fkey,
  DROP CONSTRAINT applications_invitation_key,
  DROP COLUMN invitation_id;
DROP TABLE invitations;
DROP FUNCTION invitations_guard();
ALTER TABLE applications DROP CONSTRAINT applications_id_user_job_key;
ALTER TABLE job_offers DROP CONSTRAINT job_offers_id_company_key;
