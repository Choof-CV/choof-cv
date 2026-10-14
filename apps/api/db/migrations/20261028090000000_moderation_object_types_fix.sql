-- Up Migration
-- Correctif : la migration des directs (20261026090000000_live_events) a redéfini la liste des objets du journal de
-- modération sans reprendre ceux ajoutés au Lot 10 (demandes sur les données, offres, compétences proposées). Les
-- décisions correspondantes de l'administration (annulation d'une suppression, retrait d'une offre, validation ou
-- refus d'une compétence, effacement) étaient refusées par la base. Liste complète rétablie.
ALTER TABLE moderation_decisions
  DROP CONSTRAINT moderation_decisions_object_type_check,
  ADD CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV', 'SPEED_MEETING', 'DATA_REQUEST', 'JOB_OFFER',
      'SKILL_PROPOSAL', 'LIVE_EVENT')
  );

-- Down Migration

ALTER TABLE moderation_decisions DISABLE TRIGGER moderation_decisions_append_only;
DELETE FROM moderation_decisions WHERE object_type IN ('DATA_REQUEST', 'JOB_OFFER', 'SKILL_PROPOSAL');
ALTER TABLE moderation_decisions ENABLE TRIGGER moderation_decisions_append_only;
ALTER TABLE moderation_decisions
  DROP CONSTRAINT moderation_decisions_object_type_check,
  ADD CONSTRAINT moderation_decisions_object_type_check CHECK (
    object_type IN ('USER', 'COMPANY', 'REPORT', 'VIDEO_CV', 'SPEED_MEETING', 'LIVE_EVENT')
  );
