-- Lot 3.J — Messagerie, blocage, signalement et notifications (CDC §9.1, §9.2, §10 « signalement », §13
-- Conversation, Signalement). Choix d'Omar du 04/10/2026 :
--   - ouverture d'une conversation : l'entreprise, sur une candidature reçue ou une invitation qu'elle a envoyée ;
--     le candidat, sur sa propre candidature (contrôle par l'API) ;
--   - pièces jointes : une par message, PDF, JPEG, PNG ou WebP, 5 Mio au plus (stockage privé existant) ;
--   - notifications push : appareils enregistrés et file d'envoi ; envoi réel après validation de D-015 ;
--   - temps réel : actualisation périodique par l'application (WebSocket, D-005 : lot ultérieur).
-- Une conversation relie un candidat, une entreprise et une offre (fil unique). Les notifications et les messages
-- système sont créés par la base (déclencheurs), dans la transaction de l'événement : aucun événement oublié.
-- Aucune donnée insérée, sauf les valeurs PROVISOIRES des limites anti-spam (décision ouverte O-047).

-- Up Migration

CREATE TABLE conversations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  candidate_user_id uuid NOT NULL,
  job_offer_id uuid NOT NULL,
  -- Relation qui autorise l'échange : candidature, ou invitation envoyée par l'entreprise (au moins l'une).
  application_id uuid,
  invitation_id uuid,
  opened_by text NOT NULL,
  -- Auteur de l'ouverture (audit ; limite quotidienne).
  opened_by_user_id uuid,
  -- Dernière activité (ouverture, puis chaque message) : ordre des listes.
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversations_pkey PRIMARY KEY (id),
  CONSTRAINT conversations_thread_key UNIQUE (company_id, candidate_user_id, job_offer_id),
  CONSTRAINT conversations_company_id_fkey FOREIGN KEY (company_id)
    REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT conversations_job_offer_fkey FOREIGN KEY (job_offer_id, company_id)
    REFERENCES job_offers (id, company_id) ON DELETE CASCADE,
  CONSTRAINT conversations_candidate_fkey FOREIGN KEY (candidate_user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT conversations_application_fkey FOREIGN KEY (application_id, candidate_user_id, job_offer_id)
    REFERENCES applications (id, user_id, job_offer_id) ON DELETE CASCADE,
  CONSTRAINT conversations_invitation_fkey FOREIGN KEY (invitation_id, candidate_user_id, job_offer_id)
    REFERENCES invitations (id, candidate_user_id, job_offer_id) ON DELETE CASCADE,
  CONSTRAINT conversations_opened_by_user_id_fkey FOREIGN KEY (opened_by_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT conversations_opened_by_check CHECK (opened_by IN ('CANDIDATE', 'COMPANY')),
  CONSTRAINT conversations_origin_check CHECK (application_id IS NOT NULL OR invitation_id IS NOT NULL),
  -- Le candidat n'ouvre une conversation que sur sa propre candidature.
  CONSTRAINT conversations_candidate_origin_check CHECK (opened_by <> 'CANDIDATE' OR application_id IS NOT NULL),
  CONSTRAINT conversations_timestamps_check CHECK (last_activity_at >= created_at)
);
CREATE INDEX conversations_company_activity_idx ON conversations (company_id, last_activity_at DESC, id DESC);
CREATE INDEX conversations_candidate_activity_idx
  ON conversations (candidate_user_id, last_activity_at DESC, id DESC);
CREATE INDEX conversations_application_id_idx ON conversations (application_id);
CREATE INDEX conversations_invitation_id_idx ON conversations (invitation_id);
CREATE INDEX conversations_job_offer_id_idx ON conversations (job_offer_id);
CREATE INDEX conversations_opened_by_user_created_idx ON conversations (opened_by_user_id, created_at);

-- Parties et relation immuables ; la candidature peut seulement être rattachée (invitation suivie d'une candidature).
CREATE FUNCTION conversations_guard() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.company_id, NEW.candidate_user_id, NEW.job_offer_id, NEW.opened_by, NEW.created_at)
     IS DISTINCT FROM (OLD.company_id, OLD.candidate_user_id, OLD.job_offer_id, OLD.opened_by, OLD.created_at)
     OR (OLD.application_id IS NOT NULL AND NEW.application_id IS DISTINCT FROM OLD.application_id)
     OR (OLD.invitation_id IS NOT NULL AND NEW.invitation_id IS DISTINCT FROM OLD.invitation_id) THEN
    RAISE EXCEPTION 'conversations : parties et relation immuables' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER conversations_guard BEFORE UPDATE ON conversations
  FOR EACH ROW EXECUTE FUNCTION conversations_guard();

-- État propre à chaque compte (§9.1 « archivage ») : dernier message lu, archivage. Ligne créée à la première
-- lecture ou action du compte.
CREATE TABLE conversation_participants (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  last_read_at timestamptz,
  archived_at timestamptz,
  CONSTRAINT conversation_participants_pkey PRIMARY KEY (conversation_id, user_id),
  CONSTRAINT conversation_participants_conversation_id_fkey FOREIGN KEY (conversation_id)
    REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT conversation_participants_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX conversation_participants_user_id_idx ON conversation_participants (user_id);

-- Messages (§9.1 « texte, pièces jointes limitées et messages système »). Jamais modifiés ni supprimés par les
-- utilisateurs (§9.1 « aucune suppression silencieuse des preuves »). Système : `sender_side` NULL.
CREATE TABLE messages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL,
  kind text NOT NULL,
  sender_side text,
  sender_user_id uuid,
  body text,
  system_event text,
  system_data jsonb,
  attachment_key text,
  attachment_mime text,
  attachment_size_bytes integer,
  attachment_filename text,
  attachment_sha256 text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT messages_pkey PRIMARY KEY (id),
  CONSTRAINT messages_attachment_key_key UNIQUE (attachment_key),
  CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id)
    REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT messages_sender_user_id_fkey FOREIGN KEY (sender_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT messages_kind_check CHECK (kind IN ('TEXT', 'ATTACHMENT', 'SYSTEM')),
  CONSTRAINT messages_sender_side_check CHECK (
    (kind = 'SYSTEM') = (sender_side IS NULL) AND (sender_side IS NULL OR sender_side IN ('CANDIDATE', 'COMPANY'))
  ),
  CONSTRAINT messages_body_check CHECK (
    body IS NULL OR (body ~ '[^[:space:]]' AND char_length(body) <= 2000)
  ),
  CONSTRAINT messages_text_check CHECK (kind <> 'TEXT' OR (body IS NOT NULL AND attachment_key IS NULL)),
  CONSTRAINT messages_system_check CHECK (
    (kind = 'SYSTEM') = (system_event IS NOT NULL)
    AND (system_event IS NULL OR system_event IN ('APPLICATION_STATUS', 'INVITATION_SENT', 'INVITATION_RESPONSE'))
    AND (kind <> 'SYSTEM' OR (body IS NULL AND attachment_key IS NULL AND sender_user_id IS NULL))
  ),
  -- Pièce jointe : PDF ou image vérifiés par l'API (mêmes règles que le Lot 3.D), 5 Mio au plus ; tout ou rien.
  CONSTRAINT messages_attachment_check CHECK (
    (kind = 'ATTACHMENT') = (attachment_key IS NOT NULL)
    AND (
      (attachment_key IS NULL AND attachment_mime IS NULL AND attachment_size_bytes IS NULL
        AND attachment_filename IS NULL AND attachment_sha256 IS NULL)
      OR (attachment_key ~ '^candidate-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND attachment_mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
        AND attachment_size_bytes BETWEEN 1 AND 5242880
        AND attachment_filename ~ '[^[:space:]]' AND attachment_filename !~ '[[:cntrl:]]'
        AND char_length(attachment_filename) <= 150
        AND attachment_sha256 ~ '^[0-9a-f]{64}$')
    )
  )
);
CREATE INDEX messages_conversation_created_idx ON messages (conversation_id, created_at DESC, id DESC);
CREATE INDEX messages_sender_created_idx ON messages (sender_user_id, created_at);

-- Messages immuables (seul l'auteur peut être effacé, par la suppression de son compte).
CREATE FUNCTION messages_guard() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.conversation_id, NEW.kind, NEW.sender_side, NEW.body, NEW.system_event, NEW.system_data, NEW.attachment_key,
      NEW.attachment_mime, NEW.attachment_size_bytes, NEW.attachment_filename, NEW.attachment_sha256, NEW.created_at)
     IS DISTINCT FROM
     (OLD.conversation_id, OLD.kind, OLD.sender_side, OLD.body, OLD.system_event, OLD.system_data, OLD.attachment_key,
      OLD.attachment_mime, OLD.attachment_size_bytes, OLD.attachment_filename, OLD.attachment_sha256, OLD.created_at)
     OR (NEW.sender_user_id IS NOT NULL AND NEW.sender_user_id IS DISTINCT FROM OLD.sender_user_id) THEN
    RAISE EXCEPTION 'messages : contenu immuable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER messages_guard BEFORE UPDATE ON messages
  FOR EACH ROW EXECUTE FUNCTION messages_guard();

-- Pièce jointe libérée (suppression en cascade) : même file de suppression que les Lots 3.D à 4.
CREATE FUNCTION messages_queue_released_attachment() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.attachment_key IS NOT NULL THEN
    INSERT INTO media_storage_deletions (storage_key, reason) VALUES (OLD.attachment_key, 'DELETED')
      ON CONFLICT (storage_key) DO UPDATE SET reason = EXCLUDED.reason;
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER messages_released_attachment AFTER DELETE ON messages
  FOR EACH ROW EXECUTE FUNCTION messages_queue_released_attachment();

-- Blocage (§9.1) entre un candidat et une entreprise, dans un sens ou dans l'autre. Effet (API) : plus de nouvelle
-- conversation ni de message, plus d'invitation ; le candidat n'apparaît plus dans le fil de cette entreprise.
CREATE TABLE blocks (
  candidate_user_id uuid NOT NULL,
  company_id uuid NOT NULL,
  blocked_by text NOT NULL,
  created_by_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT blocks_pkey PRIMARY KEY (candidate_user_id, company_id, blocked_by),
  CONSTRAINT blocks_candidate_fkey FOREIGN KEY (candidate_user_id)
    REFERENCES candidate_profiles (user_id) ON DELETE CASCADE,
  CONSTRAINT blocks_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  CONSTRAINT blocks_created_by_user_id_fkey FOREIGN KEY (created_by_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT blocks_blocked_by_check CHECK (blocked_by IN ('CANDIDATE', 'COMPANY'))
);
CREATE INDEX blocks_company_id_idx ON blocks (company_id);
CREATE INDEX blocks_created_by_user_id_idx ON blocks (created_by_user_id);

-- Signalements (§9.1, §10, §13 « auteur, objet, motif, preuve, statut, décision »). Preuve figée à la création
-- (`evidence`) : elle survit à la suppression de l'objet signalé (aucune clé étrangère vers l'objet). Traitement
-- (statuts, décision) : lot administration ; catégories PROVISOIRES (O-047).
CREATE TABLE reports (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  reporter_user_id uuid,
  reporter_role text NOT NULL,
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  category text NOT NULL,
  description text,
  evidence jsonb NOT NULL,
  status text NOT NULL DEFAULT 'OPEN',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reports_pkey PRIMARY KEY (id),
  CONSTRAINT reports_reporter_user_id_fkey FOREIGN KEY (reporter_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT reports_reporter_role_check CHECK (reporter_role IN ('CANDIDATE', 'RECRUITER')),
  CONSTRAINT reports_target_type_check CHECK (target_type IN ('CONVERSATION', 'MESSAGE', 'VIDEO_CV')),
  CONSTRAINT reports_category_check CHECK (
    category IN ('SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'FRAUD', 'OTHER')
  ),
  CONSTRAINT reports_description_check CHECK (
    description IS NULL OR (description ~ '[^[:space:]]' AND char_length(description) <= 1000)
  ),
  CONSTRAINT reports_other_check CHECK (category <> 'OTHER' OR description IS NOT NULL),
  CONSTRAINT reports_evidence_check CHECK (jsonb_typeof(evidence) = 'object'),
  CONSTRAINT reports_status_check CHECK (status IN ('OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED')),
  CONSTRAINT reports_timestamps_check CHECK (updated_at >= created_at)
);
-- Un seul signalement en cours par auteur et par objet.
CREATE UNIQUE INDEX reports_open_key ON reports (reporter_user_id, target_type, target_id)
  WHERE status IN ('OPEN', 'IN_REVIEW');
CREATE INDEX reports_status_created_idx ON reports (status, created_at);
CREATE INDEX reports_target_idx ON reports (target_type, target_id);
CREATE INDEX reports_reporter_created_idx ON reports (reporter_user_id, created_at);
CREATE TRIGGER reports_touch BEFORE UPDATE ON reports
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Preuve, auteur et objet immuables.
CREATE FUNCTION reports_guard() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.reporter_role, NEW.target_type, NEW.target_id, NEW.category, NEW.description, NEW.evidence, NEW.created_at)
     IS DISTINCT FROM
     (OLD.reporter_role, OLD.target_type, OLD.target_id, OLD.category, OLD.description, OLD.evidence, OLD.created_at)
     OR (NEW.reporter_user_id IS NOT NULL AND NEW.reporter_user_id IS DISTINCT FROM OLD.reporter_user_id) THEN
    RAISE EXCEPTION 'reports : signalement et preuve immuables' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER reports_guard BEFORE UPDATE ON reports
  FOR EACH ROW EXECUTE FUNCTION reports_guard();

-- Notifications dans l'application (§9.2) : une ligne par destinataire. Texte affiché par l'application à partir
-- du type et des objets liés (jamais de texte libre). Nouveaux messages : une seule notification non lue par
-- conversation (compteur `data.count`). `push_status` : file d'envoi push (PENDING), sans objet (NONE).
CREATE TABLE notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type text NOT NULL,
  conversation_id uuid,
  application_id uuid,
  invitation_id uuid,
  data jsonb NOT NULL DEFAULT '{}',
  read_at timestamptz,
  push_status text NOT NULL DEFAULT 'NONE',
  push_attempts integer NOT NULL DEFAULT 0,
  notified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_pkey PRIMARY KEY (id),
  CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT notifications_conversation_id_fkey FOREIGN KEY (conversation_id)
    REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT notifications_application_id_fkey FOREIGN KEY (application_id)
    REFERENCES applications (id) ON DELETE CASCADE,
  CONSTRAINT notifications_invitation_id_fkey FOREIGN KEY (invitation_id)
    REFERENCES invitations (id) ON DELETE CASCADE,
  CONSTRAINT notifications_type_check CHECK (type IN ('MESSAGE', 'APPLICATION_RECEIVED', 'APPLICATION_STATUS',
    'APPLICATION_WITHDRAWN', 'INVITATION', 'INVITATION_RESPONSE')),
  CONSTRAINT notifications_target_check CHECK (
    (type <> 'MESSAGE' OR conversation_id IS NOT NULL)
    AND (type NOT IN ('APPLICATION_RECEIVED', 'APPLICATION_STATUS', 'APPLICATION_WITHDRAWN')
      OR application_id IS NOT NULL)
    AND (type NOT IN ('INVITATION', 'INVITATION_RESPONSE') OR invitation_id IS NOT NULL)
  ),
  CONSTRAINT notifications_data_check CHECK (jsonb_typeof(data) = 'object'),
  CONSTRAINT notifications_push_status_check CHECK (push_status IN ('NONE', 'PENDING', 'SENT', 'FAILED')),
  CONSTRAINT notifications_push_attempts_check CHECK (push_attempts >= 0)
);
CREATE UNIQUE INDEX notifications_message_unread_key ON notifications (user_id, conversation_id)
  WHERE type = 'MESSAGE' AND read_at IS NULL;
CREATE INDEX notifications_user_notified_idx ON notifications (user_id, notified_at DESC, id DESC);
CREATE INDEX notifications_user_unread_idx ON notifications (user_id) WHERE read_at IS NULL;
CREATE INDEX notifications_push_pending_idx ON notifications (notified_at) WHERE push_status = 'PENDING';
CREATE INDEX notifications_conversation_id_idx ON notifications (conversation_id);
CREATE INDEX notifications_application_id_idx ON notifications (application_id);
CREATE INDEX notifications_invitation_id_idx ON notifications (invitation_id);

-- Appareils pour les notifications push (§9.2) : jeton natif de l'appareil (D-015, à valider), lié à la session qui
-- l'a enregistré. Seules les sessions actives reçoivent des push : déconnexion et changement de compte coupent
-- l'envoi sans autre action. Un jeton enregistré par un autre compte lui est réattribué.
CREATE TABLE push_devices (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  session_id uuid NOT NULL,
  platform text NOT NULL,
  token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT push_devices_pkey PRIMARY KEY (id),
  CONSTRAINT push_devices_token_key UNIQUE (token),
  CONSTRAINT push_devices_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT push_devices_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE,
  CONSTRAINT push_devices_platform_check CHECK (platform IN ('IOS', 'ANDROID')),
  CONSTRAINT push_devices_token_check CHECK (
    token ~ '^[A-Za-z0-9:_.-]+$' AND char_length(token) BETWEEN 16 AND 4096
  ),
  CONSTRAINT push_devices_timestamps_check CHECK (updated_at >= created_at)
);
CREATE INDEX push_devices_user_id_idx ON push_devices (user_id);
CREATE INDEX push_devices_session_id_idx ON push_devices (session_id);
CREATE TRIGGER push_devices_touch BEFORE UPDATE ON push_devices
  FOR EACH ROW EXECUTE FUNCTION referential_touch();

-- Limites anti-spam (§9.1 « protection contre le spam », §10 « limites »). Une seule ligne ; NULL : aucune limite.
-- Valeurs PROVISOIRES, non fixées par le CDC : décision ouverte O-047.
CREATE TABLE messaging_settings (
  id boolean NOT NULL DEFAULT true,
  -- Messages envoyés par un compte sur une minute glissante.
  max_messages_per_minute integer,
  -- Messages d'une partie tant que l'autre n'a jamais répondu dans la conversation.
  max_unanswered_messages integer,
  -- Conversations ouvertes par un compte sur 24 heures glissantes.
  max_new_conversations_per_day integer,
  -- Signalements envoyés par un compte sur 24 heures glissantes.
  max_reports_per_day integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT messaging_settings_pkey PRIMARY KEY (id),
  CONSTRAINT messaging_settings_single_row_check CHECK (id),
  CONSTRAINT messaging_settings_limits_check CHECK (
    max_messages_per_minute >= 1 AND max_unanswered_messages >= 1
    AND max_new_conversations_per_day >= 1 AND max_reports_per_day >= 1
  )
);
INSERT INTO messaging_settings (max_messages_per_minute, max_unanswered_messages, max_new_conversations_per_day,
  max_reports_per_day) VALUES (20, 5, 20, 20);

-- Destinataires côté entreprise : ses membres (un seul au MVP, plusieurs : évolution §7.1).
-- Message système dans la conversation du candidat, de l'entreprise et de l'offre, si elle existe.
CREATE FUNCTION messaging_system_message(company uuid, candidate uuid, job uuid, event text, payload jsonb)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO messages (conversation_id, kind, system_event, system_data)
    SELECT c.id, 'SYSTEM', event, payload FROM conversations c
    WHERE c.company_id = company AND c.candidate_user_id = candidate AND c.job_offer_id = job;
END;
$$;

-- Candidature (§9.2 « candidature consultée », « changement de statut ») : nouvelle candidature et retrait →
-- membres de l'entreprise ; décision de l'entreprise → candidat (et message système dans la conversation).
CREATE FUNCTION notifications_application_status() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  app record;
BEGIN
  SELECT a.user_id, a.job_offer_id, j.company_id INTO app
    FROM applications a JOIN job_offers j ON j.id = a.job_offer_id WHERE a.id = NEW.application_id;
  IF NEW.from_status IS NULL THEN
    INSERT INTO notifications (user_id, type, application_id)
      SELECT m.user_id, 'APPLICATION_RECEIVED', NEW.application_id FROM company_members m
      WHERE m.company_id = app.company_id;
  ELSIF NEW.to_status = 'WITHDRAWN' THEN
    INSERT INTO notifications (user_id, type, application_id)
      SELECT m.user_id, 'APPLICATION_WITHDRAWN', NEW.application_id FROM company_members m
      WHERE m.company_id = app.company_id;
    PERFORM messaging_system_message(app.company_id, app.user_id, app.job_offer_id, 'APPLICATION_STATUS',
      jsonb_build_object('status', NEW.to_status));
  ELSE
    INSERT INTO notifications (user_id, type, application_id, data)
      VALUES (app.user_id, 'APPLICATION_STATUS', NEW.application_id, jsonb_build_object('status', NEW.to_status));
    PERFORM messaging_system_message(app.company_id, app.user_id, app.job_offer_id, 'APPLICATION_STATUS',
      jsonb_build_object('status', NEW.to_status));
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER application_status_history_notify AFTER INSERT ON application_status_history
  FOR EACH ROW EXECUTE FUNCTION notifications_application_status();

-- Invitation (§9.2 « invitation » ; push : « invitation à entretien ») → candidat ; réponse du candidat
-- (acceptée, refusée, information donnée) → recruteur auteur. Message système dans la conversation.
CREATE FUNCTION notifications_invitation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO notifications (user_id, type, invitation_id, data, push_status)
      VALUES (NEW.candidate_user_id, 'INVITATION', NEW.id, jsonb_build_object('kind', NEW.kind),
        CASE WHEN NEW.kind = 'INTERVIEW' THEN 'PENDING' ELSE 'NONE' END);
    PERFORM messaging_system_message(NEW.company_id, NEW.candidate_user_id, NEW.job_offer_id, 'INVITATION_SENT',
      jsonb_build_object('kind', NEW.kind));
  ELSIF OLD.status = 'PENDING' AND NEW.status IN ('ACCEPTED', 'DECLINED') THEN
    INSERT INTO notifications (user_id, type, invitation_id, data)
      VALUES (NEW.recruiter_user_id, 'INVITATION_RESPONSE', NEW.id,
        jsonb_build_object('kind', NEW.kind, 'status', NEW.status));
    PERFORM messaging_system_message(NEW.company_id, NEW.candidate_user_id, NEW.job_offer_id,
      'INVITATION_RESPONSE', jsonb_build_object('kind', NEW.kind, 'status', NEW.status));
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER invitations_notify AFTER INSERT OR UPDATE OF status ON invitations
  FOR EACH ROW EXECUTE FUNCTION notifications_invitation();

-- Nouveau message (§9.2, push « nouveau message ») : activité de la conversation ; pour l'autre partie, la
-- conversation sort des archives et sa notification non lue est créée ou mise à jour (compteur, nouvel envoi push).
CREATE FUNCTION messages_after_insert() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  conv record;
  recipients uuid[];
BEGIN
  SELECT c.company_id, c.candidate_user_id INTO conv FROM conversations c WHERE c.id = NEW.conversation_id;
  UPDATE conversations SET last_activity_at = greatest(last_activity_at, NEW.created_at)
    WHERE id = NEW.conversation_id;
  IF NEW.kind = 'SYSTEM' THEN
    RETURN NULL;
  END IF;
  IF NEW.sender_side = 'COMPANY' THEN
    recipients := ARRAY[conv.candidate_user_id];
  ELSE
    SELECT coalesce(array_agg(m.user_id), '{}') INTO recipients
      FROM company_members m WHERE m.company_id = conv.company_id;
  END IF;
  UPDATE conversation_participants SET archived_at = NULL
    WHERE conversation_id = NEW.conversation_id AND user_id = ANY (recipients);
  INSERT INTO notifications AS n (user_id, type, conversation_id, data, push_status)
    SELECT r, 'MESSAGE', NEW.conversation_id, jsonb_build_object('count', 1), 'PENDING'
    FROM unnest(recipients) AS r
  ON CONFLICT (user_id, conversation_id) WHERE type = 'MESSAGE' AND read_at IS NULL
  DO UPDATE SET data = jsonb_build_object('count', coalesce((n.data ->> 'count')::int, 0) + 1),
    notified_at = now(), push_status = 'PENDING', push_attempts = 0;
  RETURN NULL;
END;
$$;
CREATE TRIGGER messages_after_insert AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION messages_after_insert();

-- Clés encore référencées : celles des Lots 3.D à 4, plus les pièces jointes des messages.
CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs
  UNION ALL SELECT video_key FROM applications
  UNION ALL SELECT thumbnail_key FROM applications
  UNION ALL SELECT cv_key FROM applications WHERE cv_key IS NOT NULL
  UNION ALL SELECT logo_key FROM companies WHERE logo_key IS NOT NULL
  UNION ALL SELECT attachment_key FROM messages WHERE attachment_key IS NOT NULL;

-- Down Migration

CREATE OR REPLACE VIEW media_storage_references AS
  SELECT storage_key FROM candidate_media
  UNION ALL SELECT video_key FROM video_cvs
  UNION ALL SELECT thumbnail_key FROM video_cvs
  UNION ALL SELECT video_key FROM applications
  UNION ALL SELECT thumbnail_key FROM applications
  UNION ALL SELECT cv_key FROM applications WHERE cv_key IS NOT NULL
  UNION ALL SELECT logo_key FROM companies WHERE logo_key IS NOT NULL;
DROP TRIGGER invitations_notify ON invitations;
DROP TRIGGER application_status_history_notify ON application_status_history;
DROP FUNCTION notifications_invitation();
DROP FUNCTION notifications_application_status();
DROP TABLE messaging_settings;
DROP TABLE push_devices;
DROP TABLE notifications;
DROP TABLE reports;
DROP FUNCTION reports_guard();
DROP TABLE blocks;
DROP TABLE messages;
DROP FUNCTION messages_after_insert();
DROP FUNCTION messages_queue_released_attachment();
DROP FUNCTION messages_guard();
DROP FUNCTION messaging_system_message(uuid, uuid, uuid, text, jsonb);
DROP TABLE conversation_participants;
DROP TABLE conversations;
DROP FUNCTION conversations_guard();
