-- Up Migration
-- Lot 9 — consolidation (audit du 05/10/2026, docs/DELIVERY-CHECKLIST.md) :
--   SM-4  annulation d'un brouillon : la contrainte de publication exigeait une date de publication pour tout statut
--         autre que DRAFT, y compris CANCELLED (violation → 500). Invariants conservés : brouillon jamais publié ;
--         publié, en cours ou terminé toujours daté ; annulé ou retiré : daté seulement s'il a été publié.
--   SM-5  clôture automatique après l'heure de fin : un événement publié jamais ouvert peut être terminé sans
--         date d'ouverture (seul l'état « en cours » l'exige).
--   SM-10 retrait par la modération (§10) : statut REMOVED, motif obligatoire, auteur, date ; décision consignée
--         dans le journal en ajout seulement `moderation_decisions` (objet SPEED_MEETING, décision REMOVE).

ALTER TABLE speed_meetings
  ADD COLUMN removed_at timestamptz,
  ADD COLUMN removal_reason text,
  ADD COLUMN removed_by_user_id uuid,
  ADD CONSTRAINT speed_meetings_removed_by_fkey FOREIGN KEY (removed_by_user_id)
    REFERENCES users (id) ON DELETE SET NULL,
  DROP CONSTRAINT speed_meetings_status_check,
  ADD CONSTRAINT speed_meetings_status_check CHECK (
    status IN ('DRAFT', 'PUBLISHED', 'LIVE', 'ENDED', 'CANCELLED', 'REMOVED')
  ),
  DROP CONSTRAINT speed_meetings_published_check,
  ADD CONSTRAINT speed_meetings_published_check CHECK (
    (status <> 'DRAFT' OR published_at IS NULL)
    AND (status NOT IN ('PUBLISHED', 'LIVE', 'ENDED', 'REMOVED') OR published_at IS NOT NULL)
  ),
  DROP CONSTRAINT speed_meetings_live_check,
  ADD CONSTRAINT speed_meetings_live_check CHECK (status <> 'LIVE' OR opened_at IS NOT NULL),
  ADD CONSTRAINT speed_meetings_removed_check CHECK (
    (status = 'REMOVED') = (removed_at IS NOT NULL)
    AND (status = 'REMOVED') = (removal_reason IS NOT NULL)
  ),
  ADD CONSTRAINT speed_meetings_removal_reason_check CHECK (
    removal_reason IS NULL OR (removal_reason ~ '[^[:space:]]' AND char_length(removal_reason) <= 1000)
  );
CREATE INDEX speed_meetings_removed_by_idx ON speed_meetings (removed_by_user_id);
-- Clôture automatique : événements publiés ou en cours dont l'heure de fin est passée.
CREATE INDEX speed_meetings_expiry_idx ON speed_meetings (ends_at) WHERE status IN ('PUBLISHED', 'LIVE');

ALTER TABLE moderation_decisions
  DROP CONSTRAINT moderation_decisions_object_type_check,
  ADD CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV', 'SPEED_MEETING')
  );

-- Down Migration

-- Journal en ajout seulement : seul le retour arrière de ce lot retire ses propres décisions.
ALTER TABLE moderation_decisions DISABLE TRIGGER moderation_decisions_append_only;
DELETE FROM moderation_decisions WHERE object_type = 'SPEED_MEETING';
ALTER TABLE moderation_decisions ENABLE TRIGGER moderation_decisions_append_only;
ALTER TABLE moderation_decisions
  DROP CONSTRAINT moderation_decisions_object_type_check,
  ADD CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV')
  );
DROP INDEX speed_meetings_expiry_idx;
DROP INDEX speed_meetings_removed_by_idx;
ALTER TABLE speed_meetings
  DROP CONSTRAINT speed_meetings_removal_reason_check,
  DROP CONSTRAINT speed_meetings_removed_check,
  DROP CONSTRAINT speed_meetings_live_check,
  DROP CONSTRAINT speed_meetings_published_check,
  DROP CONSTRAINT speed_meetings_status_check;
-- Retour au schéma du Lot 9 : événements retirés → annulés (motif conservé) ; terminés sans ouverture → datés ;
-- brouillons annulés → datés (l'ancienne contrainte exigeait une date de publication hors brouillon).
UPDATE speed_meetings SET status = 'CANCELLED', cancelled_at = removed_at, cancel_reason = removal_reason
  WHERE status = 'REMOVED';
UPDATE speed_meetings SET opened_at = coalesce(opened_at, closed_at) WHERE status = 'ENDED';
UPDATE speed_meetings SET published_at = coalesce(published_at, cancelled_at) WHERE status = 'CANCELLED';
ALTER TABLE speed_meetings
  ADD CONSTRAINT speed_meetings_status_check CHECK (
    status IN ('DRAFT', 'PUBLISHED', 'LIVE', 'ENDED', 'CANCELLED')
  ),
  ADD CONSTRAINT speed_meetings_published_check CHECK ((status = 'DRAFT') = (published_at IS NULL)),
  ADD CONSTRAINT speed_meetings_live_check CHECK (status NOT IN ('LIVE', 'ENDED') OR opened_at IS NOT NULL),
  DROP CONSTRAINT speed_meetings_removed_by_fkey,
  DROP COLUMN removed_by_user_id,
  DROP COLUMN removal_reason,
  DROP COLUMN removed_at;
