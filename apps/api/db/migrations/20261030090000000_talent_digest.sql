-- Up Migration
-- « Nouveaux talents pour vous » (demande de Choof CV du 21/10/2026, D-074) : notification périodique au recruteur
-- des NOUVEAUX CV vidéo compatibles avec les offres ouvertes de son entreprise (ou, sans offre ouverte, avec le
-- profil de l'entreprise), par le moteur explicable du §8 (aucune popularité). Le recruteur choisit la fréquence
-- (§5 « l'utilisateur garde le contrôle sur … ses notifications ») : chaque semaine par défaut, chaque jour, jamais.

-- 1. Réglage du recruteur ; sans ligne : chaque semaine, jamais encore examiné. `checked_at` : dernier examen, borne
--    de la période suivante (seuls les CV vidéo publiés depuis sont « nouveaux »), même sans notification envoyée.
CREATE TABLE recruiter_talent_digests (
  recruiter_user_id uuid NOT NULL,
  frequency text NOT NULL DEFAULT 'WEEKLY',
  checked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recruiter_talent_digests_pkey PRIMARY KEY (recruiter_user_id),
  CONSTRAINT recruiter_talent_digests_user_fkey FOREIGN KEY (recruiter_user_id)
    REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT recruiter_talent_digests_frequency_check CHECK (frequency IN ('WEEKLY', 'DAILY', 'OFF'))
);

-- 2. Notification TALENT_DIGEST : nombre de nouveaux talents (`data.count`) ; offre de l'entreprise pour laquelle le
--    plus pertinent d'entre eux est proposé (`job_offer_id`, absente si le classement vient du profil de l'entreprise).
ALTER TABLE notifications
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE', 'COMPANY_VERIFICATION', 'VIDEO_CV_MODERATION',
    'REPORT_HANDLED', 'SPEED_MEETING', 'ANNOUNCEMENT', 'JOB_OFFER_REMOVED', 'SKILL_PROPOSAL', 'TALENT_DIGEST')),
  DROP CONSTRAINT notifications_target_check,
  ADD CONSTRAINT notifications_target_check CHECK (
    (type <> 'MESSAGE' OR conversation_id IS NOT NULL)
    AND (type NOT IN ('APPLICATION_RECEIVED', 'APPLICATION_STATUS', 'APPLICATION_WITHDRAWN')
      OR application_id IS NOT NULL)
    AND (type NOT IN ('INVITATION', 'INVITATION_RESPONSE') OR invitation_id IS NOT NULL)
    AND (type <> 'COMPANY_VERIFICATION' OR company_id IS NOT NULL)
    AND (type <> 'VIDEO_CV_MODERATION' OR video_cv_id IS NOT NULL)
    AND (type <> 'REPORT_HANDLED' OR report_id IS NOT NULL)
    AND (type <> 'SPEED_MEETING' OR (speed_meeting_id IS NOT NULL AND data ? 'kind'))
    AND (type <> 'ANNOUNCEMENT' OR (data ? 'title' AND data ? 'body'))
    AND (type <> 'JOB_OFFER_REMOVED' OR job_offer_id IS NOT NULL)
    AND (type <> 'SKILL_PROPOSAL' OR (data ? 'label' AND data ? 'status'))
    AND (type <> 'TALENT_DIGEST' OR (company_id IS NOT NULL AND jsonb_typeof(data -> 'count') = 'number'))
  );

-- Down Migration

DELETE FROM notifications WHERE type = 'TALENT_DIGEST';
ALTER TABLE notifications
  DROP CONSTRAINT notifications_target_check,
  ADD CONSTRAINT notifications_target_check CHECK (
    (type <> 'MESSAGE' OR conversation_id IS NOT NULL)
    AND (type NOT IN ('APPLICATION_RECEIVED', 'APPLICATION_STATUS', 'APPLICATION_WITHDRAWN')
      OR application_id IS NOT NULL)
    AND (type NOT IN ('INVITATION', 'INVITATION_RESPONSE') OR invitation_id IS NOT NULL)
    AND (type <> 'COMPANY_VERIFICATION' OR company_id IS NOT NULL)
    AND (type <> 'VIDEO_CV_MODERATION' OR video_cv_id IS NOT NULL)
    AND (type <> 'REPORT_HANDLED' OR report_id IS NOT NULL)
    AND (type <> 'SPEED_MEETING' OR (speed_meeting_id IS NOT NULL AND data ? 'kind'))
    AND (type <> 'ANNOUNCEMENT' OR (data ? 'title' AND data ? 'body'))
    AND (type <> 'JOB_OFFER_REMOVED' OR job_offer_id IS NOT NULL)
    AND (type <> 'SKILL_PROPOSAL' OR (data ? 'label' AND data ? 'status'))
  ),
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE', 'COMPANY_VERIFICATION', 'VIDEO_CV_MODERATION',
    'REPORT_HANDLED', 'SPEED_MEETING', 'ANNOUNCEMENT', 'JOB_OFFER_REMOVED', 'SKILL_PROPOSAL'));
DROP TABLE recruiter_talent_digests;
