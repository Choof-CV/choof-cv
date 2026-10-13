-- Up Migration
-- Signalement des offres, des entreprises et des annonces professionnelles par un candidat (CDC §5 « signaler »,
-- §7.5, §10 « Signalements », §13 « Signalement : auteur, objet, motif, preuve »). Même table, même traitement par
-- l'administration ; preuve figée à la création (aucune clé étrangère vers l'objet signalé).
ALTER TABLE reports
  DROP CONSTRAINT reports_target_type_check,
  ADD CONSTRAINT reports_target_type_check CHECK (
    target_type IN ('CONVERSATION', 'MESSAGE', 'VIDEO_CV', 'SPEED_MEETING', 'JOB_OFFER', 'COMPANY', 'CAMPAIGN')
  );

-- Down Migration

DELETE FROM reports WHERE target_type IN ('JOB_OFFER', 'COMPANY', 'CAMPAIGN');
ALTER TABLE reports
  DROP CONSTRAINT reports_target_type_check,
  ADD CONSTRAINT reports_target_type_check CHECK (
    target_type IN ('CONVERSATION', 'MESSAGE', 'VIDEO_CV', 'SPEED_MEETING')
  );
