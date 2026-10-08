-- Up Migration
-- Lot 10 — écarts MVP non bloqués (audit du CDC v1.0 du 05/10/2026, docs/DELIVERY-CHECKLIST.md).

-- 1. Récupération du mot de passe (§9.2 « récupération », §11 « accès sécurisé ») : code à usage unique, même
--    mécanisme que le code d'inscription (empreinte seule, durée et essais limités).
ALTER TABLE verification_codes
  DROP CONSTRAINT verification_codes_purpose_check,
  ADD CONSTRAINT verification_codes_purpose_check CHECK (purpose IN ('REGISTRATION', 'PASSWORD_RESET'));

-- 2. Langue choisie par l'utilisateur (§6.1 « choix de langue », §13 « Utilisateur : … langue »).
ALTER TABLE users
  ADD COLUMN preferred_language text,
  ADD CONSTRAINT users_preferred_language_check CHECK (preferred_language IN ('fr', 'ar'));

-- 3. Droits sur les données (§11 « export des données et suppression du compte », §15 « Suppression : l'utilisateur
--    demande la suppression et le traitement est traçable »). Demande de suppression : compte immédiatement inactif
--    (aucune session, profil et contenus retirés de toute visibilité, la règle « compte actif » s'appliquant
--    partout) ; effacement définitif : politique de conservation O-014, OUVERTE. Chaque demande est tracée et reste
--    tracée après effacement (compte détaché, rôle conservé).
ALTER TABLE users
  DROP CONSTRAINT users_status_check,
  ADD CONSTRAINT users_status_check CHECK (
    status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DELETION_PENDING')
  ),
  ADD COLUMN deletion_requested_at timestamptz,
  ADD CONSTRAINT users_deletion_check CHECK ((status = 'DELETION_PENDING') = (deletion_requested_at IS NOT NULL));

CREATE TABLE data_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid,
  user_role text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_at timestamptz,
  handled_by_user_id uuid,
  note text,
  CONSTRAINT data_requests_pkey PRIMARY KEY (id),
  CONSTRAINT data_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT data_requests_handled_by_fkey FOREIGN KEY (handled_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT data_requests_role_check CHECK (user_role IN ('CANDIDATE', 'RECRUITER')),
  -- EXPORT : copie des données remise immédiatement (COMPLETED) ; DELETION : PENDING jusqu'au traitement.
  CONSTRAINT data_requests_kind_check CHECK (kind IN ('EXPORT', 'DELETION')),
  CONSTRAINT data_requests_status_check CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT data_requests_export_check CHECK (kind <> 'EXPORT' OR status = 'COMPLETED'),
  CONSTRAINT data_requests_handled_check CHECK ((status = 'PENDING') = (handled_at IS NULL)),
  CONSTRAINT data_requests_note_check CHECK (
    note IS NULL OR (note ~ '[^[:space:]]' AND char_length(note) <= 1000)
  )
);
-- Une seule demande de suppression en cours par compte.
CREATE UNIQUE INDEX data_requests_pending_deletion_key ON data_requests (user_id)
  WHERE kind = 'DELETION' AND status = 'PENDING';
CREATE INDEX data_requests_status_created_idx ON data_requests (kind, status, created_at);
CREATE INDEX data_requests_user_idx ON data_requests (user_id, created_at DESC);
CREATE INDEX data_requests_handled_by_idx ON data_requests (handled_by_user_id);

-- 4. Fil de découverte (§7.2 « ignorer », « éviter de reproposer excessivement les mêmes profils ») : profils
--    ignorés par le recruteur (retirés de son fil, rétablissables) ; vues des CV vidéo par recruteur (anti-répétition,
--    valeurs provisoires O-051).
CREATE TABLE recruiter_candidate_dismissals (
  recruiter_user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  candidate_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recruiter_candidate_dismissals_pkey PRIMARY KEY (recruiter_user_id, candidate_user_id),
  CONSTRAINT recruiter_candidate_dismissals_company_fkey FOREIGN KEY (company_id)
    REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT recruiter_candidate_dismissals_recruiter_fkey FOREIGN KEY (recruiter_user_id)
    REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT recruiter_candidate_dismissals_candidate_fkey FOREIGN KEY (candidate_user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE
);
CREATE INDEX recruiter_candidate_dismissals_candidate_idx ON recruiter_candidate_dismissals (candidate_user_id);
CREATE INDEX recruiter_candidate_dismissals_company_idx ON recruiter_candidate_dismissals (company_id);

CREATE TABLE recruiter_video_views (
  recruiter_user_id uuid NOT NULL,
  video_cv_id uuid NOT NULL,
  views integer NOT NULL DEFAULT 1,
  first_viewed_at timestamptz NOT NULL DEFAULT now(),
  last_viewed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recruiter_video_views_pkey PRIMARY KEY (recruiter_user_id, video_cv_id),
  CONSTRAINT recruiter_video_views_recruiter_fkey FOREIGN KEY (recruiter_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT recruiter_video_views_video_fkey FOREIGN KEY (video_cv_id) REFERENCES video_cvs (id) ON DELETE CASCADE,
  CONSTRAINT recruiter_video_views_count_check CHECK (views >= 1),
  CONSTRAINT recruiter_video_views_dates_check CHECK (last_viewed_at >= first_viewed_at)
);
CREATE INDEX recruiter_video_views_video_idx ON recruiter_video_views (video_cv_id);

-- 5. Gestion des offres par l'administration (§10 « Entreprises : … gestion des offres ») : retrait motivé d'une offre
--    (clôturée, jamais republiable), décision journalisée, entreprise notifiée.
ALTER TABLE job_offers
  ADD COLUMN removed_at timestamptz,
  ADD COLUMN removal_reason text,
  ADD COLUMN removed_by_user_id uuid,
  ADD CONSTRAINT job_offers_removed_by_fkey FOREIGN KEY (removed_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT job_offers_removed_check CHECK (
    (removed_at IS NULL) = (removal_reason IS NULL)
    AND (removed_at IS NULL OR status IN ('CLOSED', 'ARCHIVED'))
    AND (removal_reason IS NULL OR (removal_reason ~ '[^[:space:]]' AND char_length(removal_reason) <= 1000))
  );
CREATE INDEX job_offers_removed_by_idx ON job_offers (removed_by_user_id);

-- 6. Paramètres de l'administration (§10 « Paramètres : durée vidéo, limites, pondérations du matching et versions
--    minimales ») : versions minimales des applications (NULL : aucune exigence) ; tout changement de paramètre, de
--    référentiel ou de contenu est consigné dans un journal en ajout seulement (§11 « journalisation des actions
--    sensibles »).
CREATE TABLE app_settings (
  id boolean NOT NULL DEFAULT true,
  min_version_ios text,
  min_version_android text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_settings_pkey PRIMARY KEY (id),
  CONSTRAINT app_settings_single_row_check CHECK (id),
  CONSTRAINT app_settings_versions_check CHECK (
    (min_version_ios IS NULL OR min_version_ios ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$')
    AND (min_version_android IS NULL OR min_version_android ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$')
  )
);
INSERT INTO app_settings (id) VALUES (true);

CREATE TABLE admin_audit_log (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  object_type text NOT NULL,
  object_id uuid,
  action text NOT NULL,
  changes jsonb NOT NULL,
  admin_user_id uuid,
  admin_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_audit_log_pkey PRIMARY KEY (id),
  CONSTRAINT admin_audit_log_admin_fkey FOREIGN KEY (admin_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT admin_audit_log_object_type_check CHECK (
    object_type IN ('SETTINGS', 'REFERENTIAL', 'CONTENT_PAGE', 'BANNER', 'ANNOUNCEMENT')
  ),
  CONSTRAINT admin_audit_log_action_check CHECK (action IN ('CREATE', 'UPDATE', 'SEND')),
  CONSTRAINT admin_audit_log_role_check CHECK (admin_role IN ('ADMIN', 'MODERATOR')),
  CONSTRAINT admin_audit_log_changes_check CHECK (jsonb_typeof(changes) = 'object')
);
CREATE INDEX admin_audit_log_object_idx ON admin_audit_log (object_type, object_id, created_at DESC);
CREATE INDEX admin_audit_log_admin_idx ON admin_audit_log (admin_user_id);
CREATE FUNCTION admin_audit_log_append_only() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_log : journal en ajout seulement' USING ERRCODE = 'check_violation';
END;
$$;
CREATE TRIGGER admin_audit_log_append_only BEFORE UPDATE OR DELETE ON admin_audit_log
  FOR EACH ROW EXECUTE FUNCTION admin_audit_log_append_only();

-- 7. Contenus (§10 « FAQ, règles, aide, textes légaux, bannières et notifications »). Les textes sont saisis par
--    Choof CV : aucune valeur n'est fournie ici. Une page publiée est lisible sans session (textes légaux avant
--    l'inscription) ; une bannière s'affiche pendant sa période, au public visé.
CREATE TABLE content_pages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  language text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT content_pages_pkey PRIMARY KEY (id),
  CONSTRAINT content_pages_key UNIQUE (kind, language),
  CONSTRAINT content_pages_kind_check CHECK (
    kind IN ('FAQ', 'RULES', 'HELP', 'TERMS', 'PRIVACY', 'DATA_PROCESSING')
  ),
  CONSTRAINT content_pages_language_check CHECK (language IN ('fr', 'ar')),
  CONSTRAINT content_pages_title_check CHECK (title ~ '[^[:space:]]' AND char_length(title) <= 160),
  CONSTRAINT content_pages_body_check CHECK (body ~ '[^[:space:]]' AND char_length(body) <= 100000),
  CONSTRAINT content_pages_version_check CHECK (version >= 1),
  CONSTRAINT content_pages_published_check CHECK (NOT published OR published_at IS NOT NULL),
  CONSTRAINT content_pages_timestamps_check CHECK (updated_at >= created_at)
);
CREATE TRIGGER content_pages_touch BEFORE UPDATE ON content_pages
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

CREATE TABLE banners (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  audience text NOT NULL,
  language text NOT NULL,
  title text NOT NULL,
  body text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT banners_pkey PRIMARY KEY (id),
  CONSTRAINT banners_audience_check CHECK (audience IN ('ALL', 'CANDIDATE', 'RECRUITER')),
  CONSTRAINT banners_language_check CHECK (language IN ('fr', 'ar')),
  CONSTRAINT banners_title_check CHECK (title ~ '[^[:space:]]' AND char_length(title) <= 120),
  CONSTRAINT banners_body_check CHECK (body IS NULL OR (body ~ '[^[:space:]]' AND char_length(body) <= 500)),
  CONSTRAINT banners_period_check CHECK (ends_at > starts_at),
  CONSTRAINT banners_timestamps_check CHECK (updated_at >= created_at)
);
CREATE INDEX banners_active_idx ON banners (starts_at, ends_at) WHERE is_active;
CREATE TRIGGER banners_touch BEFORE UPDATE ON banners
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- 8. Notifications (§9.2, §10) : communication de l'administration (ANNOUNCEMENT, titre et texte dans `data`) ;
--    retrait d'une offre (JOB_OFFER_REMOVED) ; décision sur une compétence proposée (SKILL_PROPOSAL).
ALTER TABLE notifications
  ADD COLUMN job_offer_id uuid,
  ADD CONSTRAINT notifications_job_offer_id_fkey FOREIGN KEY (job_offer_id) REFERENCES job_offers (id) ON DELETE CASCADE,
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE', 'COMPANY_VERIFICATION', 'VIDEO_CV_MODERATION',
    'REPORT_HANDLED', 'SPEED_MEETING', 'ANNOUNCEMENT', 'JOB_OFFER_REMOVED', 'SKILL_PROPOSAL')),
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
  );
CREATE INDEX notifications_job_offer_id_idx ON notifications (job_offer_id);

-- 9. Contrôle des notifications par l'utilisateur (§5 « l'utilisateur garde le contrôle sur … ses notifications ») :
--    push par catégorie, activé par défaut (les notifications restent visibles dans l'application).
ALTER TABLE users
  ADD COLUMN push_messages boolean NOT NULL DEFAULT true,
  ADD COLUMN push_invitations boolean NOT NULL DEFAULT true,
  ADD COLUMN push_speed_meetings boolean NOT NULL DEFAULT true;

-- 10. Retrait du consentement aux alertes urgentes (Lot 9, SM-7 ; §11 « consentement explicite ») : date du dernier
--     retrait conservée (les alertes en attente d'envoi push sont annulées par l'API).
ALTER TABLE candidate_profiles ADD COLUMN urgent_alerts_withdrawn_at timestamptz;

-- Journal de modération : demande sur les données, retrait d'une offre, décision sur une compétence proposée.
ALTER TABLE moderation_decisions
  DROP CONSTRAINT moderation_decisions_object_type_check,
  ADD CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV', 'SPEED_MEETING', 'DATA_REQUEST', 'JOB_OFFER',
      'SKILL_PROPOSAL')
  );

-- Down Migration

ALTER TABLE moderation_decisions DISABLE TRIGGER moderation_decisions_append_only;
DELETE FROM moderation_decisions WHERE object_type IN ('DATA_REQUEST', 'JOB_OFFER', 'SKILL_PROPOSAL');
ALTER TABLE moderation_decisions ENABLE TRIGGER moderation_decisions_append_only;
ALTER TABLE moderation_decisions
  DROP CONSTRAINT moderation_decisions_object_type_check,
  ADD CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV', 'SPEED_MEETING')
  );
ALTER TABLE candidate_profiles DROP COLUMN urgent_alerts_withdrawn_at;
ALTER TABLE users
  DROP COLUMN push_speed_meetings,
  DROP COLUMN push_invitations,
  DROP COLUMN push_messages;
DROP INDEX notifications_job_offer_id_idx;
DELETE FROM notifications WHERE type IN ('ANNOUNCEMENT', 'JOB_OFFER_REMOVED', 'SKILL_PROPOSAL');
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
  ),
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE', 'COMPANY_VERIFICATION', 'VIDEO_CV_MODERATION',
    'REPORT_HANDLED', 'SPEED_MEETING')),
  DROP CONSTRAINT notifications_job_offer_id_fkey,
  DROP COLUMN job_offer_id;
DROP TABLE banners;
DROP TABLE content_pages;
DROP TABLE admin_audit_log;
DROP FUNCTION admin_audit_log_append_only();
DROP TABLE app_settings;
DROP INDEX job_offers_removed_by_idx;
ALTER TABLE job_offers
  DROP CONSTRAINT job_offers_removed_check,
  DROP CONSTRAINT job_offers_removed_by_fkey,
  DROP COLUMN removed_by_user_id,
  DROP COLUMN removal_reason,
  DROP COLUMN removed_at;
DROP TABLE recruiter_video_views;
DROP TABLE recruiter_candidate_dismissals;
DROP TABLE data_requests;
-- Comptes en attente de suppression : suspendus (motif conservé), jamais réactivés silencieusement.
UPDATE users SET status = 'SUSPENDED', suspended_at = deletion_requested_at,
    suspension_reason = 'Demande de suppression du compte (retour arrière du Lot 10).'
  WHERE status = 'DELETION_PENDING';
ALTER TABLE users
  DROP CONSTRAINT users_deletion_check,
  DROP COLUMN deletion_requested_at,
  DROP CONSTRAINT users_status_check,
  ADD CONSTRAINT users_status_check CHECK (status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED')),
  DROP CONSTRAINT users_preferred_language_check,
  DROP COLUMN preferred_language;
DELETE FROM verification_codes WHERE purpose = 'PASSWORD_RESET';
ALTER TABLE verification_codes
  DROP CONSTRAINT verification_codes_purpose_check,
  ADD CONSTRAINT verification_codes_purpose_check CHECK (purpose IN ('REGISTRATION'));
