-- Up Migration
-- Lot 9 — Speed Meetings et recrutement urgent (CDC §9.4, §15 « Speed Meeting »). Choix d'Omar du 05/10/2026 :
--   - session à distance : lien de visio fourni par l'entreprise (révélé au candidat appelé) ET interface
--     `LiveProvider` prête pour une visio intégrée (fournisseur : D-013 / O-004, ouverts) ;
--   - notification urgente : consentement du candidat (activé par lui, désactivé par défaut) ;
--   - liste d'attente : promotion automatique à la libération d'une place ;
--   - entreprise non vérifiée : publication et invitations individuelles permises, alerte ciblée réservée aux
--     entreprises vérifiées ; entreprise refusée ou restreinte : actions sortantes bloquées (Lot 3.K).
-- Horaires saisis à l'heure du Maroc (Africa/Casablanca), conservés en instants UTC.

-- Événement (§9.4 « Création ») : poste, entreprise, ville, mode, date, horaires, durée des entretiens, places,
-- critères ; accès public, sur inscription (critères vérifiés) ou réservé aux invités.
CREATE TABLE speed_meetings (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  created_by_user_id uuid,
  title text NOT NULL,
  description text,
  job_offer_id uuid,
  city_id uuid NOT NULL,
  mode text NOT NULL,
  address text,
  visio_url text,
  access text NOT NULL,
  urgent boolean NOT NULL DEFAULT false,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  interview_minutes smallint NOT NULL,
  places smallint NOT NULL,
  -- Critères structurés (§9.4, §8) : métier ou famille, région (ville ou mobilité), expérience minimale,
  -- disponibilité à la date de l'événement ; compétences exigées : `speed_meeting_skills`.
  occupation_id uuid,
  region_id uuid,
  min_experience_years smallint,
  available_by_event boolean NOT NULL DEFAULT false,
  -- Portée de l'alerte (§9.4 « réglage de portée ») : nombre maximal de candidats notifiés ; NULL : tous.
  alert_reach smallint,
  status text NOT NULL DEFAULT 'DRAFT',
  published_at timestamptz,
  opened_at timestamptz,
  closed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  alerted_at timestamptz,
  alerted_count integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT speed_meetings_pkey PRIMARY KEY (id),
  CONSTRAINT speed_meetings_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT speed_meetings_created_by_fkey FOREIGN KEY (created_by_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT speed_meetings_job_offer_id_fkey FOREIGN KEY (job_offer_id)
    REFERENCES job_offers (id) ON DELETE SET NULL,
  CONSTRAINT speed_meetings_city_id_fkey FOREIGN KEY (city_id) REFERENCES cities (id) ON DELETE RESTRICT,
  CONSTRAINT speed_meetings_occupation_id_fkey FOREIGN KEY (occupation_id)
    REFERENCES occupations (id) ON DELETE RESTRICT,
  CONSTRAINT speed_meetings_region_id_fkey FOREIGN KEY (region_id) REFERENCES regions (id) ON DELETE RESTRICT,
  CONSTRAINT speed_meetings_title_check CHECK (
    title ~ '[^[:space:]]' AND title !~ '[[:cntrl:]]' AND char_length(title) <= 120
  ),
  CONSTRAINT speed_meetings_description_check CHECK (
    description IS NULL OR (description ~ '[^[:space:]]' AND char_length(description) <= 3000)
  ),
  CONSTRAINT speed_meetings_address_check CHECK (
    address IS NULL OR (address ~ '[^[:space:]]' AND address !~ '[[:cntrl:]]' AND char_length(address) <= 200)
  ),
  CONSTRAINT speed_meetings_visio_url_check CHECK (
    visio_url IS NULL OR (visio_url ~ '^https://[^[:space:]]+$' AND char_length(visio_url) <= 500)
  ),
  CONSTRAINT speed_meetings_mode_check CHECK (mode IN ('IN_PERSON', 'REMOTE')),
  CONSTRAINT speed_meetings_mode_fields_check CHECK (mode = 'REMOTE' OR visio_url IS NULL),
  CONSTRAINT speed_meetings_access_check CHECK (access IN ('PUBLIC', 'REGISTRATION', 'INVITATION')),
  CONSTRAINT speed_meetings_times_check CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '12 hours'),
  CONSTRAINT speed_meetings_interview_minutes_check CHECK (interview_minutes BETWEEN 5 AND 60),
  -- Une place par créneau : jamais plus de places que de créneaux.
  CONSTRAINT speed_meetings_places_check CHECK (
    places >= 1 AND places * interview_minutes * interval '1 minute' <= ends_at - starts_at
  ),
  CONSTRAINT speed_meetings_min_experience_check CHECK (min_experience_years BETWEEN 0 AND 50),
  CONSTRAINT speed_meetings_alert_reach_check CHECK (alert_reach BETWEEN 1 AND 5000),
  CONSTRAINT speed_meetings_status_check CHECK (
    status IN ('DRAFT', 'PUBLISHED', 'LIVE', 'ENDED', 'CANCELLED')
  ),
  CONSTRAINT speed_meetings_published_check CHECK ((status = 'DRAFT') = (published_at IS NULL)),
  CONSTRAINT speed_meetings_live_check CHECK (status NOT IN ('LIVE', 'ENDED') OR opened_at IS NOT NULL),
  CONSTRAINT speed_meetings_ended_check CHECK ((status = 'ENDED') = (closed_at IS NOT NULL)),
  CONSTRAINT speed_meetings_cancelled_check CHECK (
    (status = 'CANCELLED') = (cancelled_at IS NOT NULL) AND (cancel_reason IS NULL OR status = 'CANCELLED')
  ),
  CONSTRAINT speed_meetings_cancel_reason_check CHECK (
    cancel_reason IS NULL OR (cancel_reason ~ '[^[:space:]]' AND char_length(cancel_reason) <= 1000)
  ),
  CONSTRAINT speed_meetings_alert_check CHECK ((alerted_at IS NULL) = (alerted_count IS NULL)),
  CONSTRAINT speed_meetings_timestamps_check CHECK (updated_at >= created_at)
);
CREATE INDEX speed_meetings_company_idx ON speed_meetings (company_id, starts_at DESC, id DESC);
CREATE INDEX speed_meetings_feed_idx ON speed_meetings (starts_at, id) WHERE status IN ('PUBLISHED', 'LIVE');
CREATE INDEX speed_meetings_created_by_idx ON speed_meetings (created_by_user_id);
CREATE INDEX speed_meetings_job_offer_id_idx ON speed_meetings (job_offer_id);
CREATE INDEX speed_meetings_city_id_idx ON speed_meetings (city_id);
CREATE INDEX speed_meetings_occupation_id_idx ON speed_meetings (occupation_id);
CREATE INDEX speed_meetings_region_id_idx ON speed_meetings (region_id);
CREATE TRIGGER speed_meetings_touch BEFORE UPDATE ON speed_meetings
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

CREATE TABLE speed_meeting_skills (
  speed_meeting_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  CONSTRAINT speed_meeting_skills_pkey PRIMARY KEY (speed_meeting_id, skill_id),
  CONSTRAINT speed_meeting_skills_meeting_fkey FOREIGN KEY (speed_meeting_id)
    REFERENCES speed_meetings (id) ON DELETE CASCADE,
  CONSTRAINT speed_meeting_skills_skill_fkey FOREIGN KEY (skill_id) REFERENCES skills (id) ON DELETE RESTRICT
);
CREATE INDEX speed_meeting_skills_skill_id_idx ON speed_meeting_skills (skill_id);

-- Inscription d'un candidat (§9.4 « Invitation », « Inscription », « Déroulement », « Décision ») :
--   statut : INVITED (invité, sans réponse), CONFIRMED (place et créneau), WAITLISTED (liste d'attente),
--            DECLINED (invitation refusée), CANCELLED (désinscrit, ou événement annulé) ;
--   présence : NONE, CHECKED_IN (présent / en salle d'attente), IN_INTERVIEW, DONE, NO_SHOW ;
--   décision : SHORTLISTED (présélection), FURTHER_INTERVIEW (entretien complémentaire), HIRED (retenu),
--              REJECTED (refusé), TO_REVIEW (à revoir).
CREATE TABLE speed_meeting_registrations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  speed_meeting_id uuid NOT NULL,
  candidate_user_id uuid NOT NULL,
  status text NOT NULL,
  invited_at timestamptz,
  -- Ordre de passage : créneau (0 = premier) des inscriptions confirmées.
  slot_index smallint,
  waitlisted_at timestamptz,
  attendance text NOT NULL DEFAULT 'NONE',
  checked_in_at timestamptz,
  called_at timestamptz,
  finished_at timestamptz,
  decision text,
  decided_at timestamptz,
  reminder_event_sent_at timestamptz,
  reminder_slot_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT speed_meeting_registrations_pkey PRIMARY KEY (id),
  CONSTRAINT speed_meeting_registrations_meeting_fkey FOREIGN KEY (speed_meeting_id)
    REFERENCES speed_meetings (id) ON DELETE CASCADE,
  CONSTRAINT speed_meeting_registrations_candidate_fkey FOREIGN KEY (candidate_user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT speed_meeting_registrations_status_check CHECK (
    status IN ('INVITED', 'CONFIRMED', 'WAITLISTED', 'DECLINED', 'CANCELLED')
  ),
  -- Un créneau si et seulement si la place est confirmée ; liste d'attente datée.
  CONSTRAINT speed_meeting_registrations_slot_check CHECK (
    (status = 'CONFIRMED') = (slot_index IS NOT NULL) AND (slot_index IS NULL OR slot_index >= 0)
  ),
  CONSTRAINT speed_meeting_registrations_waitlist_check CHECK ((status = 'WAITLISTED') = (waitlisted_at IS NOT NULL)),
  CONSTRAINT speed_meeting_registrations_attendance_check CHECK (
    attendance IN ('NONE', 'CHECKED_IN', 'IN_INTERVIEW', 'DONE', 'NO_SHOW')
    AND (attendance = 'NONE' OR status = 'CONFIRMED')
  ),
  CONSTRAINT speed_meeting_registrations_decision_check CHECK (
    decision IS NULL OR (
      decision IN ('SHORTLISTED', 'FURTHER_INTERVIEW', 'HIRED', 'REJECTED', 'TO_REVIEW')
      AND attendance IN ('DONE', 'NO_SHOW')
    )
  ),
  CONSTRAINT speed_meeting_registrations_decided_check CHECK ((decision IS NULL) = (decided_at IS NULL)),
  CONSTRAINT speed_meeting_registrations_timestamps_check CHECK (updated_at >= created_at)
);
CREATE UNIQUE INDEX speed_meeting_registrations_candidate_key
  ON speed_meeting_registrations (speed_meeting_id, candidate_user_id);
-- Jamais deux candidats sur le même créneau (aucun surbooking, même en concurrence).
CREATE UNIQUE INDEX speed_meeting_registrations_slot_key
  ON speed_meeting_registrations (speed_meeting_id, slot_index) WHERE status = 'CONFIRMED';
-- Un seul entretien en cours par événement.
CREATE UNIQUE INDEX speed_meeting_registrations_interview_key
  ON speed_meeting_registrations (speed_meeting_id) WHERE attendance = 'IN_INTERVIEW';
CREATE INDEX speed_meeting_registrations_candidate_idx ON speed_meeting_registrations (candidate_user_id);
CREATE INDEX speed_meeting_registrations_waitlist_idx
  ON speed_meeting_registrations (speed_meeting_id, waitlisted_at, id) WHERE status = 'WAITLISTED';
CREATE TRIGGER speed_meeting_registrations_touch BEFORE UPDATE ON speed_meeting_registrations
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Créneau confirmé dans la limite des places de l'événement (aucun surbooking).
CREATE FUNCTION speed_meeting_registrations_slot_guard() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  capacity smallint;
BEGIN
  IF NEW.slot_index IS NOT NULL THEN
    SELECT places INTO capacity FROM speed_meetings WHERE id = NEW.speed_meeting_id;
    IF NEW.slot_index >= capacity THEN
      RAISE EXCEPTION 'speed_meeting_registrations : créneau hors des places de l''événement'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.speed_meeting_id, NEW.candidate_user_id)
     IS DISTINCT FROM (OLD.speed_meeting_id, OLD.candidate_user_id) THEN
    RAISE EXCEPTION 'speed_meeting_registrations : événement et candidat immuables' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER speed_meeting_registrations_slot_guard BEFORE INSERT OR UPDATE ON speed_meeting_registrations
  FOR EACH ROW EXECUTE FUNCTION speed_meeting_registrations_slot_guard();

-- Places jamais réduites sous les inscriptions confirmées.
CREATE FUNCTION speed_meetings_places_guard() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM speed_meeting_registrations r
             WHERE r.speed_meeting_id = NEW.id AND r.status = 'CONFIRMED' AND r.slot_index >= NEW.places) THEN
    RAISE EXCEPTION 'speed_meetings : places inférieures aux créneaux attribués' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER speed_meetings_places_guard BEFORE UPDATE OF places ON speed_meetings
  FOR EACH ROW EXECUTE FUNCTION speed_meetings_places_guard();

-- Consentement aux alertes de recrutement urgent (§9.4 « avec réglage de portée et consentement ») : désactivé par
-- défaut, activé par le candidat seulement.
ALTER TABLE candidate_profiles
  ADD COLUMN urgent_alerts_consent boolean NOT NULL DEFAULT false,
  ADD COLUMN urgent_alerts_consented_at timestamptz,
  ADD CONSTRAINT candidate_profiles_urgent_alerts_check CHECK (
    urgent_alerts_consent = (urgent_alerts_consented_at IS NOT NULL)
  );

-- Notifications du Speed Meeting (`data.kind`) : ALERT (alerte urgente ciblée), INVITATION, PROMOTED (place libérée
-- depuis la liste d'attente), CANCELLED (événement annulé), REMINDER_EVENT (avant l'ouverture), REMINDER_SLOT
-- (avant le créneau), CALLED (c'est votre tour), DECISION.
ALTER TABLE notifications
  ADD COLUMN speed_meeting_id uuid,
  ADD CONSTRAINT notifications_speed_meeting_id_fkey FOREIGN KEY (speed_meeting_id)
    REFERENCES speed_meetings (id) ON DELETE CASCADE,
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE', 'COMPANY_VERIFICATION', 'VIDEO_CV_MODERATION',
    'REPORT_HANDLED', 'SPEED_MEETING')),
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
  );
CREATE INDEX notifications_speed_meeting_id_idx ON notifications (speed_meeting_id);
-- Une seule alerte urgente par candidat et par événement.
CREATE UNIQUE INDEX notifications_speed_meeting_alert_key ON notifications (user_id, speed_meeting_id)
  WHERE type = 'SPEED_MEETING' AND data ->> 'kind' = 'ALERT';

-- Signalement d'un événement par un candidat (§9.1, §10).
ALTER TABLE reports
  DROP CONSTRAINT reports_target_type_check,
  ADD CONSTRAINT reports_target_type_check CHECK (
    target_type IN ('CONVERSATION', 'MESSAGE', 'VIDEO_CV', 'SPEED_MEETING')
  );

-- Down Migration

DELETE FROM reports WHERE target_type = 'SPEED_MEETING';
ALTER TABLE reports
  DROP CONSTRAINT reports_target_type_check,
  ADD CONSTRAINT reports_target_type_check CHECK (target_type IN ('CONVERSATION', 'MESSAGE', 'VIDEO_CV'));
DROP INDEX notifications_speed_meeting_alert_key;
DROP INDEX notifications_speed_meeting_id_idx;
DELETE FROM notifications WHERE type = 'SPEED_MEETING';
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
  ),
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE', 'COMPANY_VERIFICATION', 'VIDEO_CV_MODERATION',
    'REPORT_HANDLED')),
  DROP CONSTRAINT notifications_speed_meeting_id_fkey,
  DROP COLUMN speed_meeting_id;
ALTER TABLE candidate_profiles
  DROP CONSTRAINT candidate_profiles_urgent_alerts_check,
  DROP COLUMN urgent_alerts_consented_at,
  DROP COLUMN urgent_alerts_consent;
DROP TRIGGER speed_meetings_places_guard ON speed_meetings;
DROP FUNCTION speed_meetings_places_guard();
DROP TABLE speed_meeting_registrations;
DROP FUNCTION speed_meeting_registrations_slot_guard();
DROP TABLE speed_meeting_skills;
DROP TABLE speed_meetings;
