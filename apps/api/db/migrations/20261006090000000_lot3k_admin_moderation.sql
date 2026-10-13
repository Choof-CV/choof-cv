-- Lot 3.K — Administration et modération (CDC §10 Utilisateurs, Vidéos, Entreprises, Signalements ; §11 rôles
-- séparés et journalisation des actions sensibles ; §7.1 vérification des entreprises). Choix d'Omar du 04/10/2026 :
--   - rôles ADMIN (tout) et MODERATOR (signalements, vidéos), comptes créés en ligne de commande (db/staff.ts),
--     jamais par l'inscription publique ;
--   - modération des CV vidéo APRÈS publication (A7) : file des nouvelles publications et des vidéos signalées ;
--     refus = retrait du fil avec motif, jamais de suppression ;
--   - entreprise refusée ou restreinte : actions sortantes bloquées par l'API, offres ouvertes mises en pause ;
--   - console d'administration : API seule dans ce lot (D-020 à valider).
-- Journal des décisions en ajout seulement (`moderation_decisions`). Aucune donnée insérée.

-- Up Migration

-- Comptes : rôles d'administration et suspension (§10 « suspendre, réactiver »). Un compte suspendu n'a plus de
-- session valide (lecture de session : comptes actifs seulement) ni de connexion possible.
ALTER TABLE users
  DROP CONSTRAINT users_role_check,
  ADD CONSTRAINT users_role_check CHECK (role IN ('CANDIDATE', 'RECRUITER', 'MODERATOR', 'ADMIN')),
  DROP CONSTRAINT users_status_check,
  ADD CONSTRAINT users_status_check CHECK (status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED')),
  DROP CONSTRAINT users_verified_check,
  ADD CONSTRAINT users_verified_check CHECK ((status = 'PENDING_VERIFICATION') = (verified_at IS NULL)),
  ADD COLUMN suspended_at timestamptz,
  ADD COLUMN suspension_reason text,
  ADD CONSTRAINT users_suspension_check CHECK (
    (status = 'SUSPENDED') = (suspended_at IS NOT NULL)
    AND (status = 'SUSPENDED') = (suspension_reason IS NOT NULL)
    AND (suspension_reason IS NULL OR (suspension_reason ~ '[^[:space:]]' AND char_length(suspension_reason) <= 1000))
  );

-- Vérification des entreprises (§7.1, §10) : motif obligatoire d'un refus ou d'une restriction, communiqué à
-- l'entreprise ; date de la dernière décision.
ALTER TABLE companies
  ADD COLUMN verification_reason text,
  ADD COLUMN verification_decided_at timestamptz,
  ADD CONSTRAINT companies_verification_reason_check CHECK (
    (verification_status IN ('REJECTED', 'RESTRICTED')) <= (verification_reason IS NOT NULL)
    AND (verification_reason IS NULL OR (verification_reason ~ '[^[:space:]]' AND char_length(verification_reason) <= 1000))
  );

-- Modération des CV vidéo après publication (A7) : refus par la modération (motif communiqué au candidat), date
-- de la dernière validation. Une nouvelle publication (date plus récente) revient dans la file.
ALTER TABLE video_cvs
  DROP CONSTRAINT video_cvs_refusal_check,
  ADD CONSTRAINT video_cvs_refusal_check CHECK (
    (status = 'REFUSED') = (refusal_reason IS NOT NULL)
    AND refusal_reason IN ('PROCESSING_FAILED', 'MODERATION')
  ),
  ADD COLUMN moderation_reason text,
  ADD COLUMN reviewed_at timestamptz,
  ADD CONSTRAINT video_cvs_moderation_check CHECK (
    (refusal_reason IS NOT DISTINCT FROM 'MODERATION') = (moderation_reason IS NOT NULL)
    AND (moderation_reason IS NULL OR (moderation_reason ~ '[^[:space:]]' AND char_length(moderation_reason) <= 1000))
  );
CREATE INDEX video_cvs_moderation_queue_idx ON video_cvs (published_at) WHERE status = 'PUBLISHED';

-- Motif de modération effacé dès que la vidéo n'est plus refusée par la modération (remplacement par le candidat).
CREATE FUNCTION video_cvs_clear_moderation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.refusal_reason IS DISTINCT FROM 'MODERATION' THEN
    NEW.moderation_reason := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER video_cvs_clear_moderation BEFORE UPDATE ON video_cvs
  FOR EACH ROW EXECUTE FUNCTION video_cvs_clear_moderation();

-- Signalements (§10 « catégorie, urgence, pièces, traitement, décision ») : urgence déduite de la catégorie à la
-- création (valeurs PROVISOIRES : O-048), décision et motif du traitement, auteur et date du traitement.
ALTER TABLE reports
  ADD COLUMN urgency text NOT NULL DEFAULT 'NORMAL',
  ADD COLUMN decision text,
  ADD COLUMN decision_reason text,
  ADD COLUMN handled_by_user_id uuid,
  ADD COLUMN handled_at timestamptz,
  ADD CONSTRAINT reports_urgency_check CHECK (urgency IN ('LOW', 'NORMAL', 'HIGH')),
  ADD CONSTRAINT reports_handled_by_user_id_fkey FOREIGN KEY (handled_by_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT reports_decision_check CHECK (
    (status IN ('RESOLVED', 'DISMISSED')) = (decision IS NOT NULL)
    AND (status IN ('RESOLVED', 'DISMISSED')) = (handled_at IS NOT NULL)
    AND (status IN ('RESOLVED', 'DISMISSED')) = (decision_reason IS NOT NULL)
    AND (decision IS NULL OR decision IN ('ACTION_TAKEN', 'NO_ACTION'))
    AND (status <> 'DISMISSED' OR decision = 'NO_ACTION')
    AND (decision_reason IS NULL OR (decision_reason ~ '[^[:space:]]' AND char_length(decision_reason) <= 1000))
  );
CREATE INDEX reports_queue_idx ON reports (urgency, created_at) WHERE status IN ('OPEN', 'IN_REVIEW');
CREATE INDEX reports_handled_by_user_id_idx ON reports (handled_by_user_id);

CREATE FUNCTION reports_set_urgency() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.urgency := CASE NEW.category
    WHEN 'HARASSMENT' THEN 'HIGH'
    WHEN 'FRAUD' THEN 'HIGH'
    WHEN 'SPAM' THEN 'LOW'
    ELSE 'NORMAL'
  END;
  RETURN NEW;
END;
$$;
CREATE TRIGGER reports_set_urgency BEFORE INSERT ON reports
  FOR EACH ROW EXECUTE FUNCTION reports_set_urgency();

-- Journal des décisions d'administration et de modération (§10 « journal des décisions », §11 « journalisation des
-- actions sensibles ») : en ajout seulement ; l'objet n'est pas une clé étrangère (le journal survit à l'objet).
CREATE TABLE moderation_decisions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  object_type text NOT NULL,
  object_id uuid NOT NULL,
  decision text NOT NULL,
  reason text,
  moderator_user_id uuid,
  moderator_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT moderation_decisions_pkey PRIMARY KEY (id),
  CONSTRAINT moderation_decisions_moderator_fkey FOREIGN KEY (moderator_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV')
  ),
  CONSTRAINT moderation_decisions_decision_check CHECK (decision IN ('SUSPEND', 'REINSTATE', 'VERIFY', 'REJECT',
    'RESTRICT', 'REVIEW', 'RESOLVE', 'DISMISS', 'APPROVE', 'REMOVE')),
  CONSTRAINT moderation_decisions_role_check CHECK (moderator_role IN ('ADMIN', 'MODERATOR')),
  CONSTRAINT moderation_decisions_reason_check CHECK (
    reason IS NULL OR (reason ~ '[^[:space:]]' AND char_length(reason) <= 1000)
  ),
  -- Décisions qui pénalisent : motif obligatoire.
  CONSTRAINT moderation_decisions_reason_required_check CHECK (
    decision NOT IN ('SUSPEND', 'REJECT', 'RESTRICT', 'REMOVE', 'RESOLVE', 'DISMISS') OR reason IS NOT NULL
  )
);
CREATE INDEX moderation_decisions_object_idx ON moderation_decisions (object_type, object_id, created_at DESC);
CREATE INDEX moderation_decisions_moderator_idx ON moderation_decisions (moderator_user_id);

CREATE FUNCTION moderation_decisions_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'moderation_decisions : journal en ajout seulement' USING ERRCODE = 'check_violation';
  END IF;
  -- Seul l'auteur peut être effacé, par la suppression de son compte.
  IF (NEW.id, NEW.object_type, NEW.object_id, NEW.decision, NEW.reason, NEW.moderator_role, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.object_type, OLD.object_id, OLD.decision, OLD.reason, OLD.moderator_role,
       OLD.created_at)
     OR NEW.moderator_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'moderation_decisions : journal en ajout seulement' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER moderation_decisions_append_only BEFORE UPDATE OR DELETE ON moderation_decisions
  FOR EACH ROW EXECUTE FUNCTION moderation_decisions_append_only();

-- Notifications des décisions (§10 « décision et notification ») : entreprise vérifiée, refusée ou restreinte
-- (membres) ; CV vidéo refusé par la modération (candidat) ; signalement traité (auteur).
ALTER TABLE notifications
  ADD COLUMN company_id uuid,
  ADD COLUMN video_cv_id uuid,
  ADD COLUMN report_id uuid,
  ADD CONSTRAINT notifications_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  ADD CONSTRAINT notifications_video_cv_id_fkey FOREIGN KEY (video_cv_id) REFERENCES video_cvs (id) ON DELETE CASCADE,
  ADD CONSTRAINT notifications_report_id_fkey FOREIGN KEY (report_id) REFERENCES reports (id) ON DELETE CASCADE,
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE', 'COMPANY_VERIFICATION', 'VIDEO_CV_MODERATION',
    'REPORT_HANDLED')),
  DROP CONSTRAINT notifications_target_check,
  ADD CONSTRAINT notifications_target_check CHECK (
    (type <> 'MESSAGE' OR conversation_id IS NOT NULL)
    AND (type NOT IN ('APPLICATION_RECEIVED', 'APPLICATION_STATUS', 'APPLICATION_WITHDRAWN')
      OR application_id IS NOT NULL)
    AND (type NOT IN ('INVITATION', 'INVITATION_RESPONSE') OR invitation_id IS NOT NULL)
    AND (type <> 'COMPANY_VERIFICATION' OR company_id IS NOT NULL)
    AND (type <> 'VIDEO_CV_MODERATION' OR video_cv_id IS NOT NULL)
    AND (type <> 'REPORT_HANDLED' OR report_id IS NOT NULL)
  );
CREATE INDEX notifications_company_id_idx ON notifications (company_id);
CREATE INDEX notifications_video_cv_id_idx ON notifications (video_cv_id);
CREATE INDEX notifications_report_id_idx ON notifications (report_id);

-- Down Migration

DROP INDEX notifications_report_id_idx;
DROP INDEX notifications_video_cv_id_idx;
DROP INDEX notifications_company_id_idx;
DELETE FROM notifications WHERE type IN ('COMPANY_VERIFICATION', 'VIDEO_CV_MODERATION', 'REPORT_HANDLED');
ALTER TABLE notifications
  DROP CONSTRAINT notifications_target_check,
  ADD CONSTRAINT notifications_target_check CHECK (
    (type <> 'MESSAGE' OR conversation_id IS NOT NULL)
    AND (type NOT IN ('APPLICATION_RECEIVED', 'APPLICATION_STATUS', 'APPLICATION_WITHDRAWN')
      OR application_id IS NOT NULL)
    AND (type NOT IN ('INVITATION', 'INVITATION_RESPONSE') OR invitation_id IS NOT NULL)
  ),
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE')),
  DROP COLUMN report_id,
  DROP COLUMN video_cv_id,
  DROP COLUMN company_id;
DROP TABLE moderation_decisions;
DROP FUNCTION moderation_decisions_append_only();
DROP TRIGGER reports_set_urgency ON reports;
DROP FUNCTION reports_set_urgency();
DROP INDEX reports_handled_by_user_id_idx;
DROP INDEX reports_queue_idx;
ALTER TABLE reports
  DROP CONSTRAINT reports_decision_check,
  DROP CONSTRAINT reports_handled_by_user_id_fkey,
  DROP CONSTRAINT reports_urgency_check,
  DROP COLUMN handled_at,
  DROP COLUMN handled_by_user_id,
  DROP COLUMN decision_reason,
  DROP COLUMN decision,
  DROP COLUMN urgency;
DROP TRIGGER video_cvs_clear_moderation ON video_cvs;
DROP FUNCTION video_cvs_clear_moderation();
DROP INDEX video_cvs_moderation_queue_idx;
ALTER TABLE video_cvs
  DROP CONSTRAINT video_cvs_moderation_check,
  DROP COLUMN reviewed_at,
  DROP COLUMN moderation_reason,
  DROP CONSTRAINT video_cvs_refusal_check,
  ADD CONSTRAINT video_cvs_refusal_check CHECK (
    (status = 'REFUSED') = (refusal_reason IS NOT NULL)
    AND refusal_reason IN ('PROCESSING_FAILED')
  );
ALTER TABLE companies
  DROP CONSTRAINT companies_verification_reason_check,
  DROP COLUMN verification_decided_at,
  DROP COLUMN verification_reason;
ALTER TABLE users
  DROP CONSTRAINT users_suspension_check,
  DROP COLUMN suspension_reason,
  DROP COLUMN suspended_at,
  DROP CONSTRAINT users_verified_check,
  ADD CONSTRAINT users_verified_check CHECK ((status = 'ACTIVE') = (verified_at IS NOT NULL)),
  DROP CONSTRAINT users_status_check,
  ADD CONSTRAINT users_status_check CHECK (status IN ('PENDING_VERIFICATION', 'ACTIVE')),
  DROP CONSTRAINT users_role_check,
  ADD CONSTRAINT users_role_check CHECK (role IN ('CANDIDATE', 'RECRUITER'));
