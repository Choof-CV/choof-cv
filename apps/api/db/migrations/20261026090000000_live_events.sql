-- Up Migration
-- Directs (CDC §1, §5 « lives », §9.3 « pitchs candidats et événements emploi organisés par les entreprises »,
-- D-064 LiveKit) : une personne présente, un public regarde et pose des questions par écrit.
--   • événement emploi : présenté par une entreprise VÉRIFIÉE, regardé par les candidats ;
--   • pitch candidat : présenté par un candidat, regardé par les seules entreprises vérifiées (choix d'Omar du
--     13/10/2026, protection des candidats).
-- Aucun enregistrement vidéo (choix d'Omar du 13/10/2026) : la vidéo passe par LiveKit et n'est jamais stockée.
-- Le chat est conservé pour le traitement des signalements (§9.1) : un message masqué par le présentateur reste en
-- base. Durée de conservation : O-014, ouverte.
CREATE TABLE live_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  host_kind text NOT NULL,
  company_id uuid,
  candidate_user_id uuid,
  host_user_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'SCHEDULED',
  started_at timestamptz,
  ended_at timestamptz,
  removal_reason text,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_events_pkey PRIMARY KEY (id),
  CONSTRAINT live_events_company_fkey FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT live_events_candidate_fkey FOREIGN KEY (candidate_user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT live_events_host_fkey FOREIGN KEY (host_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT live_events_host_kind_check CHECK (
    (host_kind = 'COMPANY' AND company_id IS NOT NULL AND candidate_user_id IS NULL)
    OR (host_kind = 'CANDIDATE' AND candidate_user_id IS NOT NULL AND company_id IS NULL
      AND candidate_user_id = host_user_id)
  ),
  CONSTRAINT live_events_title_check CHECK (
    char_length(btrim(title)) BETWEEN 3 AND 120 AND title !~ '[[:cntrl:]]'
  ),
  CONSTRAINT live_events_description_check CHECK (description IS NULL OR char_length(description) <= 2000),
  CONSTRAINT live_events_status_check CHECK (status IN ('SCHEDULED', 'LIVE', 'ENDED', 'CANCELLED', 'REMOVED')),
  CONSTRAINT live_events_started_check CHECK (status NOT IN ('LIVE', 'ENDED') OR started_at IS NOT NULL),
  CONSTRAINT live_events_removed_check CHECK (
    (status = 'REMOVED') = (removed_at IS NOT NULL AND removal_reason IS NOT NULL)
  )
);
CREATE INDEX live_events_audience_idx ON live_events (host_kind, status, scheduled_at);
CREATE INDEX live_events_company_idx ON live_events (company_id, created_at DESC) WHERE company_id IS NOT NULL;
CREATE INDEX live_events_candidate_idx ON live_events (candidate_user_id, created_at DESC)
  WHERE candidate_user_id IS NOT NULL;
-- Un seul direct en cours par présentateur.
CREATE UNIQUE INDEX live_events_one_live_per_host_idx ON live_events (host_user_id) WHERE status = 'LIVE';

CREATE TRIGGER live_events_touch BEFORE UPDATE ON live_events
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Questions du public, écrites pendant le direct.
CREATE TABLE live_event_messages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  author_user_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  hidden_at timestamptz,
  CONSTRAINT live_event_messages_pkey PRIMARY KEY (id),
  CONSTRAINT live_event_messages_event_fkey FOREIGN KEY (event_id) REFERENCES live_events (id) ON DELETE CASCADE,
  CONSTRAINT live_event_messages_author_fkey FOREIGN KEY (author_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT live_event_messages_body_check CHECK (
    char_length(btrim(body)) BETWEEN 1 AND 500 AND body !~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]'
  )
);
CREATE INDEX live_event_messages_event_idx ON live_event_messages (event_id, created_at, id);
CREATE INDEX live_event_messages_author_idx ON live_event_messages (author_user_id, created_at DESC);

-- Participants exclus par le présentateur : plus de vidéo ni de chat pour ce direct.
CREATE TABLE live_event_bans (
  event_id uuid NOT NULL,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_event_bans_pkey PRIMARY KEY (event_id, user_id),
  CONSTRAINT live_event_bans_event_fkey FOREIGN KEY (event_id) REFERENCES live_events (id) ON DELETE CASCADE,
  CONSTRAINT live_event_bans_user_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

-- Signalement d'un direct (preuve figée : titre, présentateur, derniers messages du chat).
ALTER TABLE reports
  DROP CONSTRAINT reports_target_type_check,
  ADD CONSTRAINT reports_target_type_check CHECK (
    target_type IN ('CONVERSATION', 'MESSAGE', 'VIDEO_CV', 'SPEED_MEETING', 'JOB_OFFER', 'COMPANY', 'CAMPAIGN',
      'LIVE_EVENT')
  );

-- Retrait d'un direct par la modération, journalisé.
ALTER TABLE moderation_decisions
  DROP CONSTRAINT moderation_decisions_object_type_check,
  ADD CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV', 'SPEED_MEETING', 'LIVE_EVENT')
  );

-- Down Migration

ALTER TABLE moderation_decisions DISABLE TRIGGER moderation_decisions_append_only;
DELETE FROM moderation_decisions WHERE object_type = 'LIVE_EVENT';
ALTER TABLE moderation_decisions ENABLE TRIGGER moderation_decisions_append_only;
ALTER TABLE moderation_decisions
  DROP CONSTRAINT moderation_decisions_object_type_check,
  ADD CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV', 'SPEED_MEETING')
  );
DELETE FROM reports WHERE target_type = 'LIVE_EVENT';
ALTER TABLE reports
  DROP CONSTRAINT reports_target_type_check,
  ADD CONSTRAINT reports_target_type_check CHECK (
    target_type IN ('CONVERSATION', 'MESSAGE', 'VIDEO_CV', 'SPEED_MEETING', 'JOB_OFFER', 'COMPANY', 'CAMPAIGN')
  );
DROP TABLE live_event_bans;
DROP TABLE live_event_messages;
DROP TABLE live_events;
